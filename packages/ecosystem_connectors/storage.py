"""Defensive SQLite persistence, credential masking, and fast socket probing for ecosystem_connectors."""

from __future__ import annotations

import json
import os
import socket
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator
from urllib.parse import urlparse

import packages.core.database as _core_db
from packages.core.database import get_conn, utc_now

from .models import (
    CONNECTOR_CATALOG,
    VALID_ROUTING_MODES,
    ConnectorSpec,
    get_connector_spec,
)

_DDL_LOCK = threading.RLock()
_VERIFIED_DB_KEYS: set[str] = set()

_CONNECTORS_DDL = """
CREATE TABLE IF NOT EXISTS ecosystem_connectors (
    connector_id TEXT PRIMARY KEY,
    endpoint_url TEXT DEFAULT '',
    auth_token TEXT DEFAULT '',
    api_key_masked TEXT DEFAULT '',
    routing_mode TEXT NOT NULL DEFAULT 'auto_hybrid',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_probe_status TEXT DEFAULT 'native_ready',
    last_probe_ms REAL DEFAULT 0,
    last_probe_detail TEXT DEFAULT '',
    last_invoked_at TEXT DEFAULT '',
    total_calls INTEGER NOT NULL DEFAULT 0,
    extra_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ecosystem_connectors_mode
    ON ecosystem_connectors(routing_mode, enabled);
"""


@contextmanager
def db_cursor(db_path: Path | str | None = None) -> Iterator[sqlite3.Cursor]:
    """Transactional SQLite cursor helper delegating to ``packages.core.database``."""
    upstream_cursor = getattr(_core_db, "db_cursor", None)
    if callable(upstream_cursor):
        with upstream_cursor(db_path) as cur:
            yield cur
        return

    conn = get_conn(db_path)
    try:
        cur = conn.cursor()
        yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def mask_secret_token(value: str) -> str:
    """Mask an API key or auth token so raw credentials are never leaked in list/get responses."""
    raw = (value or "").strip()
    if not raw:
        return ""
    if len(raw) <= 8:
        return "*" * len(raw)
    return f"{raw[:3]}{'*' * min(8, len(raw) - 6)}{raw[-3:]}"


def _env_defaults_for_spec(spec: ConnectorSpec) -> tuple[str, str]:
    """Check environment variables hinted by ``spec.env_var_hint`` for preconfigured URL or key."""
    env_url = ""
    env_key = ""
    for var_name in [v.strip() for v in (spec.env_var_hint or "").split(",") if v.strip()]:
        val = os.getenv(var_name, "").strip()
        if not val:
            continue
        upper = var_name.upper()
        if any(tok in upper for tok in ("KEY", "TOKEN", "SECRET", "AUTH")):
            if not env_key:
                env_key = val
        elif not env_url:
            env_url = val
    return env_url, env_key


def ensure_connector_tables(db_path: Path | str | None = None, force: bool = False) -> None:
    """Idempotently create ``ecosystem_connectors`` and seed all 16 default rows."""
    db_key = str(db_path or getattr(_core_db, "DB_PATH", "default"))
    if not force and db_key in _VERIFIED_DB_KEYS:
        return
    with _DDL_LOCK:
        if not force and db_key in _VERIFIED_DB_KEYS:
            return
        now = utc_now()
        with db_cursor(db_path) as cur:
            cur.executescript(_CONNECTORS_DDL)
            for spec in CONNECTOR_CATALOG:
                cur.execute(
                    """
                    INSERT OR IGNORE INTO ecosystem_connectors (
                        connector_id, endpoint_url, auth_token, api_key_masked,
                        routing_mode, enabled, last_probe_status, last_probe_ms,
                        last_probe_detail, last_invoked_at, total_calls, extra_json,
                        created_at, updated_at
                    ) VALUES (?, ?, '', '', ?, 1, 'native_ready', 0, '', '', 0, '{}', ?, ?)
                    """,
                    (
                        spec.connector_id,
                        spec.default_endpoint,
                        spec.default_routing_mode,
                        now,
                        now,
                    ),
                )
        _VERIFIED_DB_KEYS.add(db_key)


def _hydrate_row_state(spec: ConnectorSpec, row: sqlite3.Row | dict[str, Any] | None) -> dict[str, Any]:
    """Merge SQLite row values with environment hints and ConnectorSpec defaults."""
    data = dict(row) if row is not None else {}
    env_url, env_key = _env_defaults_for_spec(spec)

    stored_url = str(data.get("endpoint_url") or "").strip()
    if not stored_url or (stored_url == spec.default_endpoint and env_url):
        effective_url = env_url or spec.default_endpoint
    else:
        effective_url = stored_url

    stored_token = str(data.get("auth_token") or "").strip()
    effective_token = stored_token or env_key
    masked = str(data.get("api_key_masked") or "").strip() or mask_secret_token(effective_token)

    data["endpoint_url"] = effective_url
    data["auth_token"] = effective_token
    data["has_token"] = bool(effective_token)
    data["api_key_masked"] = masked
    return data


def get_connector_runtime_state(
    connector_id: str,
    db_path: Path | str | None = None,
) -> tuple[ConnectorSpec | None, dict[str, Any]]:
    """Return ``(spec, runtime_state_with_auth_token)`` for internal adapter execution."""
    ensure_connector_tables(db_path)
    spec = get_connector_spec(connector_id)
    if spec is None:
        return None, {}
    with db_cursor(db_path) as cur:
        row = cur.execute(
            "SELECT * FROM ecosystem_connectors WHERE connector_id = ?",
            (spec.connector_id,),
        ).fetchone()
    return spec, _hydrate_row_state(spec, row)


def get_all_connector_states(db_path: Path | str | None = None) -> dict[str, dict[str, Any]]:
    """Fetch all persisted connector states keyed by ``connector_id``."""
    ensure_connector_tables(db_path)
    with db_cursor(db_path) as cur:
        rows = cur.execute("SELECT * FROM ecosystem_connectors").fetchall()
    raw_map = {str(r["connector_id"]): dict(r) for r in rows}
    result: dict[str, dict[str, Any]] = {}
    for spec in CONNECTOR_CATALOG:
        result[spec.connector_id] = _hydrate_row_state(spec, raw_map.get(spec.connector_id))
    return result


def upsert_connector_config(
    connector_id: str,
    *,
    endpoint_url: str | None = None,
    api_key: str | None = None,
    routing_mode: str | None = None,
    enabled: bool | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Update persisted endpoint, auth token, routing mode, or enabled flag for a connector."""
    spec, current = get_connector_runtime_state(connector_id, db_path=db_path)
    if spec is None:
        raise ValueError(f"Unknown connector_id: {connector_id}")

    new_url = (
        endpoint_url.strip()
        if endpoint_url is not None and endpoint_url.strip()
        else (spec.default_endpoint if endpoint_url == "" else current.get("endpoint_url") or spec.default_endpoint)
    )

    new_mode = str(current.get("routing_mode") or spec.default_routing_mode)
    if routing_mode is not None:
        candidate = routing_mode.strip().lower()
        if candidate not in VALID_ROUTING_MODES:
            raise ValueError(
                f"Invalid routing_mode {routing_mode!r}; expected one of {VALID_ROUTING_MODES}"
            )
        new_mode = candidate

    new_enabled = (
        (1 if bool(enabled) else 0)
        if enabled is not None
        else (1 if current.get("enabled", 1) else 0)
    )

    new_token = str(current.get("auth_token") or "")
    new_masked = str(current.get("api_key_masked") or "")
    if api_key is not None:
        cleaned_key = api_key.strip()
        if cleaned_key == "":
            new_token = ""
            new_masked = ""
        elif "***" in cleaned_key or cleaned_key == new_masked:
            # UI submitted existing masked placeholder; preserve stored secret.
            pass
        else:
            new_token = cleaned_key
            new_masked = mask_secret_token(cleaned_key)

    now = utc_now()
    with db_cursor(db_path) as cur:
        cur.execute(
            """
            UPDATE ecosystem_connectors
            SET endpoint_url = ?,
                auth_token = ?,
                api_key_masked = ?,
                routing_mode = ?,
                enabled = ?,
                updated_at = ?
            WHERE connector_id = ?
            """,
            (
                new_url,
                new_token,
                new_masked,
                new_mode,
                new_enabled,
                now,
                spec.connector_id,
            ),
        )

    _, updated_state = get_connector_runtime_state(spec.connector_id, db_path=db_path)
    return spec.to_dict(updated_state)


def record_probe_result(
    connector_id: str,
    *,
    status: str,
    latency_ms: float,
    detail: str = "",
    db_path: Path | str | None = None,
) -> None:
    """Persist the latest health probe status and latency for a connector."""
    ensure_connector_tables(db_path)
    spec = get_connector_spec(connector_id)
    if spec is None:
        return
    now = utc_now()
    with db_cursor(db_path) as cur:
        cur.execute(
            """
            UPDATE ecosystem_connectors
            SET last_probe_status = ?,
                last_probe_ms = ?,
                last_probe_detail = ?,
                updated_at = ?
            WHERE connector_id = ?
            """,
            (
                str(status),
                round(max(0.0, float(latency_ms)), 2),
                str(detail or "")[:400],
                now,
                spec.connector_id,
            ),
        )


def record_invocation_metrics(
    connector_id: str,
    *,
    routed_via: str,
    duration_ms: float,
    ok: bool,
    db_path: Path | str | None = None,
) -> None:
    """Atomically increment ``total_calls`` and update ``last_invoked_at`` after an invocation."""
    ensure_connector_tables(db_path)
    spec = get_connector_spec(connector_id)
    if spec is None:
        return
    now = utc_now()
    extra = json.dumps(
        {"last_routed_via": routed_via, "last_duration_ms": round(duration_ms, 2), "last_ok": bool(ok)},
        ensure_ascii=False,
    )
    with db_cursor(db_path) as cur:
        cur.execute(
            """
            UPDATE ecosystem_connectors
            SET total_calls = COALESCE(total_calls, 0) + 1,
                last_invoked_at = ?,
                extra_json = ?,
                updated_at = ?
            WHERE connector_id = ?
            """,
            (now, extra, now, spec.connector_id),
        )


def quick_http_socket_reachable(endpoint_url: str, timeout_sec: float = 0.25) -> tuple[bool, str]:
    """Fast non-blocking TCP pre-check for HTTP(S) endpoints, avoiding multi-second delays on closed localhost ports."""
    url = (endpoint_url or "").strip()
    if not url.startswith(("http://", "https://")):
        return False, f"non-http scheme ({url or 'empty'})"

    parsed = urlparse(url)
    host = parsed.hostname or ""
    if not host:
        return False, "missing hostname"
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    is_local = host in ("127.0.0.1", "localhost", "0.0.0.0", "::1")
    eff_timeout = min(timeout_sec, 0.18) if is_local else min(max(0.3, timeout_sec), 2.0)

    try:
        with socket.create_connection((host, port), timeout=eff_timeout):
            return True, f"tcp://{host}:{port} reachable"
    except OSError as exc:
        return False, f"tcp://{host}:{port} unreachable ({exc.__class__.__name__})"
