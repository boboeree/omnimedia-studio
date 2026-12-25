"""Defensive SQLite persistence, hydration, task_queue & EventBus bridge for autopilot_runs."""

from __future__ import annotations

import importlib
import json
import sqlite3
from typing import Any

from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from packages.core.media_probe import media_url_for
from packages.core.task_queue import update_task

_ENSURE_AUTOPILOT_RUNS_SQL = """
CREATE TABLE IF NOT EXISTS autopilot_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER DEFAULT 0,
    mode TEXT NOT NULL DEFAULT 'topic',
    input_summary TEXT NOT NULL,
    config_json TEXT DEFAULT '{}',
    current_stage TEXT DEFAULT 'init',
    progress INTEGER DEFAULT 0,
    status TEXT DEFAULT 'running',
    dossier_id INTEGER DEFAULT 0,
    article_id INTEGER DEFAULT 0,
    video_project_id INTEGER DEFAULT 0,
    podcast_path TEXT DEFAULT '',
    jianying_zip_path TEXT DEFAULT '',
    bundle_zip_path TEXT DEFAULT '',
    stages_log_json TEXT DEFAULT '[]',
    error_text TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_autopilot_runs_created ON autopilot_runs(id DESC);
CREATE INDEX IF NOT EXISTS idx_autopilot_runs_task ON autopilot_runs(task_id);
"""


def ensure_autopilot_table() -> None:
    """Idempotently ensure autopilot_runs exists matching arch-core's exact schema."""
    with get_conn() as conn:
        conn.executescript(_ENSURE_AUTOPILOT_RUNS_SQL)
        conn.commit()


def create_autopilot_run_row(
    *,
    task_id: int,
    mode: str,
    input_summary: str,
    config: dict[str, Any],
    current_stage: str = "init",
    progress: int = 2,
    status: str = "running",
) -> int:
    """Insert a new autopilot_runs row and return its integer run_id."""
    ensure_autopilot_table()
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO autopilot_runs (
                task_id, mode, input_summary, config_json, current_stage,
                progress, status, dossier_id, article_id, video_project_id,
                podcast_path, jianying_zip_path, bundle_zip_path,
                stages_log_json, error_text, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, '', '', '', '[]', '', ?, ?)
            """,
            (
                int(task_id or 0),
                str(mode or "topic"),
                str(input_summary or "一键全自动创作"),
                json.dumps(config or {}, ensure_ascii=False),
                str(current_stage),
                int(progress),
                str(status),
                now,
                now,
            ),
        )
        conn.commit()
        return int(cur.lastrowid)


def update_autopilot_run_row(
    run_id: int,
    *,
    current_stage: str | None = None,
    progress: int | float | None = None,
    status: str | None = None,
    input_summary: str | None = None,
    dossier_id: int | None = None,
    article_id: int | None = None,
    video_project_id: int | None = None,
    podcast_path: str | None = None,
    jianying_zip_path: str | None = None,
    bundle_zip_path: str | None = None,
    stages_log: list[dict[str, Any]] | None = None,
    error_text: str | None = None,
) -> None:
    """Patch fields on an existing autopilot_runs record."""
    if not run_id:
        return
    ensure_autopilot_table()
    sets: list[str] = []
    params: list[Any] = []

    field_values: list[tuple[str, Any]] = [
        ("current_stage", current_stage),
        ("progress", int(round(float(progress))) if progress is not None else None),
        ("status", status),
        ("input_summary", input_summary),
        ("dossier_id", int(dossier_id) if dossier_id is not None else None),
        ("article_id", int(article_id) if article_id is not None else None),
        ("video_project_id", int(video_project_id) if video_project_id is not None else None),
        ("podcast_path", podcast_path),
        ("jianying_zip_path", jianying_zip_path),
        ("bundle_zip_path", bundle_zip_path),
        ("stages_log_json", json.dumps(stages_log, ensure_ascii=False) if stages_log is not None else None),
        ("error_text", error_text),
    ]
    for col, val in field_values:
        if val is not None:
            sets.append(f"{col} = ?")
            params.append(val)

    sets.append("updated_at = ?")
    params.append(utc_now())
    params.append(int(run_id))

    with get_conn() as conn:
        conn.execute(f"UPDATE autopilot_runs SET {', '.join(sets)} WHERE id = ?", params)
        conn.commit()


def emit_autopilot_progress(
    *,
    run_id: int,
    task_id: int,
    stage_key: str,
    step_label: str,
    progress: int | float,
    status: str = "running",
    stages_log: list[dict[str, Any]] | None = None,
    result: dict[str, Any] | None = None,
    error: str = "",
    extra_event: dict[str, Any] | None = None,
) -> None:
    """Synchronize progress across autopilot_runs, async_tasks, and packages.core.events (SSE)."""
    pct = max(0, min(100, int(round(float(progress)))))
    update_autopilot_run_row(
        run_id,
        current_stage=stage_key,
        progress=pct,
        status=status,
        stages_log=stages_log,
        error_text=error if error else None,
    )
    if task_id:
        update_task(
            task_id=task_id,
            progress=float(pct),
            step=step_label,
            status=status,
            result=result,
            error=error,
        )

    # Publish to EventBus dynamically if packages.core.events is available
    try:
        ev_mod = importlib.import_module("packages.core.events")
        extra_payload: dict[str, Any] = {"run_id": int(run_id), "stage_key": stage_key}
        if extra_event:
            extra_payload.update(extra_event)
        if task_id and hasattr(ev_mod, "publish_task_progress"):
            ev_mod.publish_task_progress(
                task_id=int(task_id),
                progress=float(pct),
                step=step_label,
                status=status,
                stage=stage_key,
                source_module="autopilot_engine",
                extra=extra_payload,
            )
        elif hasattr(ev_mod, "publish_event"):
            ev_mod.publish_event(
                event_type=f"autopilot.{status}",
                source_module="autopilot_engine",
                entity_id=str(run_id),
                payload={"progress": pct, "step": step_label, **extra_payload},
            )
    except Exception:
        pass


def _enrich_run_dict(item: dict[str, Any] | None, include_entities: bool = False) -> dict[str, Any] | None:
    if not item:
        return None
    item["podcast_url"] = media_url_for(item.get("podcast_path") or "")
    item["jianying_zip_url"] = media_url_for(item.get("jianying_zip_path") or "")
    item["bundle_zip_url"] = media_url_for(item.get("bundle_zip_path") or "")

    if not isinstance(item.get("stages_log"), list):
        item["stages_log"] = []
    if not isinstance(item.get("config"), dict):
        item["config"] = {}

    if include_entities:
        with get_conn() as conn:
            dossier_id = int(item.get("dossier_id") or 0)
            article_id = int(item.get("article_id") or 0)
            video_id = int(item.get("video_project_id") or 0)

            item["dossier"] = None
            item["article"] = None
            item["video_project"] = None

            if dossier_id > 0:
                try:
                    d_row = conn.execute("SELECT * FROM topic_dossiers WHERE id = ?", (dossier_id,)).fetchone()
                    item["dossier"] = row_to_dict(d_row)
                except sqlite3.Error:
                    pass

            if article_id > 0:
                try:
                    a_row = conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
                    art = row_to_dict(a_row)
                    if art:
                        art["cover_url"] = media_url_for(art.get("cover_path") or "")
                    item["article"] = art
                except sqlite3.Error:
                    pass

            if video_id > 0:
                try:
                    v_row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (video_id,)).fetchone()
                    vid = row_to_dict(v_row)
                    if vid:
                        vid["video_url"] = media_url_for(vid.get("output_video_path") or "")
                        vid["voiceover_url"] = media_url_for(vid.get("voiceover_path") or "")
                        vid["srt_url"] = media_url_for(vid.get("srt_path") or "")
                        vid["vtt_url"] = media_url_for(vid.get("vtt_path") or "")
                        vid["cover_url"] = media_url_for(vid.get("cover_path") or "")
                    item["video_project"] = vid
                except sqlite3.Error:
                    pass
    return item


def get_autopilot_run(run_id: int) -> dict[str, Any] | None:
    """Fetch a single autopilot_runs record enriched with media URLs and linked deliverables."""
    ensure_autopilot_table()
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM autopilot_runs WHERE id = ?", (int(run_id),)).fetchone()
        return _enrich_run_dict(row_to_dict(row), include_entities=True)


def list_autopilot_runs(limit: int = 20) -> list[dict[str, Any]]:
    """List recent autopilot_runs records ordered newest first."""
    ensure_autopilot_table()
    safe_limit = max(1, min(100, int(limit)))
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM autopilot_runs ORDER BY id DESC LIMIT ?",
            (safe_limit,),
        ).fetchall()
        out: list[dict[str, Any]] = []
        for r in rows_to_dicts(rows):
            enriched = _enrich_run_dict(r, include_entities=False)
            if enriched:
                out.append(enriched)
        return out
