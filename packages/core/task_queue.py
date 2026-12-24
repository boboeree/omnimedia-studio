"""Persistent SQLite async task progress tracker."""

from __future__ import annotations

import json
from typing import Any

from .database import get_conn, row_to_dict, rows_to_dicts, utc_now


def create_task(task_type: str, title: str = "") -> int:
    """Create a pending async task row and return its integer ID."""
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO async_tasks (task_type, title, status, progress, step, result_json, error, created_at, updated_at)
            VALUES (?, ?, 'pending', 0, 'queued', '{}', '', ?, ?)
            """,
            (str(task_type), str(title), now, now),
        )
        conn.commit()
        return int(cur.lastrowid)


def update_task(
    task_id: int,
    progress: float,
    step: str,
    status: str = "running",
    result: Any = None,
    error: str = "",
) -> None:
    """Update task progress (0..100), step message, status, optional result JSON, and error."""
    if not task_id:
        return
    clamped = max(0.0, min(100.0, float(progress)))
    now = utc_now()
    with get_conn() as conn:
        if result is not None:
            result_json = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)
            conn.execute(
                """
                UPDATE async_tasks
                SET progress = ?, step = ?, status = ?, result_json = ?, error = ?, updated_at = ?
                WHERE id = ?
                """,
                (clamped, str(step), str(status), result_json, str(error), now, int(task_id)),
            )
        else:
            conn.execute(
                """
                UPDATE async_tasks
                SET progress = ?, step = ?, status = ?, error = ?, updated_at = ?
                WHERE id = ?
                """,
                (clamped, str(step), str(status), str(error), now, int(task_id)),
            )
        conn.commit()


def get_task(task_id: int) -> dict[str, Any] | None:
    """Fetch a single async task record as a decoded dict."""
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM async_tasks WHERE id = ?", (int(task_id),)).fetchone()
        return row_to_dict(row)


def list_tasks(limit: int = 25) -> list[dict[str, Any]]:
    """List recent async tasks ordered newest first."""
    safe_limit = max(1, min(200, int(limit)))
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM async_tasks ORDER BY id DESC LIMIT ?",
            (safe_limit,),
        ).fetchall()
        return rows_to_dicts(rows)
