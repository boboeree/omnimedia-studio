"""Thread-safe & async EventBus persisting domain_events to SQLite with SSE asyncio.Queue streaming."""

from __future__ import annotations

import asyncio
import json
import sqlite3
import threading
import time
from collections import Counter
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator, Callable

from .database import get_conn, rows_to_dicts, utc_now
from .logging_config import get_logger
from .task_queue import get_task

logger = get_logger("core.events")

TERMINAL_TASK_STATUSES = frozenset({"completed", "done", "success", "failed", "error", "cancelled"})

_ENSURE_DOMAIN_EVENTS_SQL = """
CREATE TABLE IF NOT EXISTS domain_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    source_module TEXT NOT NULL,
    entity_id TEXT DEFAULT '',
    payload_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_domain_events_type ON domain_events(event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_domain_events_entity ON domain_events(entity_id, id ASC);
"""


@dataclass
class _QueueSubscriber:
    sub_id: int
    queue: asyncio.Queue[dict[str, Any]]
    loop: asyncio.AbstractEventLoop
    entity_id: str | None = None
    event_type: str | None = None


def _enqueue_bounded(queue: asyncio.Queue[dict[str, Any]], event: dict[str, Any]) -> None:
    """Enqueue an event on its target event loop without overflowing bounded queues."""
    if queue.full():
        try:
            queue.get_nowait()
        except asyncio.QueueEmpty:
            pass
    try:
        queue.put_nowait(event)
    except asyncio.QueueFull:
        pass


def format_sse(
    data: dict[str, Any],
    event: str = "message",
    event_id: str | int | None = None,
) -> str:
    """Serialize a dictionary as an RFC 8895 Server-Sent Events frame."""
    lines: list[str] = []
    if event_id is not None and str(event_id) != "":
        lines.append(f"id: {event_id}")
    if event:
        lines.append(f"event: {event}")
    encoded = json.dumps(data, ensure_ascii=False)
    lines.append(f"data: {encoded}")
    return "\n".join(lines) + "\n\n"


class EventBus:
    """Hybrid persistent SQLite + in-memory asyncio.Queue EventBus for real-time domain & task events."""

    def __init__(self, db_path: Path | str | None = None) -> None:
        self._db_path = db_path
        self._lock = threading.RLock()
        self._next_sub_id = 1
        self._subscribers: dict[int, _QueueSubscriber] = {}
        self._callbacks: dict[int, tuple[str | None, Callable[[dict[str, Any]], Any]]] = {}
        self._published_total = 0
        self._counts_by_type: Counter[str] = Counter()
        self._last_published_at = ""
        self._table_verified_paths: set[str] = set()

    def _ensure_table(self, conn: sqlite3.Connection, db_key: str) -> None:
        if db_key in self._table_verified_paths:
            return
        conn.executescript(_ENSURE_DOMAIN_EVENTS_SQL)
        with self._lock:
            self._table_verified_paths.add(db_key)

    def _matches(self, sub: _QueueSubscriber, event: dict[str, Any]) -> bool:
        if sub.event_type and sub.event_type != "*" and event.get("event_type") != sub.event_type:
            return False
        if sub.entity_id is not None and sub.entity_id != "":
            target = sub.entity_id
            ev_entity = str(event.get("entity_id", ""))
            payload = event.get("payload") or {}
            payload_task_id = str(payload.get("task_id", "")) if isinstance(payload, dict) else ""
            if ev_entity not in (target, f"task:{target}") and payload_task_id != target:
                return False
        return True

    def publish(
        self,
        event_type: str,
        source_module: str,
        entity_id: str | int = "",
        payload: dict[str, Any] | None = None,
        persist: bool = True,
        db_path: Path | str | None = None,
    ) -> dict[str, Any]:
        """Publish a domain event synchronously from any thread, persisting to SQLite and fanning out to SSE queues."""
        now = utc_now()
        clean_type = str(event_type or "system.info").strip()
        clean_source = str(source_module or "core").strip()
        clean_entity = "" if entity_id is None else str(entity_id)
        safe_payload: dict[str, Any] = dict(payload) if isinstance(payload, dict) else {"value": payload}
        payload_json = json.dumps(safe_payload, ensure_ascii=False)

        event_id = 0
        target_db = db_path if db_path is not None else self._db_path
        if persist:
            try:
                with get_conn(target_db) as conn:
                    db_key = str(target_db or "default")
                    self._ensure_table(conn, db_key)
                    cur = conn.execute(
                        """
                        INSERT INTO domain_events (event_type, source_module, entity_id, payload_json, created_at)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (clean_type, clean_source, clean_entity, payload_json, now),
                    )
                    conn.commit()
                    event_id = int(cur.lastrowid or 0)
            except sqlite3.Error as exc:
                logger.warning("Failed to persist domain_event %s: %s", clean_type, exc)

        event_record: dict[str, Any] = {
            "id": event_id,
            "event_type": clean_type,
            "source_module": clean_source,
            "entity_id": clean_entity,
            "payload": safe_payload,
            "payload_json": payload_json,
            "created_at": now,
        }

        try:
            running_loop = asyncio.get_running_loop()
        except RuntimeError:
            running_loop = None

        with self._lock:
            self._published_total += 1
            self._counts_by_type[clean_type] += 1
            self._last_published_at = now
            matching_subs = [sub for sub in self._subscribers.values() if self._matches(sub, event_record)]
            callbacks = list(self._callbacks.values())

        for sub in matching_subs:
            if sub.loop.is_closed():
                continue
            if running_loop is sub.loop:
                _enqueue_bounded(sub.queue, event_record)
            elif sub.loop.is_running():
                try:
                    sub.loop.call_soon_threadsafe(_enqueue_bounded, sub.queue, event_record)
                except RuntimeError:
                    pass

        for filter_type, cb in callbacks:
            if filter_type and filter_type != "*" and filter_type != clean_type:
                continue
            try:
                cb(event_record)
            except Exception as exc:
                logger.warning("EventBus callback error for %s: %s", clean_type, exc)

        return event_record

    async def publish_async(
        self,
        event_type: str,
        source_module: str,
        entity_id: str | int = "",
        payload: dict[str, Any] | None = None,
        persist: bool = True,
        db_path: Path | str | None = None,
    ) -> dict[str, Any]:
        """Async wrapper around publish() for coroutine callers."""
        return self.publish(
            event_type=event_type,
            source_module=source_module,
            entity_id=entity_id,
            payload=payload,
            persist=persist,
            db_path=db_path,
        )

    def publish_task_progress(
        self,
        task_id: int | str,
        progress: float,
        step: str,
        status: str = "running",
        stage: str = "",
        source_module: str = "task_queue",
        extra: dict[str, Any] | None = None,
        db_path: Path | str | None = None,
    ) -> dict[str, Any]:
        """Publish a standardized task.progress or task.completed/task.failed event for SSE subscribers."""
        clamped = max(0.0, min(100.0, float(progress)))
        norm_status = str(status or "running").strip().lower()
        if norm_status in ("completed", "done", "success"):
            ev_type = "task.completed"
        elif norm_status in ("failed", "error", "cancelled"):
            ev_type = "task.failed"
        else:
            ev_type = "task.progress"

        payload: dict[str, Any] = {
            "task_id": int(task_id) if str(task_id).isdigit() else str(task_id),
            "progress": round(clamped, 1),
            "step": str(step),
            "status": norm_status,
            "stage": str(stage or step),
        }
        if extra:
            payload.update(extra)

        return self.publish(
            event_type=ev_type,
            source_module=source_module,
            entity_id=str(task_id),
            payload=payload,
            db_path=db_path,
        )

    def add_subscriber(
        self,
        entity_id: str | int | None = None,
        event_type: str | None = None,
        max_queue_size: int = 256,
        loop: asyncio.AbstractEventLoop | None = None,
    ) -> tuple[int, asyncio.Queue[dict[str, Any]]]:
        """Register an in-memory asyncio.Queue subscriber on the current running loop."""
        target_loop = loop or asyncio.get_running_loop()
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=max(16, int(max_queue_size)))
        norm_entity = None if entity_id is None else str(entity_id)
        with self._lock:
            sub_id = self._next_sub_id
            self._next_sub_id += 1
            self._subscribers[sub_id] = _QueueSubscriber(
                sub_id=sub_id,
                queue=queue,
                loop=target_loop,
                entity_id=norm_entity,
                event_type=event_type,
            )
        return sub_id, queue

    def remove_subscriber(self, sub_id: int) -> None:
        """Unregister an asyncio.Queue subscriber by ID."""
        with self._lock:
            self._subscribers.pop(int(sub_id), None)

    @asynccontextmanager
    async def subscribe(
        self,
        entity_id: str | int | None = None,
        event_type: str | None = None,
        max_queue_size: int = 256,
    ) -> AsyncIterator[asyncio.Queue[dict[str, Any]]]:
        """Async context manager yielding a live asyncio.Queue subscribed to matching events."""
        sub_id, queue = self.add_subscriber(
            entity_id=entity_id,
            event_type=event_type,
            max_queue_size=max_queue_size,
        )
        try:
            yield queue
        finally:
            self.remove_subscriber(sub_id)

    def on(self, callback: Callable[[dict[str, Any]], Any], event_type: str | None = None) -> int:
        """Register a synchronous in-process listener callback and return its subscription ID."""
        with self._lock:
            sub_id = self._next_sub_id
            self._next_sub_id += 1
            self._callbacks[sub_id] = (event_type, callback)
        return sub_id

    def off(self, sub_id: int) -> None:
        """Unregister a synchronous callback listener."""
        with self._lock:
            self._callbacks.pop(int(sub_id), None)

    def list_events(
        self,
        limit: int = 50,
        event_type: str = "",
        entity_id: str | int = "",
        since_id: int = 0,
        db_path: Path | str | None = None,
    ) -> list[dict[str, Any]]:
        """Query persisted domain_events rows ordered newest first (or ascending when since_id > 0)."""
        safe_limit = max(1, min(500, int(limit)))
        clauses: list[str] = []
        params: list[Any] = []

        if event_type:
            clauses.append("event_type = ?")
            params.append(str(event_type))
        if entity_id != "" and entity_id is not None:
            clauses.append("entity_id = ?")
            params.append(str(entity_id))
        if since_id and int(since_id) > 0:
            clauses.append("id > ?")
            params.append(int(since_id))

        where_sql = f" WHERE {' AND '.join(clauses)}" if clauses else ""
        order = "ASC" if (since_id and int(since_id) > 0) else "DESC"
        sql = f"SELECT * FROM domain_events{where_sql} ORDER BY id {order} LIMIT ?"
        params.append(safe_limit)

        target_db = db_path if db_path is not None else self._db_path
        try:
            with get_conn(target_db) as conn:
                self._ensure_table(conn, str(target_db or "default"))
                rows = conn.execute(sql, params).fetchall()
                return rows_to_dicts(rows)
        except sqlite3.Error:
            return []

    def get_stats(self, db_path: Path | str | None = None) -> dict[str, Any]:
        """Return runtime EventBus metrics and persisted domain_events count for system architecture dashboard."""
        target_db = db_path if db_path is not None else self._db_path
        persisted_count = 0
        try:
            with get_conn(target_db) as conn:
                self._ensure_table(conn, str(target_db or "default"))
                row = conn.execute("SELECT COUNT(*) FROM domain_events").fetchone()
                persisted_count = int(row[0]) if row else 0
        except sqlite3.Error:
            persisted_count = 0

        with self._lock:
            return {
                "active_sse_subscribers": len(self._subscribers),
                "registered_callbacks": len(self._callbacks),
                "published_in_process": self._published_total,
                "persisted_total": persisted_count,
                "last_published_at": self._last_published_at,
                "counts_by_type": dict(self._counts_by_type),
            }


# Process-wide singleton EventBus
event_bus = EventBus()


def publish_event(
    event_type: str,
    source_module: str,
    entity_id: str | int = "",
    payload: dict[str, Any] | None = None,
    persist: bool = True,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Module-level convenience wrapper publishing to the global EventBus."""
    return event_bus.publish(
        event_type=event_type,
        source_module=source_module,
        entity_id=entity_id,
        payload=payload,
        persist=persist,
        db_path=db_path,
    )


def publish_task_progress(
    task_id: int | str,
    progress: float,
    step: str,
    status: str = "running",
    stage: str = "",
    source_module: str = "task_queue",
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Module-level convenience wrapper emitting standardized task progress events."""
    return event_bus.publish_task_progress(
        task_id=task_id,
        progress=progress,
        step=step,
        status=status,
        stage=stage,
        source_module=source_module,
        extra=extra,
    )


def list_domain_events(
    limit: int = 50,
    event_type: str = "",
    entity_id: str | int = "",
    since_id: int = 0,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """List persisted domain events from SQLite."""
    return event_bus.list_events(
        limit=limit,
        event_type=event_type,
        entity_id=entity_id,
        since_id=since_id,
        db_path=db_path,
    )


def get_event_bus_stats(db_path: Path | str | None = None) -> dict[str, Any]:
    """Return runtime EventBus metrics."""
    return event_bus.get_stats(db_path=db_path)


def _fetch_task_snapshot(task_id: int | str, db_path: Path | str | None = None) -> dict[str, Any] | None:
    if not str(task_id).isdigit():
        return None
    if db_path is None:
        return get_task(int(task_id))
    from .database import row_to_dict

    try:
        with get_conn(db_path) as conn:
            row = conn.execute("SELECT * FROM async_tasks WHERE id = ?", (int(task_id),)).fetchone()
            return row_to_dict(row)
    except sqlite3.Error:
        return None


async def stream_task_events(
    task_id: int | str,
    poll_interval: float = 0.4,
    heartbeat_sec: float = 15.0,
    max_duration_sec: float = 600.0,
    bus: EventBus | None = None,
    db_path: Path | str | None = None,
) -> AsyncIterator[str]:
    """Async SSE generator streaming real-time progress events for task_id until terminal status."""
    active_bus = bus or event_bus
    entity_key = str(task_id)
    started = time.monotonic()
    last_heartbeat = started
    last_seen_sig: tuple[Any, ...] | None = None

    async with active_bus.subscribe(entity_id=entity_key) as queue:
        # 1. Emit initial snapshot from async_tasks if available so late SSE clients synchronize immediately
        snapshot = _fetch_task_snapshot(task_id, db_path=db_path)
        if snapshot is not None:
            status_lower = str(snapshot.get("status", "")).lower()
            last_seen_sig = (
                status_lower,
                float(snapshot.get("progress") or 0.0),
                str(snapshot.get("step") or ""),
            )
            sse_event_name = "complete" if status_lower in TERMINAL_TASK_STATUSES else "snapshot"
            yield format_sse(
                {
                    "task_id": snapshot.get("id", task_id),
                    "status": snapshot.get("status", "pending"),
                    "progress": snapshot.get("progress", 0),
                    "step": snapshot.get("step", ""),
                    "result": snapshot.get("result"),
                    "error": snapshot.get("error", ""),
                    "updated_at": snapshot.get("updated_at", ""),
                },
                event=sse_event_name,
            )
            if status_lower in TERMINAL_TASK_STATUSES:
                return

        # 2. Stream live EventBus messages while reconciling async_tasks state for v2 task_queue jobs
        while (time.monotonic() - started) < max_duration_sec:
            try:
                ev = await asyncio.wait_for(queue.get(), timeout=max(0.05, float(poll_interval)))
                payload = ev.get("payload") if isinstance(ev.get("payload"), dict) else {}
                ev_type = str(ev.get("event_type", "task.progress"))
                ev_status = str(payload.get("status", "")).lower()

                is_terminal = ev_type in ("task.completed", "task.failed") or ev_status in TERMINAL_TASK_STATUSES
                sse_name = "complete" if is_terminal else "progress"
                frame_data = {
                    "event_id": ev.get("id", 0),
                    "event_type": ev_type,
                    "source_module": ev.get("source_module", ""),
                    "task_id": payload.get("task_id", task_id),
                    "created_at": ev.get("created_at", ""),
                    **payload,
                }
                if "progress" in payload or "status" in payload:
                    last_seen_sig = (
                        ev_status,
                        float(payload.get("progress") or 0.0),
                        str(payload.get("step") or ""),
                    )
                yield format_sse(frame_data, event=sse_name, event_id=ev.get("id") or None)
                last_heartbeat = time.monotonic()
                if is_terminal:
                    return
            except asyncio.TimeoutError:
                current = _fetch_task_snapshot(task_id, db_path=db_path)
                if current is not None:
                    cur_status = str(current.get("status", "")).lower()
                    cur_sig = (
                        cur_status,
                        float(current.get("progress") or 0.0),
                        str(current.get("step") or ""),
                    )
                    if cur_sig != last_seen_sig:
                        last_seen_sig = cur_sig
                        is_terminal = cur_status in TERMINAL_TASK_STATUSES
                        yield format_sse(
                            {
                                "task_id": current.get("id", task_id),
                                "status": current.get("status", "running"),
                                "progress": current.get("progress", 0),
                                "step": current.get("step", ""),
                                "result": current.get("result"),
                                "error": current.get("error", ""),
                                "updated_at": current.get("updated_at", ""),
                            },
                            event="complete" if is_terminal else "progress",
                        )
                        last_heartbeat = time.monotonic()
                        if is_terminal:
                            return

                now_mono = time.monotonic()
                if (now_mono - last_heartbeat) >= heartbeat_sec:
                    yield ": heartbeat\n\n"
                    last_heartbeat = now_mono
