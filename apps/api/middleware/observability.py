"""FastAPI/ASGI Observability Middleware: X-Request-ID, X-Process-Time-Ms, in-memory metrics, and 500 JSON fallback."""

from __future__ import annotations

import re
import threading
import time
from collections import Counter, deque
from datetime import datetime, timezone
from typing import Any

from fastapi import FastAPI
from fastapi.responses import JSONResponse

from packages.core.logging_config import get_logger, new_trace_id, trace_context

logger = get_logger("api.observability")

_SAFE_REQ_ID_RE = re.compile(r"^[A-Za-z0-9_\-\.]{4,128}$")
_NUMERIC_SEGMENT_RE = re.compile(r"/\d+(?=/|$)")
_HEX_SEGMENT_RE = re.compile(r"/[0-9a-fA-F]{12,64}(?=/|$)")


def _utc_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _normalize_route_path(path: str) -> str:
    """Collapse numeric and long hex path segments to bound per-route metrics cardinality."""
    if not path:
        return "/"
    collapsed = _NUMERIC_SEGMENT_RE.sub("/{id}", path)
    collapsed = _HEX_SEGMENT_RE.sub("/{hash}", collapsed)
    return collapsed


def _percentile(sorted_samples: list[float], pct: float) -> float:
    if not sorted_samples:
        return 0.0
    idx = min(len(sorted_samples) - 1, max(0, int(round((pct / 100.0) * (len(sorted_samples) - 1)))))
    return round(sorted_samples[idx], 2)


class _ApiMetricsStore:
    """Thread-safe in-memory API request counter and rolling latency aggregator."""

    def __init__(self, sample_window: int = 1000, recent_limit: int = 40) -> None:
        self._lock = threading.Lock()
        self._started_mono = time.monotonic()
        self._started_at = _utc_iso()
        self._total_requests = 0
        self._in_flight = 0
        self._error_4xx = 0
        self._error_5xx = 0
        self._total_latency_ms = 0.0
        self._max_latency_ms = 0.0
        self._latencies: deque[float] = deque(maxlen=sample_window)
        self._status_counts: Counter[str] = Counter()
        self._routes: dict[str, dict[str, Any]] = {}
        self._recent: deque[dict[str, Any]] = deque(maxlen=recent_limit)

    def on_start(self) -> None:
        with self._lock:
            self._in_flight += 1

    def on_finish(
        self,
        request_id: str,
        method: str,
        path: str,
        status_code: int,
        duration_ms: float,
    ) -> None:
        route_key = f"{method.upper()} {_normalize_route_path(path)}"
        rounded_ms = round(max(0.0, float(duration_ms)), 2)
        now_iso = _utc_iso()

        with self._lock:
            self._in_flight = max(0, self._in_flight - 1)
            self._total_requests += 1
            self._total_latency_ms += rounded_ms
            if rounded_ms > self._max_latency_ms:
                self._max_latency_ms = rounded_ms
            self._latencies.append(rounded_ms)
            self._status_counts[str(status_code)] += 1

            if 400 <= status_code < 500:
                self._error_4xx += 1
            elif status_code >= 500:
                self._error_5xx += 1

            route_entry = self._routes.get(route_key)
            if route_entry is None:
                if len(self._routes) < 250:
                    self._routes[route_key] = {
                        "route": route_key,
                        "count": 1,
                        "errors": 1 if status_code >= 400 else 0,
                        "total_ms": rounded_ms,
                        "max_ms": rounded_ms,
                    }
            else:
                route_entry["count"] += 1
                if status_code >= 400:
                    route_entry["errors"] += 1
                route_entry["total_ms"] += rounded_ms
                if rounded_ms > route_entry["max_ms"]:
                    route_entry["max_ms"] = rounded_ms

            self._recent.append(
                {
                    "request_id": request_id,
                    "method": method.upper(),
                    "path": path,
                    "status_code": status_code,
                    "duration_ms": rounded_ms,
                    "timestamp": now_iso,
                }
            )

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            total = self._total_requests
            samples = sorted(self._latencies)
            avg_ms = round(self._total_latency_ms / total, 2) if total > 0 else 0.0

            routes_summary = []
            for entry in self._routes.values():
                cnt = max(1, int(entry["count"]))
                routes_summary.append(
                    {
                        "route": entry["route"],
                        "count": entry["count"],
                        "errors": entry["errors"],
                        "avg_latency_ms": round(entry["total_ms"] / cnt, 2),
                        "max_latency_ms": round(entry["max_ms"], 2),
                    }
                )
            routes_summary.sort(key=lambda r: r["count"], reverse=True)

            return {
                "started_at": self._started_at,
                "uptime_sec": round(time.monotonic() - self._started_mono, 1),
                "total_requests": total,
                "in_flight_requests": self._in_flight,
                "error_count_4xx": self._error_4xx,
                "error_count_5xx": self._error_5xx,
                "error_rate_pct": round(((self._error_4xx + self._error_5xx) / total) * 100.0, 2)
                if total > 0
                else 0.0,
                "avg_latency_ms": avg_ms,
                "p50_latency_ms": _percentile(samples, 50.0),
                "p95_latency_ms": _percentile(samples, 95.0),
                "p99_latency_ms": _percentile(samples, 99.0),
                "max_latency_ms": round(self._max_latency_ms, 2),
                "status_codes": dict(self._status_counts),
                "top_routes": routes_summary[:25],
                "recent_requests": list(reversed(self._recent)),
            }

    def reset(self) -> None:
        with self._lock:
            self._started_mono = time.monotonic()
            self._started_at = _utc_iso()
            self._total_requests = 0
            self._in_flight = 0
            self._error_4xx = 0
            self._error_5xx = 0
            self._total_latency_ms = 0.0
            self._max_latency_ms = 0.0
            self._latencies.clear()
            self._status_counts.clear()
            self._routes.clear()
            self._recent.clear()


_METRICS = _ApiMetricsStore()


def get_api_metrics() -> dict[str, Any]:
    """Return structured in-memory HTTP counter, status, and latency metrics snapshot."""
    return _METRICS.snapshot()


def reset_api_metrics() -> None:
    """Reset in-memory HTTP metrics counters (primarily for isolated test runs)."""
    _METRICS.reset()


def _extract_incoming_request_id(headers: list[tuple[bytes, bytes]]) -> str:
    for raw_k, raw_v in headers:
        if raw_k.lower() == b"x-request-id":
            candidate = raw_v.decode("latin-1", errors="ignore").strip()
            if _SAFE_REQ_ID_RE.match(candidate):
                return candidate
    return ""


class ObservabilityMiddleware:
    """Pure-ASGI HTTP middleware adding X-Request-ID, X-Process-Time-Ms, metrics, and 500 JSON fallback.

    Implemented directly over the ASGI protocol so Server-Sent Events (SSE) and binary
    media responses stream without BaseHTTPMiddleware body buffering.
    """

    def __init__(self, app: Any, skip_static_metrics: bool = True) -> None:
        self.app = app
        self.skip_static_metrics = skip_static_metrics

    async def __call__(self, scope: dict[str, Any], receive: Any, send: Any) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        method = str(scope.get("method") or "GET").upper()
        path = str(scope.get("path") or "/")
        raw_headers: list[tuple[bytes, bytes]] = list(scope.get("headers") or [])
        request_id = _extract_incoming_request_id(raw_headers) or new_trace_id("req")

        state = scope.setdefault("state", {})
        if isinstance(state, dict):
            state["request_id"] = request_id

        track_metrics = not (
            self.skip_static_metrics
            and path.startswith(("/static/", "/media/", "/storage/", "/bridge/", "/favicon.ico"))
        )
        start_perf = time.perf_counter()
        if track_metrics:
            _METRICS.on_start()

        response_started = False
        status_code = 500

        async def send_with_headers(message: dict[str, Any]) -> None:
            nonlocal response_started, status_code
            if message.get("type") == "http.response.start":
                response_started = True
                status_code = int(message.get("status") or 200)
                elapsed_ms = (time.perf_counter() - start_perf) * 1000.0

                headers = [
                    (k, v)
                    for (k, v) in (message.get("headers") or [])
                    if k.lower() not in (b"x-request-id", b"x-process-time-ms")
                ]
                headers.append((b"x-request-id", request_id.encode("ascii", errors="ignore")))
                headers.append((b"x-process-time-ms", f"{elapsed_ms:.2f}".encode("ascii")))
                message = {**message, "headers": headers}
            await send(message)

        with trace_context(request_id=request_id):
            try:
                await self.app(scope, receive, send_with_headers)
                elapsed_ms = (time.perf_counter() - start_perf) * 1000.0
                if track_metrics:
                    _METRICS.on_finish(request_id, method, path, status_code, elapsed_ms)
                if path.startswith("/api/") and status_code >= 500:
                    logger.error("%s %s -> %s (%.2fms)", method, path, status_code, elapsed_ms)
                elif path.startswith("/api/"):
                    logger.debug("%s %s -> %s (%.2fms)", method, path, status_code, elapsed_ms)
            except Exception as exc:
                elapsed_ms = (time.perf_counter() - start_perf) * 1000.0
                status_code = 500
                if track_metrics:
                    _METRICS.on_finish(request_id, method, path, 500, elapsed_ms)
                logger.exception("Unhandled exception on %s %s (%.2fms): %s", method, path, elapsed_ms, exc)

                if response_started:
                    raise

                fallback = JSONResponse(
                    status_code=500,
                    content={
                        "ok": False,
                        "error": "internal_server_error",
                        "detail": f"服务器内部异常: {exc.__class__.__name__}",
                        "message": str(exc) or "Internal Server Error",
                        "request_id": request_id,
                    },
                    headers={
                        "X-Request-ID": request_id,
                        "X-Process-Time-Ms": f"{elapsed_ms:.2f}",
                    },
                )
                await fallback(scope, receive, send)


def install_observability_middleware(app: FastAPI, skip_static_metrics: bool = True) -> None:
    """Attach ObservabilityMiddleware onto a FastAPI instance."""
    app.add_middleware(ObservabilityMiddleware, skip_static_metrics=skip_static_metrics)
