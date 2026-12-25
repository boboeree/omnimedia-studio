"""Defensive SQLite persistence for Agent sessions, messages, tool runs, and custom SKILL.md skills."""

from __future__ import annotations

import dataclasses
import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from typing import Any, Iterator

import packages.core.database as _core_db
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now

_DDL_LOCK = threading.RLock()
_VERIFIED_DB_KEYS: set[str] = set()

_AGENT_TABLES_DDL = """
CREATE TABLE IF NOT EXISTS agent_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '新 Agent 创作会话',
    mode TEXT NOT NULL DEFAULT 'agent',
    skill_name TEXT DEFAULT '',
    engine_mode TEXT DEFAULT 'auto',
    status TEXT NOT NULL DEFAULT 'active',
    message_count INTEGER DEFAULT 0,
    tool_call_count INTEGER DEFAULT 0,
    deliverables_json TEXT DEFAULT '[]',
    metadata_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT DEFAULT '',
    engine_mode TEXT DEFAULT '',
    plan_json TEXT DEFAULT '[]',
    tool_calls_json TEXT DEFAULT '[]',
    tool_traces_json TEXT DEFAULT '[]',
    deliverables_json TEXT DEFAULT '[]',
    tool_call_id TEXT DEFAULT '',
    tool_name TEXT DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_tool_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT DEFAULT '',
    tool_name TEXT NOT NULL,
    category TEXT DEFAULT '',
    package_name TEXT DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'traditional',
    status TEXT NOT NULL DEFAULT 'completed',
    duration_ms REAL DEFAULT 0,
    arguments_json TEXT DEFAULT '{}',
    result_preview_json TEXT DEFAULT '{}',
    deliverables_json TEXT DEFAULT '[]',
    error_message TEXT DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_skills (
    name TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    category TEXT DEFAULT 'editorial_visuals',
    description TEXT DEFAULT '',
    bound_tools_json TEXT DEFAULT '[]',
    pipeline_steps_json TEXT DEFAULT '[]',
    instructions_md TEXT DEFAULT '',
    tags_json TEXT DEFAULT '[]',
    source_type TEXT DEFAULT 'user_custom',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_sessions_updated ON agent_sessions(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_messages_session ON agent_messages(session_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_agent_tool_runs_created ON agent_tool_runs(id DESC);
CREATE INDEX IF NOT EXISTS idx_agent_tool_runs_session ON agent_tool_runs(session_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_agent_tool_runs_tool ON agent_tool_runs(tool_name, id DESC);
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


def ensure_agent_tables(db_path: Path | str | None = None, force: bool = False) -> None:
    """Idempotently ensure ``agent_sessions``, ``agent_messages``, ``agent_tool_runs``, and ``custom_skills`` exist."""
    db_key = str(db_path or getattr(_core_db, "DB_PATH", "default"))
    if not force and db_key in _VERIFIED_DB_KEYS:
        return
    with _DDL_LOCK:
        if not force and db_key in _VERIFIED_DB_KEYS:
            return
        with db_cursor(db_path) as cur:
            cur.executescript(_AGENT_TABLES_DDL)
        _VERIFIED_DB_KEYS.add(db_key)


def to_json_safe(value: Any, *, max_str_len: int = 0, max_list_items: int = 0, _depth: int = 0) -> Any:
    """Recursively convert arbitrary Python return values into JSON-serializable primitives."""
    if _depth > 10:
        return str(value)
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        if max_str_len > 0 and len(value) > max_str_len:
            return value[:max_str_len] + f"… [+{len(value) - max_str_len} chars]"
        return value
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, bytes):
        return f"<bytes:{len(value)}>"
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return to_json_safe(
            dataclasses.asdict(value),
            max_str_len=max_str_len,
            max_list_items=max_list_items,
            _depth=_depth + 1,
        )
    if isinstance(value, sqlite3.Row):
        return to_json_safe(
            dict(value),
            max_str_len=max_str_len,
            max_list_items=max_list_items,
            _depth=_depth + 1,
        )
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for k, v in value.items():
            out[str(k)] = to_json_safe(
                v,
                max_str_len=max_str_len,
                max_list_items=max_list_items,
                _depth=_depth + 1,
            )
        return out
    if isinstance(value, (list, tuple, set, frozenset)):
        seq = list(value)
        if max_list_items > 0 and len(seq) > max_list_items:
            trimmed = [
                to_json_safe(x, max_str_len=max_str_len, max_list_items=max_list_items, _depth=_depth + 1)
                for x in seq[:max_list_items]
            ]
            trimmed.append(f"… (+{len(seq) - max_list_items} more items)")
            return trimmed
        return [
            to_json_safe(x, max_str_len=max_str_len, max_list_items=max_list_items, _depth=_depth + 1)
            for x in seq
        ]
    return str(value)


def build_result_preview(result: Any) -> dict[str, Any]:
    """Create a compact, structured preview of a tool execution result for ``agent_tool_runs``."""
    compact = to_json_safe(result, max_str_len=500, max_list_items=8)
    if isinstance(compact, dict):
        return compact
    return {"value": compact}


def record_tool_run(
    *,
    tool_name: str,
    category: str = "",
    package_name: str = "",
    mode: str = "traditional",
    session_id: str | None = None,
    status: str = "completed",
    duration_ms: float = 0.0,
    arguments: dict[str, Any] | None = None,
    result_preview: Any = None,
    deliverables: list[dict[str, Any]] | None = None,
    error_message: str = "",
    db_path: Path | str | None = None,
) -> int:
    """Persist an execution audit log entry in ``agent_tool_runs`` and return its integer ID."""
    ensure_agent_tables(db_path)
    now = utc_now()
    safe_args = to_json_safe(arguments or {}, max_str_len=1200, max_list_items=20)
    safe_preview = build_result_preview(result_preview)
    safe_deliv = to_json_safe(deliverables or [], max_str_len=600, max_list_items=20)

    with db_cursor(db_path) as cur:
        cur.execute(
            """
            INSERT INTO agent_tool_runs (
                session_id, tool_name, category, package_name, mode, status,
                duration_ms, arguments_json, result_preview_json, deliverables_json,
                error_message, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(session_id or ""),
                str(tool_name),
                str(category or ""),
                str(package_name or ""),
                str(mode or "traditional"),
                str(status or "completed"),
                round(float(duration_ms or 0.0), 2),
                json.dumps(safe_args, ensure_ascii=False),
                json.dumps(safe_preview, ensure_ascii=False),
                json.dumps(safe_deliv, ensure_ascii=False),
                str(error_message or ""),
                now,
            ),
        )
        return int(cur.lastrowid or 0)


def list_tool_run_logs(
    limit: int = 50,
    tool_name: str = "",
    mode: str = "",
    session_id: str = "",
    status: str = "",
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """Query recent tool execution logs from ``agent_tool_runs`` newest first."""
    ensure_agent_tables(db_path)
    clauses: list[str] = []
    params: list[Any] = []
    if tool_name:
        clauses.append("tool_name = ?")
        params.append(str(tool_name).strip())
    if mode:
        clauses.append("mode = ?")
        params.append(str(mode).strip())
    if session_id:
        clauses.append("session_id = ?")
        params.append(str(session_id).strip())
    if status:
        clauses.append("status = ?")
        params.append(str(status).strip())

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    safe_limit = max(1, min(300, int(limit or 50)))
    params.append(safe_limit)

    with db_cursor(db_path) as cur:
        rows = cur.execute(
            f"SELECT * FROM agent_tool_runs {where_sql} ORDER BY id DESC LIMIT ?",
            tuple(params),
        ).fetchall()
    return rows_to_dicts(rows)


def upsert_custom_skill_row(
    *,
    name: str,
    display_name: str,
    category: str,
    description: str,
    bound_tools: list[str],
    pipeline_steps: list[dict[str, Any]],
    instructions_md: str,
    tags: list[str] | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Insert or update a user-defined custom skill in ``custom_skills``."""
    ensure_agent_tables(db_path)
    now = utc_now()
    with db_cursor(db_path) as cur:
        existing = cur.execute("SELECT created_at FROM custom_skills WHERE name = ?", (name,)).fetchone()
        created_at = str(existing["created_at"]) if existing and existing["created_at"] else now
        cur.execute(
            """
            INSERT INTO custom_skills (
                name, display_name, category, description,
                bound_tools_json, pipeline_steps_json, instructions_md,
                tags_json, source_type, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'user_custom', ?, ?)
            ON CONFLICT(name) DO UPDATE SET
                display_name = excluded.display_name,
                category = excluded.category,
                description = excluded.description,
                bound_tools_json = excluded.bound_tools_json,
                pipeline_steps_json = excluded.pipeline_steps_json,
                instructions_md = excluded.instructions_md,
                tags_json = excluded.tags_json,
                updated_at = excluded.updated_at
            """,
            (
                name,
                display_name,
                category,
                description,
                json.dumps(list(bound_tools or []), ensure_ascii=False),
                json.dumps(list(pipeline_steps or []), ensure_ascii=False),
                instructions_md,
                json.dumps(list(tags or []), ensure_ascii=False),
                created_at,
                now,
            ),
        )
        row = cur.execute("SELECT * FROM custom_skills WHERE name = ?", (name,)).fetchone()
    return row_to_dict(row) or {}


def list_custom_skill_rows(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    """Return all user custom skills stored in SQLite."""
    ensure_agent_tables(db_path)
    with db_cursor(db_path) as cur:
        rows = cur.execute("SELECT * FROM custom_skills ORDER BY updated_at DESC, name ASC").fetchall()
    return rows_to_dicts(rows)


def get_custom_skill_row(name: str, db_path: Path | str | None = None) -> dict[str, Any] | None:
    """Fetch a single custom skill row by name."""
    ensure_agent_tables(db_path)
    with db_cursor(db_path) as cur:
        row = cur.execute("SELECT * FROM custom_skills WHERE name = ?", (str(name).strip(),)).fetchone()
    return row_to_dict(row)


def delete_custom_skill_row(name: str, db_path: Path | str | None = None) -> bool:
    """Delete a custom skill row by name and return True if deleted."""
    ensure_agent_tables(db_path)
    with db_cursor(db_path) as cur:
        cur.execute("DELETE FROM custom_skills WHERE name = ?", (str(name).strip(),))
        return int(cur.rowcount or 0) > 0


def get_agent_storage_stats(db_path: Path | str | None = None) -> dict[str, Any]:
    """Return aggregate counts across sessions, messages, tool runs, and custom skills."""
    ensure_agent_tables(db_path)
    with db_cursor(db_path) as cur:
        session_cnt = int((cur.execute("SELECT COUNT(*) FROM agent_sessions").fetchone() or [0])[0])
        msg_cnt = int((cur.execute("SELECT COUNT(*) FROM agent_messages").fetchone() or [0])[0])
        run_cnt = int((cur.execute("SELECT COUNT(*) FROM agent_tool_runs").fetchone() or [0])[0])
        custom_cnt = int((cur.execute("SELECT COUNT(*) FROM custom_skills").fetchone() or [0])[0])
        mode_rows = cur.execute(
            "SELECT mode, COUNT(*) AS cnt FROM agent_tool_runs GROUP BY mode"
        ).fetchall()
    runs_by_mode = {str(r["mode"]): int(r["cnt"]) for r in mode_rows if r["mode"]}
    return {
        "session_count": session_cnt,
        "message_count": msg_cnt,
        "tool_run_count": run_cnt,
        "custom_skill_count": custom_cnt,
        "runs_by_mode": runs_by_mode,
    }
