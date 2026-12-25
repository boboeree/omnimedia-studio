"""Lightweight pure-Python 5-field Cron expression parser & background asyncio pipeline scheduler."""

from __future__ import annotations

import asyncio
import importlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Coroutine

from packages.core.database import utc_now
from packages.core.events import publish_event
from packages.core.logging_config import get_logger
from packages.core.task_queue import create_task, update_task

from .repositories import AutomationRuleRepository

logger = get_logger("scheduler_hub.cron")

_MONTH_ALIASES = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}

_DOW_ALIASES = {
    "sun": 0,
    "mon": 1,
    "tue": 2,
    "wed": 3,
    "thu": 4,
    "fri": 5,
    "sat": 6,
}


class _DualAwaitableDict(dict):
    """Dictionary result that works both synchronously and with `await` in async lifespans."""

    def __init__(
        self,
        data: dict[str, Any],
        on_await: Callable[[], Coroutine[Any, Any, dict[str, Any]]] | None = None,
    ) -> None:
        super().__init__(data)
        self._on_await = on_await

    def __await__(self) -> Any:
        async def _resolve() -> dict[str, Any]:
            if self._on_await is not None:
                updated = await self._on_await()
                self.update(updated)
            return dict(self)

        return _resolve().__await__()


def _replace_named_tokens(token: str, aliases: dict[str, int]) -> str:
    lowered = token.lower()
    for name, num in aliases.items():
        lowered = lowered.replace(name, str(num))
    return lowered


def _parse_cron_field(
    field_str: str,
    min_val: int,
    max_val: int,
    aliases: dict[str, int] | None = None,
    is_dow: bool = False,
) -> tuple[set[int], bool]:
    raw = field_str.strip()
    if not raw:
        raise ValueError("Empty cron field")
    if raw == "*":
        end = 6 if is_dow else max_val
        return set(range(min_val, end + 1)), True

    normalized = _replace_named_tokens(raw, aliases) if aliases else raw
    values: set[int] = set()

    for segment in normalized.split(","):
        seg = segment.strip()
        if not seg:
            raise ValueError(f"Malformed cron list in {field_str!r}")
        step = 1
        if "/" in seg:
            range_part, step_part = seg.split("/", 1)
            step = int(step_part)
            if step <= 0:
                raise ValueError(f"Cron step must be >= 1 in {field_str!r}")
        else:
            range_part = seg

        if range_part == "*":
            start, end = min_val, max_val
        elif "-" in range_part:
            lo_str, hi_str = range_part.split("-", 1)
            start, end = int(lo_str), int(hi_str)
        else:
            val = int(range_part)
            start, end = val, (max_val if "/" in seg else val)

        if start < min_val or end > max_val or start > end:
            raise ValueError(
                f"Cron value out of bounds [{min_val}..{max_val}] in {field_str!r}"
            )
        for num in range(start, end + 1, step):
            values.add(0 if (is_dow and num == 7) else num)

    return values, False


def parse_cron_expr(cron_expr: str) -> dict[str, Any]:
    """Parse a standard 5-field crontab expression (minute hour dom month dow)."""
    parts = str(cron_expr or "").strip().split()
    if len(parts) != 5:
        raise ValueError(
            f"Cron 表达式必须包含 5 个字段 (分 时 日 月 周)，当前收到: {cron_expr!r}"
        )

    minutes, _ = _parse_cron_field(parts[0], 0, 59)
    hours, _ = _parse_cron_field(parts[1], 0, 23)
    doms, dom_is_wild = _parse_cron_field(parts[2], 1, 31)
    months, _ = _parse_cron_field(parts[3], 1, 12, aliases=_MONTH_ALIASES)
    dows, dow_is_wild = _parse_cron_field(parts[4], 0, 7, aliases=_DOW_ALIASES, is_dow=True)

    return {
        "expr": " ".join(parts),
        "minutes": minutes,
        "hours": hours,
        "doms": doms,
        "months": months,
        "dows": dows,
        "dom_is_wild": dom_is_wild,
        "dow_is_wild": dow_is_wild,
    }


def cron_matches(cron_expr: str | dict[str, Any], dt: datetime) -> bool:
    """Return True if datetime `dt` satisfies the 5-field cron expression."""
    parsed = cron_expr if isinstance(cron_expr, dict) else parse_cron_expr(cron_expr)
    if dt.month not in parsed["months"]:
        return False
    if dt.hour not in parsed["hours"]:
        return False
    if dt.minute not in parsed["minutes"]:
        return False

    cron_dow = (dt.weekday() + 1) % 7  # POSIX: Sunday=0, Monday=1 .. Saturday=6
    dom_ok = dt.day in parsed["doms"]
    dow_ok = cron_dow in parsed["dows"]

    if parsed["dom_is_wild"] and parsed["dow_is_wild"]:
        return True
    if parsed["dom_is_wild"]:
        return dow_ok
    if parsed["dow_is_wild"]:
        return dom_ok
    return dom_ok or dow_ok


def next_cron_run(cron_expr: str, after: datetime | None = None, max_days: int = 366) -> str:
    """Compute next ISO-8601 firing timestamp strictly after `after` using fast field stepping."""
    parsed = parse_cron_expr(cron_expr)
    base = after if after is not None else datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)

    cursor = base.replace(second=0, microsecond=0) + timedelta(minutes=1)
    deadline = cursor + timedelta(days=max_days)

    while cursor <= deadline:
        if cursor.month not in parsed["months"]:
            # Jump to 1st of next month at 00:00
            if cursor.month == 12:
                cursor = cursor.replace(year=cursor.year + 1, month=1, day=1, hour=0, minute=0)
            else:
                cursor = cursor.replace(month=cursor.month + 1, day=1, hour=0, minute=0)
            continue

        cron_dow = (cursor.weekday() + 1) % 7
        dom_ok = cursor.day in parsed["doms"]
        dow_ok = cron_dow in parsed["dows"]
        day_matches = (
            True
            if (parsed["dom_is_wild"] and parsed["dow_is_wild"])
            else (dow_ok if parsed["dom_is_wild"] else (dom_ok if parsed["dow_is_wild"] else (dom_ok or dow_ok)))
        )
        if not day_matches:
            cursor = (cursor + timedelta(days=1)).replace(hour=0, minute=0)
            continue

        if cursor.hour not in parsed["hours"]:
            cursor = (cursor + timedelta(hours=1)).replace(minute=0)
            continue

        if cursor.minute not in parsed["minutes"]:
            cursor = cursor + timedelta(minutes=1)
            continue

        return cursor.isoformat()

    return ""


# Registered pipeline callbacks by preset name (plus "*" fallback handler if registered)
_PIPELINE_HANDLERS: dict[str, Callable[[dict[str, Any]], Any]] = {}


def register_pipeline_handler(
    preset: str,
    handler: Callable[[dict[str, Any]], Any],
) -> None:
    """Register a synchronous or async pipeline execution callback for a preset name."""
    clean_preset = str(preset or "*").strip()
    _PIPELINE_HANDLERS[clean_preset] = handler


def _enrich_rule(rule: dict[str, Any]) -> dict[str, Any]:
    enriched = dict(rule)
    enriched["enabled"] = bool(int(enriched.get("enabled") or 0))
    if not isinstance(enriched.get("config"), dict):
        enriched["config"] = {}
    try:
        enriched["next_run_at"] = next_cron_run(str(enriched.get("cron_expr") or "0 8 * * *")) if enriched["enabled"] else ""
        enriched["cron_valid"] = True
    except ValueError:
        enriched["next_run_at"] = ""
        enriched["cron_valid"] = False
    return enriched


def list_automation_rules(
    enabled_only: bool = False,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """List all configured cron automation rules enriched with computed next_run_at."""
    repo = AutomationRuleRepository(db_path=db_path)
    filters = {"enabled": 1} if enabled_only else None
    rows = repo.list_all(filters=filters, order_by="id ASC", limit=200)
    return [_enrich_rule(r) for r in rows]


def create_automation_rule(
    name: str | dict[str, Any],
    cron_expr: str = "0 8 * * *",
    pipeline_preset: str = "daily_aihot_brief",
    config: dict[str, Any] | None = None,
    enabled: bool = True,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Validate cron expression and persist a new automation rule."""
    if isinstance(name, dict):
        payload = name
        resolved_name = str(payload.get("name") or "").strip()
        cron_expr = str(payload.get("cron_expr") or cron_expr or "0 8 * * *")
        pipeline_preset = str(payload.get("pipeline_preset") or pipeline_preset or "daily_aihot_brief")
        config = payload.get("config") if isinstance(payload.get("config"), dict) else config
        if "enabled" in payload and payload["enabled"] is not None:
            enabled = bool(payload["enabled"])
    else:
        resolved_name = str(name or "").strip()

    if not resolved_name:
        raise ValueError("自动化规则名称不能为空 (name is required)")

    parsed = parse_cron_expr(cron_expr)
    repo = AutomationRuleRepository(db_path=db_path)
    created = repo.create(
        {
            "name": resolved_name,
            "cron_expr": parsed["expr"],
            "pipeline_preset": str(pipeline_preset or "daily_aihot_brief").strip(),
            "config": dict(config) if isinstance(config, dict) else {},
            "enabled": 1 if enabled else 0,
            "last_run_at": "",
            "last_status": "",
            "run_count": 0,
            "created_at": utc_now(),
        }
    )
    enriched = _enrich_rule(created)
    publish_event(
        event_type="scheduler.rule_created",
        source_module="scheduler_hub.cron_scheduler",
        entity_id=enriched["id"],
        payload={"id": enriched["id"], "name": enriched["name"], "cron_expr": enriched["cron_expr"]},
        db_path=db_path,
    )
    return enriched


def toggle_automation_rule(
    rule_id: int,
    enabled: bool | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Enable, disable, or flip an automation rule's enabled status."""
    repo = AutomationRuleRepository(db_path=db_path)
    existing = repo.get_by_id(int(rule_id))
    if existing is None:
        return None

    current_flag = bool(int(existing.get("enabled") or 0))
    next_flag = (not current_flag) if enabled is None else bool(enabled)
    updated = repo.update(int(rule_id), {"enabled": 1 if next_flag else 0})
    if updated is None:
        return None

    enriched = _enrich_rule(updated)
    publish_event(
        event_type="scheduler.rule_toggled",
        source_module="scheduler_hub.cron_scheduler",
        entity_id=enriched["id"],
        payload={"id": enriched["id"], "enabled": enriched["enabled"]},
        db_path=db_path,
    )
    return enriched


def delete_automation_rule(rule_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    """Delete an automation rule by ID."""
    repo = AutomationRuleRepository(db_path=db_path)
    deleted = repo.delete(int(rule_id))
    if deleted:
        publish_event(
            event_type="scheduler.rule_deleted",
            source_module="scheduler_hub.cron_scheduler",
            entity_id=int(rule_id),
            payload={"id": int(rule_id)},
            db_path=db_path,
        )
    return {"ok": deleted, "deleted": deleted, "id": int(rule_id)}


def _default_dispatch_pipeline(rule: dict[str, Any], db_path: Path | str | None = None) -> dict[str, Any]:
    """Default lightweight dispatcher calling autopilot_engine async runner if installed or recording task."""
    preset = str(rule.get("pipeline_preset") or "daily_aihot_brief")
    cfg = rule.get("config") if isinstance(rule.get("config"), dict) else {}

    # If caller did not disable autopilot dispatch and default DB is in use, attempt async autopilot handoff
    if db_path is None and cfg.get("dispatch_autopilot", False):
        try:
            ap_facade = importlib.import_module("packages.autopilot_engine.facade")
            start_async = getattr(ap_facade, "start_autopilot_async", None)
            if callable(start_async):
                launched = start_async(
                    mode=str(cfg.get("mode") or ("aihot" if "aihot" in preset else "trend")),
                    query_or_url=str(cfg.get("query_or_url") or rule.get("name") or preset),
                    angle=str(cfg.get("angle") or "contrarian"),
                    video_mode=str(cfg.get("video_mode") or ("podcast" if "podcast" in preset else "single")),
                    target_platform=str(cfg.get("target_platform") or "wechat_mp"),
                    export_jianying=bool(cfg.get("export_jianying", True)),
                    create_calendar=bool(cfg.get("create_calendar", True)),
                )
                return {"dispatched": "autopilot_async", "preset": preset, "autopilot": launched}
        except Exception as exc:
            logger.warning("Autopilot async handoff unavailable for rule #%s: %s", rule.get("id"), exc)

    task_id = 0
    if db_path is None:
        task_id = create_task("cron_automation", f"定时规则触发: {rule.get('name', preset)}")
        update_task(
            task_id,
            100.0,
            f"已触发预设流水线 [{preset}]",
            status="completed",
            result={"rule_id": rule.get("id"), "preset": preset, "config": cfg},
        )
    return {
        "dispatched": "scheduled_preset",
        "task_id": task_id,
        "preset": preset,
        "rule_id": rule.get("id"),
    }


def trigger_rule_now(
    rule_id: int,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Immediately execute an automation rule via registered pipeline callback or default dispatcher."""
    repo = AutomationRuleRepository(db_path=db_path)
    existing = repo.get_by_id(int(rule_id))
    if existing is None:
        raise ValueError(f"未找到自动化规则 #{rule_id}")

    rule = _enrich_rule(existing)
    preset = str(rule.get("pipeline_preset") or "daily_aihot_brief")
    handler = _PIPELINE_HANDLERS.get(preset) or _PIPELINE_HANDLERS.get("*")

    now = utc_now()
    status = "success"
    dispatch_result: Any = None
    error_msg = ""

    try:
        if handler is not None:
            out = handler(rule)
            if asyncio.iscoroutine(out):
                try:
                    loop = asyncio.get_running_loop()
                    loop.create_task(out)
                    dispatch_result = {"dispatched": "async_callback", "preset": preset}
                except RuntimeError:
                    dispatch_result = asyncio.run(out)
            else:
                dispatch_result = out
        else:
            dispatch_result = _default_dispatch_pipeline(rule, db_path=db_path)
    except Exception as exc:
        status = "failed"
        error_msg = str(exc)
        logger.error("Automation rule #%s (%s) execution failed: %s", rule_id, preset, exc)

    next_count = int(existing.get("run_count") or 0) + 1
    updated = repo.update(
        int(rule_id),
        {
            "last_run_at": now,
            "last_status": status if not error_msg else f"failed: {error_msg[:120]}",
            "run_count": next_count,
        },
    )
    enriched_updated = _enrich_rule(updated or existing)

    publish_event(
        event_type="scheduler.rule_triggered",
        source_module="scheduler_hub.cron_scheduler",
        entity_id=int(rule_id),
        payload={
            "rule_id": int(rule_id),
            "name": enriched_updated.get("name", ""),
            "preset": preset,
            "status": status,
            "run_count": next_count,
            "result": dispatch_result,
            "error": error_msg,
        },
        db_path=db_path,
    )

    return {
        "ok": status == "success",
        "status": status,
        "triggered_at": now,
        "rule": enriched_updated,
        "result": dispatch_result,
        "error": error_msg,
    }


def trigger_automation_rule(rule_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    """Facade alias for trigger_rule_now(rule_id)."""
    return trigger_rule_now(rule_id=rule_id, db_path=db_path)


class _CronSchedulerRuntime:
    """In-process background asyncio cron scheduler loop without external daemon dependencies."""

    def __init__(self) -> None:
        self._task: asyncio.Task[None] | None = None
        self._stop_event: asyncio.Event | None = None
        self._poll_seconds: float = 30.0
        self._started_at: str = ""
        self._last_tick_at: str = ""
        self._fired_buckets: set[tuple[int, str]] = set()

    @property
    def is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def _loop(self) -> None:
        logger.info("Background CronScheduler loop started (poll=%.1fs)", self._poll_seconds)
        assert self._stop_event is not None
        while not self._stop_event.is_set():
            now_dt = datetime.now(timezone.utc)
            self._last_tick_at = now_dt.replace(microsecond=0).isoformat()
            minute_bucket = now_dt.strftime("%Y-%m-%dT%H:%M")

            # Prune old minute buckets so set stays tiny
            if len(self._fired_buckets) > 256:
                self._fired_buckets = {pair for pair in self._fired_buckets if pair[1] == minute_bucket}

            try:
                rules = list_automation_rules(enabled_only=True)
                for rule in rules:
                    rid = int(rule["id"])
                    if (rid, minute_bucket) in self._fired_buckets:
                        continue
                    expr = str(rule.get("cron_expr") or "")
                    try:
                        if cron_matches(expr, now_dt):
                            self._fired_buckets.add((rid, minute_bucket))
                            await asyncio.to_thread(trigger_rule_now, rid)
                    except ValueError:
                        continue
            except Exception as exc:
                logger.warning("CronScheduler tick error: %s", exc)

            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=self._poll_seconds)
            except asyncio.TimeoutError:
                continue

        logger.info("Background CronScheduler loop stopped cleanly")

    def start(self, poll_seconds: float = 30.0) -> _DualAwaitableDict:
        self._poll_seconds = max(1.0, float(poll_seconds))
        if self.is_running:
            return _DualAwaitableDict(self.status())

        try:
            loop = asyncio.get_running_loop()
            self._stop_event = asyncio.Event()
            self._started_at = utc_now()
            self._task = loop.create_task(self._loop(), name="omnimedia-cron-scheduler")
            return _DualAwaitableDict(self.status())
        except RuntimeError:
            # Called outside a running loop; defer loop task spawn until awaited
            async def _deferred_start() -> dict[str, Any]:
                if not self.is_running:
                    self._stop_event = asyncio.Event()
                    self._started_at = utc_now()
                    self._task = asyncio.create_task(self._loop(), name="omnimedia-cron-scheduler")
                return self.status()

            return _DualAwaitableDict(
                {"running": False, "deferred": True, "poll_seconds": self._poll_seconds},
                on_await=_deferred_start,
            )

    def stop(self) -> _DualAwaitableDict:
        task = self._task
        if self._stop_event is not None:
            self._stop_event.set()
        if task is not None and not task.done():
            task.cancel()

        async def _await_cancel() -> dict[str, Any]:
            if task is not None:
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
            self._task = None
            return self.status()

        if task is None or task.done():
            self._task = None

        return _DualAwaitableDict(
            {
                "running": False,
                "started_at": self._started_at,
                "last_tick_at": self._last_tick_at,
                "poll_seconds": self._poll_seconds,
                "registered_handlers": sorted(_PIPELINE_HANDLERS.keys()),
            },
            on_await=_await_cancel,
        )

    def status(self) -> dict[str, Any]:
        return {
            "running": self.is_running,
            "started_at": self._started_at,
            "last_tick_at": self._last_tick_at,
            "poll_seconds": self._poll_seconds,
            "registered_handlers": sorted(_PIPELINE_HANDLERS.keys()),
        }


_SCHEDULER = _CronSchedulerRuntime()


def start_scheduler(poll_seconds: float = 30.0) -> _DualAwaitableDict:
    """Start the background asyncio CronScheduler loop (usable with or without `await`)."""
    return _SCHEDULER.start(poll_seconds=poll_seconds)


def stop_scheduler() -> _DualAwaitableDict:
    """Stop the background asyncio CronScheduler loop cleanly (usable with or without `await`)."""
    return _SCHEDULER.stop()


def get_scheduler_status() -> dict[str, Any]:
    """Return current runtime health of the background CronScheduler loop."""
    return _SCHEDULER.status()
