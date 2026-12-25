"""Multi-session persistence & conversation history service for ``packages.agent_runtime``."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from packages.core.database import row_to_dict, rows_to_dicts, utc_now

from .storage import db_cursor, ensure_agent_tables, to_json_safe


def _normalize_session_dict(row_dict: dict[str, Any] | None) -> dict[str, Any] | None:
    if row_dict is None:
        return None
    out = dict(row_dict)
    out["session_id"] = str(out.get("id") or "")
    return out


def create_agent_session(
    title: str | dict[str, Any] = "",
    mode: str = "agent",
    skill_name: str = "",
    *,
    session_id: str | None = None,
    metadata: dict[str, Any] | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Create a new persistent Agent conversation session in ``agent_sessions``."""
    ensure_agent_tables(db_path)

    if isinstance(title, dict):
        payload = title
        eff_title = str(payload.get("title") or "").strip()
        mode = str(payload.get("mode") or mode or "agent").strip()
        skill_name = str(payload.get("skill_name") or skill_name or "").strip()
        session_id = str(payload.get("session_id") or payload.get("id") or session_id or "").strip() or None
        if isinstance(payload.get("metadata"), dict):
            metadata = payload["metadata"]
    else:
        eff_title = str(title or "").strip()

    sid = str(session_id or f"sess_{uuid.uuid4().hex[:12]}").strip()
    eff_title = eff_title or "新 Agent 创作会话"
    now = utc_now()

    with db_cursor(db_path) as cur:
        cur.execute(
            """
            INSERT INTO agent_sessions (
                id, title, mode, skill_name, engine_mode, status,
                message_count, tool_call_count, deliverables_json, metadata_json,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'auto', 'active', 0, 0, '[]', ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                updated_at = excluded.updated_at
            """,
            (
                sid,
                eff_title[:120],
                str(mode or "agent"),
                str(skill_name or ""),
                json.dumps(to_json_safe(metadata or {}), ensure_ascii=False),
                now,
                now,
            ),
        )
        row = cur.execute("SELECT * FROM agent_sessions WHERE id = ?", (sid,)).fetchone()

    base = _normalize_session_dict(row_to_dict(row)) or {"id": sid, "session_id": sid, "title": eff_title}
    base["messages"] = []
    base["tool_runs"] = []
    return base


def list_agent_sessions(
    limit: int = 30,
    offset: int = 0,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """List recent Agent sessions ordered by most recently updated first."""
    ensure_agent_tables(db_path)
    safe_limit = max(1, min(200, int(limit or 30)))
    safe_offset = max(0, int(offset or 0))
    with db_cursor(db_path) as cur:
        rows = cur.execute(
            "SELECT * FROM agent_sessions ORDER BY updated_at DESC, rowid DESC LIMIT ? OFFSET ?",
            (safe_limit, safe_offset),
        ).fetchall()
    return [_normalize_session_dict(d) for d in rows_to_dicts(rows) if d is not None]  # type: ignore[misc]


def get_agent_session(
    session_id: str,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Fetch a single Agent session hydrated with ordered ``messages`` and ``tool_runs``."""
    ensure_agent_tables(db_path)
    sid = str(session_id or "").strip()
    if not sid:
        return None

    with db_cursor(db_path) as cur:
        row = cur.execute("SELECT * FROM agent_sessions WHERE id = ?", (sid,)).fetchone()
        if row is None:
            return None
        msg_rows = cur.execute(
            "SELECT * FROM agent_messages WHERE session_id = ? AND role IN ('user', 'assistant') ORDER BY id ASC",
            (sid,),
        ).fetchall()
        tool_msg_rows = cur.execute(
            "SELECT * FROM agent_messages WHERE session_id = ? AND role = 'tool' ORDER BY id ASC",
            (sid,),
        ).fetchall()
        run_rows = cur.execute(
            "SELECT * FROM agent_tool_runs WHERE session_id = ? ORDER BY id ASC",
            (sid,),
        ).fetchall()

    session = _normalize_session_dict(row_to_dict(row))
    if session is None:
        return None
    session["messages"] = rows_to_dicts(msg_rows)
    session["tool_messages"] = rows_to_dicts(tool_msg_rows)
    session["tool_runs"] = rows_to_dicts(run_rows)
    return session


def append_agent_message(
    *,
    session_id: str,
    role: str,
    content: str = "",
    engine_mode: str = "",
    plan: list[dict[str, Any]] | None = None,
    tool_calls: list[dict[str, Any]] | None = None,
    tool_traces: list[dict[str, Any]] | None = None,
    deliverables: list[dict[str, Any]] | None = None,
    tool_call_id: str = "",
    tool_name: str = "",
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Insert a message into ``agent_messages`` and refresh parent ``agent_sessions`` counters."""
    ensure_agent_tables(db_path)
    now = utc_now()
    safe_plan = to_json_safe(plan or [])
    safe_tcalls = to_json_safe(tool_calls or [])
    safe_traces = to_json_safe(tool_traces or [], max_str_len=1200, max_list_items=20)
    safe_deliv = to_json_safe(deliverables or [], max_str_len=600, max_list_items=30)

    with db_cursor(db_path) as cur:
        cur.execute(
            """
            INSERT INTO agent_messages (
                session_id, role, content, engine_mode,
                plan_json, tool_calls_json, tool_traces_json, deliverables_json,
                tool_call_id, tool_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session_id,
                role,
                str(content or ""),
                str(engine_mode or ""),
                json.dumps(safe_plan, ensure_ascii=False),
                json.dumps(safe_tcalls, ensure_ascii=False),
                json.dumps(safe_traces, ensure_ascii=False),
                json.dumps(safe_deliv, ensure_ascii=False),
                str(tool_call_id or ""),
                str(tool_name or ""),
                now,
            ),
        )
        msg_id = int(cur.lastrowid or 0)

        msg_count = int(
            (cur.execute("SELECT COUNT(*) FROM agent_messages WHERE session_id = ?", (session_id,)).fetchone() or [0])[0]
        )
        run_count = int(
            (cur.execute("SELECT COUNT(*) FROM agent_tool_runs WHERE session_id = ?", (session_id,)).fetchone() or [0])[0]
        )

        if deliverables:
            existing_row = cur.execute(
                "SELECT deliverables_json FROM agent_sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
            merged_deliv: list[Any] = []
            if existing_row and existing_row["deliverables_json"]:
                try:
                    parsed = json.loads(existing_row["deliverables_json"])
                    if isinstance(parsed, list):
                        merged_deliv.extend(parsed)
                except json.JSONDecodeError:
                    pass
            merged_deliv.extend(safe_deliv if isinstance(safe_deliv, list) else [])
            cur.execute(
                """
                UPDATE agent_sessions
                SET message_count = ?, tool_call_count = ?, engine_mode = COALESCE(NULLIF(?, ''), engine_mode),
                    deliverables_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    msg_count,
                    run_count,
                    str(engine_mode or ""),
                    json.dumps(merged_deliv[-40:], ensure_ascii=False),
                    now,
                    session_id,
                ),
            )
        else:
            cur.execute(
                """
                UPDATE agent_sessions
                SET message_count = ?, tool_call_count = ?, engine_mode = COALESCE(NULLIF(?, ''), engine_mode),
                    updated_at = ?
                WHERE id = ?
                """,
                (msg_count, run_count, str(engine_mode or ""), now, session_id),
            )

        msg_row = cur.execute("SELECT * FROM agent_messages WHERE id = ?", (msg_id,)).fetchone()

    return row_to_dict(msg_row) or {"id": msg_id, "session_id": session_id, "role": role, "content": content}
