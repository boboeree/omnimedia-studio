"""Structured logging with contextvars trace IDs and ring-buffer log inspector for OmniMedia Studio v3."""

from __future__ import annotations

import logging
import threading
import uuid
from collections import Counter, deque
from contextlib import contextmanager
from contextvars import ContextVar, Token
from datetime import datetime, timezone
from typing import Any, Iterator

_request_id_var: ContextVar[str] = ContextVar("omnimedia_request_id", default="")
_task_id_var: ContextVar[str] = ContextVar("omnimedia_task_id", default="")

_STANDARD_RECORD_ATTRS = frozenset(
    {
        "args",
        "asctime",
        "created",
        "exc_info",
        "exc_text",
        "filename",
        "funcName",
        "levelname",
        "levelno",
        "lineno",
        "module",
        "msecs",
        "message",
        "msg",
        "name",
        "pathname",
        "process",
        "processName",
        "relativeCreated",
        "stack_info",
        "taskName",
        "thread",
        "threadName",
        "request_id",
        "task_id",
    }
)


def _utc_iso(ts: float | None = None) -> str:
    dt = datetime.fromtimestamp(ts, tz=timezone.utc) if ts is not None else datetime.now(timezone.utc)
    return dt.isoformat(timespec="milliseconds")


def new_trace_id(prefix: str = "req") -> str:
    """Generate a compact 12-hex trace identifier with an optional prefix."""
    short_hex = uuid.uuid4().hex[:12]
    return f"{prefix}_{short_hex}" if prefix else short_hex


def get_request_id() -> str:
    """Return active request trace ID bound in current execution context."""
    return _request_id_var.get("")


def set_request_id(request_id: str) -> Token[str]:
    """Bind a request trace ID into contextvars and return its reset token."""
    return _request_id_var.set(str(request_id or ""))


def reset_request_id(token: Token[str]) -> None:
    """Restore previous request trace ID using its contextvar token."""
    _request_id_var.reset(token)


def get_task_id() -> str:
    """Return active async/autopilot task ID bound in current execution context."""
    return _task_id_var.get("")


def set_task_id(task_id: str | int) -> Token[str]:
    """Bind a task trace ID into contextvars and return its reset token."""
    val = "" if task_id is None or task_id == "" else str(task_id)
    return _task_id_var.set(val)


def reset_task_id(token: Token[str]) -> None:
    """Restore previous task trace ID using its contextvar token."""
    _task_id_var.reset(token)


def get_trace_context() -> dict[str, str]:
    """Return current trace context dictionary containing request_id and task_id."""
    return {
        "request_id": get_request_id(),
        "task_id": get_task_id(),
    }


@contextmanager
def trace_context(
    request_id: str | None = None,
    task_id: str | int | None = None,
) -> Iterator[dict[str, str]]:
    """Scoped context manager setting request_id and/or task_id for structured logs."""
    req_token: Token[str] | None = None
    task_token: Token[str] | None = None
    if request_id is not None:
        req_token = set_request_id(request_id)
    if task_id is not None:
        task_token = set_task_id(task_id)
    try:
        yield get_trace_context()
    finally:
        if task_token is not None:
            reset_task_id(task_token)
        if req_token is not None:
            reset_request_id(req_token)


class TraceContextFilter(logging.Filter):
    """Injects contextvars request_id and task_id onto LogRecord instances."""

    def filter(self, record: logging.LogRecord) -> bool:
        if not getattr(record, "request_id", ""):
            record.request_id = get_request_id() or "-"
        if not getattr(record, "task_id", ""):
            record.task_id = get_task_id() or "-"
        return True


class StructuredContextFormatter(logging.Formatter):
    """Human-readable structured single-line log formatter with trace tags."""

    def format(self, record: logging.LogRecord) -> str:
        req_id = getattr(record, "request_id", "") or get_request_id() or "-"
        t_id = getattr(record, "task_id", "") or get_task_id() or "-"
        ts = _utc_iso(record.created)
        msg = record.getMessage()
        base = f"[{ts}] [{record.levelname}] [req={req_id} task={t_id}] {record.name}: {msg}"
        if record.exc_info:
            exc_text = self.formatException(record.exc_info)
            return f"{base}\n{exc_text}"
        return base


class RingBufferLogHandler(logging.Handler):
    """Thread-safe bounded in-memory ring buffer storing structured recent log entries."""

    def __init__(self, maxlen: int = 500) -> None:
        super().__init__()
        self._lock = threading.Lock()
        self._buffer: deque[dict[str, Any]] = deque(maxlen=max(50, int(maxlen)))
        self._counts: Counter[str] = Counter()
        self._total_emitted = 0

    @property
    def maxlen(self) -> int:
        return self._buffer.maxlen or 500

    def emit(self, record: logging.LogRecord) -> None:
        try:
            req_id = getattr(record, "request_id", "")
            if not req_id or req_id == "-":
                req_id = get_request_id()
            t_id = getattr(record, "task_id", "")
            if not t_id or t_id == "-":
                t_id = get_task_id()

            extra: dict[str, Any] = {}
            for key, value in record.__dict__.items():
                if key not in _STANDARD_RECORD_ATTRS and not key.startswith("_"):
                    if isinstance(value, (str, int, float, bool, list, dict)) or value is None:
                        extra[key] = value
                    else:
                        extra[key] = str(value)

            entry: dict[str, Any] = {
                "timestamp": _utc_iso(record.created),
                "level": record.levelname,
                "logger": record.name,
                "module": record.module,
                "line": record.lineno,
                "request_id": req_id or "",
                "task_id": t_id or "",
                "message": record.getMessage(),
            }
            if extra:
                entry["extra"] = extra
            if record.exc_info and self.formatter:
                entry["exception"] = self.formatter.formatException(record.exc_info)

            with self._lock:
                self._buffer.append(entry)
                self._counts[record.levelname] += 1
                self._total_emitted += 1
        except Exception:
            self.handleError(record)

    def recent(self, limit: int = 50, level: str = "", search: str = "") -> list[dict[str, Any]]:
        safe_limit = max(1, min(500, int(limit)))
        level_upper = level.strip().upper() if level else ""
        needle = search.strip().lower() if search else ""

        with self._lock:
            snapshot = list(self._buffer)

        results: list[dict[str, Any]] = []
        for item in reversed(snapshot):
            if level_upper and item["level"] != level_upper:
                continue
            if needle:
                haystack = f"{item['logger']} {item['message']} {item['request_id']} {item['task_id']}".lower()
                if needle not in haystack:
                    continue
            results.append(item)
            if len(results) >= safe_limit:
                break
        return results

    def stats(self) -> dict[str, Any]:
        with self._lock:
            return {
                "buffer_size": len(self._buffer),
                "max_buffer_size": self.maxlen,
                "total_emitted": self._total_emitted,
                "counts_by_level": dict(self._counts),
            }

    def clear(self) -> None:
        with self._lock:
            self._buffer.clear()
            self._counts.clear()
            self._total_emitted = 0


_CONFIG_LOCK = threading.Lock()
_CONFIGURED = False
_RING_HANDLER = RingBufferLogHandler(maxlen=500)
_CONFIGURED_LEVEL = "INFO"


def configure_logging(level: str = "INFO", max_buffer_size: int = 500) -> logging.Logger:
    """Idempotently configure the 'omnimedia' structured logger hierarchy and ring buffer."""
    global _CONFIGURED, _RING_HANDLER, _CONFIGURED_LEVEL

    resolved_level_name = str(level or "INFO").strip().upper()
    resolved_level = getattr(logging, resolved_level_name, logging.INFO)
    root_logger = logging.getLogger("omnimedia")

    with _CONFIG_LOCK:
        if not _CONFIGURED:
            if max_buffer_size and int(max_buffer_size) != _RING_HANDLER.maxlen:
                _RING_HANDLER = RingBufferLogHandler(maxlen=int(max_buffer_size))

            formatter = StructuredContextFormatter()
            trace_filter = TraceContextFilter()

            _RING_HANDLER.setFormatter(formatter)
            _RING_HANDLER.addFilter(trace_filter)

            stream_handler = logging.StreamHandler()
            stream_handler.setFormatter(formatter)
            stream_handler.addFilter(trace_filter)

            root_logger.setLevel(resolved_level)
            root_logger.propagate = False
            root_logger.addHandler(_RING_HANDLER)
            root_logger.addHandler(stream_handler)
            _CONFIGURED = True
            _CONFIGURED_LEVEL = resolved_level_name
        else:
            root_logger.setLevel(resolved_level)
            _CONFIGURED_LEVEL = resolved_level_name

    return root_logger


def get_logger(name: str = "omnimedia") -> logging.Logger:
    """Return a structured child logger under the 'omnimedia' namespace."""
    configure_logging()
    clean_name = str(name or "omnimedia").strip()
    if clean_name != "omnimedia" and not clean_name.startswith("omnimedia."):
        clean_name = f"omnimedia.{clean_name}"
    return logging.getLogger(clean_name)


def get_recent_logs(limit: int = 50, level: str = "", search: str = "") -> list[dict[str, Any]]:
    """Inspect recent structured log records from the in-memory ring buffer (newest first)."""
    configure_logging()
    return _RING_HANDLER.recent(limit=limit, level=level, search=search)


def get_logging_stats() -> dict[str, Any]:
    """Return ring-buffer capacity, occupancy, and per-level counters for /api/system/architecture."""
    configure_logging()
    data = _RING_HANDLER.stats()
    data["configured_level"] = _CONFIGURED_LEVEL
    return data


def clear_recent_logs() -> None:
    """Clear buffered in-memory log entries (primarily for isolated test runs)."""
    _RING_HANDLER.clear()
