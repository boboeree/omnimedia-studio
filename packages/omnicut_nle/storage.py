"""Defensive SQLite storage (`omnicut_projects` & `omnicut_project_revisions`) via `db_cursor()`."""

from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import packages.core.database as _core_db
from packages.core.config import COVERS_DIR, EXPORTS_DIR, JIANYING_DIR, RENDERS_DIR, STORAGE_DIR
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now

from .schema import normalize_timeline, resolve_media_urls

OMNICUT_STORAGE_DIR: Path = STORAGE_DIR / "omnicut"
OMNICUT_RENDERS_DIR: Path = RENDERS_DIR / "omnicut"
OMNICUT_EXPORTS_DIR: Path = EXPORTS_DIR / "omnicut"

for _dir in (
    OMNICUT_STORAGE_DIR,
    OMNICUT_RENDERS_DIR,
    OMNICUT_EXPORTS_DIR,
    COVERS_DIR,
    JIANYING_DIR,
):
    _dir.mkdir(parents=True, exist_ok=True)

_STORAGE_LOCK = threading.RLock()
_VERIFIED_DB_KEYS: set[str] = set()

_OMNICUT_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS omnicut_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT 'OmniCut 5轨时间轴工程',
    source_type TEXT DEFAULT 'template',
    source_ref_id TEXT DEFAULT '',
    aspect_ratio TEXT DEFAULT '9:16',
    duration_sec REAL DEFAULT 0.0,
    version_no INTEGER DEFAULT 1,
    timeline_json TEXT DEFAULT '{}',
    render_output_path TEXT DEFAULT '',
    jianying_zip_path TEXT DEFAULT '',
    thumbnail_path TEXT DEFAULT '',
    status TEXT DEFAULT 'ready',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_omnicut_projects_updated ON omnicut_projects(updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_omnicut_projects_source ON omnicut_projects(source_type, source_ref_id);

CREATE TABLE IF NOT EXISTS omnicut_project_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    version_no INTEGER NOT NULL,
    change_note TEXT DEFAULT '',
    timeline_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_omnicut_revisions_proj ON omnicut_project_revisions(project_id, version_no DESC);
"""

_REQUIRED_COLUMNS: dict[str, str] = {
    "title": "TEXT NOT NULL DEFAULT 'OmniCut 5轨时间轴工程'",
    "source_type": "TEXT DEFAULT 'template'",
    "source_ref_id": "TEXT DEFAULT ''",
    "aspect_ratio": "TEXT DEFAULT '9:16'",
    "duration_sec": "REAL DEFAULT 0.0",
    "version_no": "INTEGER DEFAULT 1",
    "timeline_json": "TEXT DEFAULT '{}'",
    "render_output_path": "TEXT DEFAULT ''",
    "jianying_zip_path": "TEXT DEFAULT ''",
    "thumbnail_path": "TEXT DEFAULT ''",
    "status": "TEXT DEFAULT 'ready'",
    "created_at": "TEXT DEFAULT ''",
    "updated_at": "TEXT DEFAULT ''",
}


@contextmanager
def db_cursor(db_path: Path | str | None = None) -> Iterator[sqlite3.Cursor]:
    """Defensive transactional SQLite cursor committing on success and rolling back on error."""
    upstream = getattr(_core_db, "db_cursor", None)
    if callable(upstream) and db_path is None:
        with upstream() as cur:
            yield cur
        return

    conn = get_conn(db_path)
    cur = conn.cursor()
    try:
        yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()
        conn.close()


def ensure_omnicut_tables(db_path: Path | str | None = None) -> None:
    """Idempotently ensure `omnicut_projects` & `omnicut_project_revisions` exist with all columns."""
    db_key = str(Path(db_path).resolve()) if db_path else "default"
    with _STORAGE_LOCK:
        if db_key in _VERIFIED_DB_KEYS:
            return
        with db_cursor(db_path) as cur:
            cur.executescript(_OMNICUT_SCHEMA_SQL)
            existing_cols = {
                str(r[1])
                for r in cur.execute("PRAGMA table_info(omnicut_projects)").fetchall()
            }
            for col_name, col_def in _REQUIRED_COLUMNS.items():
                if col_name not in existing_cols:
                    cur.execute(f"ALTER TABLE omnicut_projects ADD COLUMN {col_name} {col_def}")
        _VERIFIED_DB_KEYS.add(db_key)


def _to_json(val: Any, default: str = "{}") -> str:
    if val is None:
        return default
    if isinstance(val, str):
        return val if val.strip() else default
    return json.dumps(val, ensure_ascii=False)


def hydrate_omnicut_project(
    raw_row: sqlite3.Row | dict[str, Any] | None,
    *,
    include_timeline: bool = True,
) -> dict[str, Any] | None:
    """Hydrate an `omnicut_projects` row with normalized 5-track timeline & live `/media/...` URLs."""
    if raw_row is None:
        return None
    base = row_to_dict(raw_row) if not isinstance(raw_row, dict) else dict(raw_row)
    if not base:
        return None

    pid = int(base.get("id") or 0)
    raw_tl = base.get("timeline")
    if not isinstance(raw_tl, dict):
        tl_str = str(base.get("timeline_json") or "{}")
        try:
            raw_tl = json.loads(tl_str) if tl_str.strip() else {}
        except json.JSONDecodeError:
            raw_tl = {}

    norm_tl = normalize_timeline(
        raw_tl,
        project_id=pid,
        title=str(base.get("title") or ""),
        aspect_ratio=str(base.get("aspect_ratio") or "9:16"),
    )

    render_abs, render_url, render_storage_url = resolve_media_urls(base.get("render_output_path"))
    jy_abs, jy_url, jy_storage_url = resolve_media_urls(base.get("jianying_zip_path"))
    thumb_abs, thumb_url, thumb_storage_url = resolve_media_urls(base.get("thumbnail_path"))

    # Auto-derive thumbnail from first V1 clip if project thumbnail not yet generated
    if not thumb_url and norm_tl["track_map"].get("V1"):
        first_v1 = norm_tl["track_map"]["V1"][0]
        thumb_url = first_v1.get("thumbnail_url") or ""
        thumb_abs = first_v1.get("thumbnail_path") or thumb_abs

    base["id"] = pid
    base["project_id"] = pid
    base["version_no"] = int(base.get("version_no") or 1)
    base["aspect_ratio"] = norm_tl["aspect_ratio"]
    base["duration_sec"] = norm_tl["duration_sec"]
    base["color_grade_preset"] = norm_tl["color_grade_preset"]
    base["stats"] = norm_tl["stats"]
    base["render_output_path"] = render_abs or str(base.get("render_output_path") or "")
    base["render_url"] = render_url
    base["render_output_url"] = render_url
    base["output_video_url"] = render_url
    base["video_url"] = render_url
    base["render_storage_url"] = render_storage_url
    base["jianying_zip_path"] = jy_abs or str(base.get("jianying_zip_path") or "")
    base["jianying_zip_url"] = jy_url
    base["zip_url"] = jy_url
    base["jianying_storage_url"] = jy_storage_url
    base["thumbnail_path"] = thumb_abs or str(base.get("thumbnail_path") or "")
    base["thumbnail_url"] = thumb_url
    base["thumbnail_storage_url"] = thumb_storage_url

    if include_timeline:
        base["timeline"] = norm_tl
        base["timeline_json"] = _to_json(norm_tl)
    else:
        base.pop("timeline", None)
        base.pop("timeline_json", None)

    return base


def insert_omnicut_project(
    *,
    title: str,
    timeline: dict[str, Any],
    source_type: str = "template",
    source_ref_id: str | int = "",
    aspect_ratio: str = "9:16",
    thumbnail_path: str = "",
    render_output_path: str = "",
    jianying_zip_path: str = "",
    status: str = "ready",
    change_note: str = "Initial 5-track timeline import",
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Persist a new `OmniCutProject` row + `version_no=1` revision snapshot."""
    ensure_omnicut_tables(db_path)
    norm_tl = normalize_timeline(timeline, title=title, aspect_ratio=aspect_ratio)
    now = utc_now()
    tl_json = _to_json(norm_tl)

    with db_cursor(db_path) as cur:
        cur.execute(
            """
            INSERT INTO omnicut_projects (
                title, source_type, source_ref_id, aspect_ratio, duration_sec,
                version_no, timeline_json, render_output_path, jianying_zip_path,
                thumbnail_path, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                norm_tl["title"],
                str(source_type or "template"),
                str(source_ref_id if source_ref_id is not None else ""),
                norm_tl["aspect_ratio"],
                float(norm_tl["duration_sec"]),
                tl_json,
                str(render_output_path or ""),
                str(jianying_zip_path or ""),
                str(thumbnail_path or ""),
                str(status or "ready"),
                now,
                now,
            ),
        )
        new_id = int(cur.lastrowid)
        norm_tl["id"] = new_id
        tl_json_with_id = _to_json(norm_tl)
        cur.execute(
            "UPDATE omnicut_projects SET timeline_json = ? WHERE id = ?",
            (tl_json_with_id, new_id),
        )
        cur.execute(
            """
            INSERT INTO omnicut_project_revisions (project_id, version_no, change_note, timeline_json, created_at)
            VALUES (?, 1, ?, ?, ?)
            """,
            (new_id, str(change_note or "Created project"), tl_json_with_id, now),
        )

    loaded = get_omnicut_project(new_id, db_path=db_path)
    if loaded is None:
        raise RuntimeError(f"Failed to fetch newly created omnicut_project #{new_id}")
    return loaded


def save_omnicut_timeline_revision(
    project_id: int,
    timeline: dict[str, Any],
    *,
    title: str = "",
    change_note: str = "Timeline updated",
    status: str = "",
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Save an updated 5-track timeline, increment `version_no`, and record a revision snapshot."""
    ensure_omnicut_tables(db_path)
    pid = int(project_id)
    existing = get_omnicut_project(pid, db_path=db_path)
    if existing is None:
        raise LookupError(f"omnicut_project #{pid} not found")

    eff_title = str(title or timeline.get("title") or existing["title"]).strip()
    eff_ratio = str(
        (timeline.get("canvas") or {}).get("aspect_ratio")
        or timeline.get("aspect_ratio")
        or existing["aspect_ratio"]
    ).strip()
    norm_tl = normalize_timeline(timeline, project_id=pid, title=eff_title, aspect_ratio=eff_ratio)
    next_ver = int(existing.get("version_no") or 1) + 1
    now = utc_now()
    tl_json = _to_json(norm_tl)
    eff_status = str(status or existing.get("status") or "edited")

    with db_cursor(db_path) as cur:
        cur.execute(
            """
            UPDATE omnicut_projects
            SET title = ?, aspect_ratio = ?, duration_sec = ?, version_no = ?,
                timeline_json = ?, status = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                eff_title,
                norm_tl["aspect_ratio"],
                float(norm_tl["duration_sec"]),
                next_ver,
                tl_json,
                eff_status,
                now,
                pid,
            ),
        )
        cur.execute(
            """
            INSERT INTO omnicut_project_revisions (project_id, version_no, change_note, timeline_json, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (pid, next_ver, str(change_note or f"Revision v{next_ver}"), tl_json, now),
        )
        # Keep latest 25 revisions per project to prevent unbounded SQLite growth
        cur.execute(
            """
            DELETE FROM omnicut_project_revisions
            WHERE project_id = ? AND version_no <= ?
            """,
            (pid, max(0, next_ver - 25)),
        )

    updated = get_omnicut_project(pid, db_path=db_path)
    if updated is None:
        raise LookupError(f"omnicut_project #{pid} missing after revision save")
    return updated


def update_omnicut_outputs(
    project_id: int,
    *,
    render_output_path: str | None = None,
    jianying_zip_path: str | None = None,
    thumbnail_path: str | None = None,
    status: str | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Update output file columns (`render_output_path`, `jianying_zip_path`, `thumbnail_path`, `status`)."""
    ensure_omnicut_tables(db_path)
    pid = int(project_id)
    assignments: list[str] = ["updated_at = ?"]
    params: list[Any] = [utc_now()]

    if render_output_path is not None:
        assignments.append("render_output_path = ?")
        params.append(str(render_output_path))
    if jianying_zip_path is not None:
        assignments.append("jianying_zip_path = ?")
        params.append(str(jianying_zip_path))
    if thumbnail_path is not None:
        assignments.append("thumbnail_path = ?")
        params.append(str(thumbnail_path))
    if status is not None:
        assignments.append("status = ?")
        params.append(str(status))

    params.append(pid)
    with db_cursor(db_path) as cur:
        cur.execute(
            f"UPDATE omnicut_projects SET {', '.join(assignments)} WHERE id = ?",
            params,
        )

    updated = get_omnicut_project(pid, db_path=db_path)
    if updated is None:
        raise LookupError(f"omnicut_project #{pid} not found")
    return updated


def get_omnicut_project(
    project_id: int,
    *,
    include_revisions: bool = True,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Load a single hydrated `OmniCutProject` by ID."""
    ensure_omnicut_tables(db_path)
    pid = int(project_id)
    with db_cursor(db_path) as cur:
        row = cur.execute("SELECT * FROM omnicut_projects WHERE id = ?", (pid,)).fetchone()
        revs: list[dict[str, Any]] = []
        if row is not None and include_revisions:
            rev_rows = cur.execute(
                """
                SELECT id, project_id, version_no, change_note, created_at
                FROM omnicut_project_revisions
                WHERE project_id = ?
                ORDER BY version_no DESC
                LIMIT 15
                """,
                (pid,),
            ).fetchall()
            revs = rows_to_dicts(rev_rows)
    hydrated = hydrate_omnicut_project(row, include_timeline=True)
    if hydrated is not None and include_revisions:
        hydrated["revisions"] = revs
    return hydrated


def list_omnicut_projects_raw(
    limit: int = 30,
    offset: int = 0,
    aspect_ratio: str = "",
    include_timeline: bool = False,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """List persisted `omnicut_projects` rows newest-updated first."""
    ensure_omnicut_tables(db_path)
    safe_limit = max(1, min(200, int(limit or 30)))
    safe_offset = max(0, int(offset or 0))
    with db_cursor(db_path) as cur:
        if aspect_ratio and aspect_ratio.strip():
            rows = cur.execute(
                """
                SELECT * FROM omnicut_projects
                WHERE aspect_ratio = ?
                ORDER BY updated_at DESC, id DESC
                LIMIT ? OFFSET ?
                """,
                (aspect_ratio.strip(), safe_limit, safe_offset),
            ).fetchall()
        else:
            rows = cur.execute(
                """
                SELECT * FROM omnicut_projects
                ORDER BY updated_at DESC, id DESC
                LIMIT ? OFFSET ?
                """,
                (safe_limit, safe_offset),
            ).fetchall()

    out: list[dict[str, Any]] = []
    for r in rows:
        item = hydrate_omnicut_project(r, include_timeline=include_timeline)
        if item is not None:
            out.append(item)
    return out


def count_omnicut_projects(db_path: Path | str | None = None) -> int:
    """Count total rows in `omnicut_projects`."""
    ensure_omnicut_tables(db_path)
    with db_cursor(db_path) as cur:
        row = cur.execute("SELECT COUNT(*) FROM omnicut_projects").fetchone()
        return int(row[0]) if row else 0
