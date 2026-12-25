"""Defensive SQLite storage & asset URL helpers for Flagship Trinity (`trinity_campaigns`)."""

from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import packages.core.database as _core_db
from packages.core.config import (
    CHARTS_DIR,
    COVERS_DIR,
    EXPORTS_DIR,
    JIANYING_DIR,
    RENDERS_DIR,
    STORAGE_DIR,
)
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from packages.core.media_probe import media_url_for

TRINITY_DIR: Path = STORAGE_DIR / "trinity"
TRINITY_RENDERS_DIR: Path = RENDERS_DIR / "trinity"
TRINITY_EXPORTS_DIR: Path = EXPORTS_DIR / "trinity"

for _d in (
    TRINITY_DIR,
    TRINITY_RENDERS_DIR,
    TRINITY_EXPORTS_DIR,
    COVERS_DIR,
    CHARTS_DIR,
    JIANYING_DIR,
):
    _d.mkdir(parents=True, exist_ok=True)

_INIT_LOCK = threading.RLock()
_VERIFIED_DB_KEYS: set[str] = set()

_TRINITY_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS trinity_campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    source_trend_title TEXT DEFAULT '',
    benchmark_url TEXT DEFAULT '',
    viral_dna_json TEXT DEFAULT '{}',
    counter_angle TEXT DEFAULT 'roi_teardown',
    evidence_json TEXT DEFAULT '{}',
    wechat_json TEXT DEFAULT '{}',
    douyin_json TEXT DEFAULT '{}',
    bilibili_json TEXT DEFAULT '{}',
    quality_audit_json TEXT DEFAULT '{}',
    status TEXT DEFAULT 'planned',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_trinity_campaigns_status ON trinity_campaigns(status, id DESC);
CREATE INDEX IF NOT EXISTS idx_trinity_campaigns_updated ON trinity_campaigns(updated_at DESC, id DESC);
"""

_REQUIRED_COLUMNS: dict[str, str] = {
    "title": "TEXT NOT NULL DEFAULT ''",
    "source_trend_title": "TEXT DEFAULT ''",
    "benchmark_url": "TEXT DEFAULT ''",
    "viral_dna_json": "TEXT DEFAULT '{}'",
    "counter_angle": "TEXT DEFAULT 'roi_teardown'",
    "evidence_json": "TEXT DEFAULT '{}'",
    "wechat_json": "TEXT DEFAULT '{}'",
    "douyin_json": "TEXT DEFAULT '{}'",
    "bilibili_json": "TEXT DEFAULT '{}'",
    "quality_audit_json": "TEXT DEFAULT '{}'",
    "status": "TEXT DEFAULT 'planned'",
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


def ensure_trinity_tables(db_path: Path | str | None = None) -> None:
    """Idempotently ensure `trinity_campaigns` table and all columns exist."""
    db_key = str(Path(db_path).resolve()) if db_path else "default"
    with _INIT_LOCK:
        if db_key in _VERIFIED_DB_KEYS:
            return
        with db_cursor(db_path) as cur:
            cur.executescript(_TRINITY_SCHEMA_SQL)
            existing_cols = {
                str(r[1])
                for r in cur.execute("PRAGMA table_info(trinity_campaigns)").fetchall()
            }
            for col_name, col_def in _REQUIRED_COLUMNS.items():
                if col_name not in existing_cols:
                    cur.execute(
                        f"ALTER TABLE trinity_campaigns ADD COLUMN {col_name} {col_def}"
                    )
        _VERIFIED_DB_KEYS.add(db_key)


def to_json_text(value: Any, default: str = "{}") -> str:
    """Safely serialize dicts/lists into UTF-8 JSON strings."""
    if value is None:
        return default
    if isinstance(value, str):
        stripped = value.strip()
        return stripped if stripped else default
    try:
        return json.dumps(value, ensure_ascii=False)
    except (TypeError, ValueError):
        return default


def parse_json_dict(value: Any) -> dict[str, Any]:
    """Safely decode a JSON string or dict into a Python dict."""
    if isinstance(value, dict):
        return dict(value)
    if isinstance(value, str) and value.strip():
        try:
            loaded = json.loads(value)
            if isinstance(loaded, dict):
                return loaded
        except json.JSONDecodeError:
            pass
    return {}


def web_url_for(file_path: str | Path) -> str:
    """Return live FastAPI `/media/...` URL served directly from STORAGE_DIR."""
    if not file_path:
        return ""
    url = media_url_for(file_path)
    if url:
        return url
    raw = str(file_path)
    if raw.startswith(("/media/", "/storage/", "http://", "https://")):
        return raw
    return ""


def storage_url_for(file_path: str | Path) -> str:
    """Return `/storage/...` canonical relative web URL under STORAGE_DIR."""
    if not file_path:
        return ""
    raw = str(file_path)
    if raw.startswith("/storage/"):
        return raw
    if raw.startswith("/media/"):
        return f"/storage/{raw[len('/media/'):]}"
    try:
        rel = Path(raw).resolve().relative_to(STORAGE_DIR.resolve())
        return f"/storage/{rel.as_posix()}"
    except (OSError, ValueError):
        return raw


def build_asset_urls(file_path: str | Path) -> dict[str, str]:
    """Return standardized path + `/media/...` + `/storage/...` URL trio for any generated file."""
    if not file_path:
        return {"path": "", "url": "", "media_url": "", "storage_url": ""}
    p_str = str(Path(file_path).resolve()) if Path(file_path).exists() else str(file_path)
    m_url = web_url_for(file_path)
    s_url = storage_url_for(file_path)
    return {
        "path": p_str,
        "url": m_url or s_url,
        "media_url": m_url,
        "storage_url": s_url,
    }


def hydrate_campaign(raw_row: sqlite3.Row | dict[str, Any] | None) -> dict[str, Any] | None:
    """Decode all `*_json` columns and attach stage readiness & quick-access URL summaries."""
    if raw_row is None:
        return None
    base = row_to_dict(raw_row) if not isinstance(raw_row, dict) else dict(raw_row)
    if not base:
        return None

    for key in ("viral_dna", "evidence", "wechat", "douyin", "bilibili", "quality_audit"):
        json_col = f"{key}_json"
        parsed = parse_json_dict(base.get(key) if isinstance(base.get(key), dict) else base.get(json_col))
        base[key] = parsed
        base[json_col] = to_json_text(parsed)

    wechat = base["wechat"]
    douyin = base["douyin"]
    bilibili = base["bilibili"]

    wechat_ready = bool(wechat.get("html") or wechat.get("wechat_html") or wechat.get("themes"))
    douyin_ready = bool(douyin.get("video_url") or douyin.get("video_path"))
    bilibili_ready = bool(bilibili.get("video_url") or bilibili.get("video_path"))

    base["stages_ready"] = {
        "benchmark": bool(base.get("viral_dna") and base.get("evidence")),
        "wechat": wechat_ready,
        "douyin": douyin_ready,
        "bilibili": bilibili_ready,
    }
    base["completed_stages_count"] = sum(1 for v in base["stages_ready"].values() if v)
    base["persona"] = str(base["viral_dna"].get("persona") or "硬核实战派博主")
    return base


def insert_trinity_campaign(
    *,
    title: str,
    source_trend_title: str = "",
    benchmark_url: str = "",
    counter_angle: str = "roi_teardown",
    viral_dna: dict[str, Any] | None = None,
    evidence: dict[str, Any] | None = None,
    status: str = "benchmarked",
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Insert a newly benchmarked Trinity campaign row and return the hydrated dict."""
    ensure_trinity_tables(db_path)
    now = utc_now()
    with db_cursor(db_path) as cur:
        cur.execute(
            """
            INSERT INTO trinity_campaigns (
                title, source_trend_title, benchmark_url, viral_dna_json,
                counter_angle, evidence_json, wechat_json, douyin_json,
                bilibili_json, quality_audit_json, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, '{}', '{}', '{}', '{}', ?, ?, ?)
            """,
            (
                str(title or "一源三端旗舰选题").strip(),
                str(source_trend_title or title or "").strip(),
                str(benchmark_url or "").strip(),
                to_json_text(viral_dna or {}),
                str(counter_angle or "roi_teardown").strip(),
                to_json_text(evidence or {}),
                str(status or "benchmarked").strip(),
                now,
                now,
            ),
        )
        new_id = int(cur.lastrowid)

    fetched = get_trinity_campaign(new_id, db_path=db_path)
    if fetched is None:
        raise RuntimeError(f"Failed to load newly inserted trinity_campaign #{new_id}")
    return fetched


def update_trinity_campaign(
    campaign_id: int,
    *,
    db_path: Path | str | None = None,
    **fields: Any,
) -> dict[str, Any]:
    """Update allowed fields on `trinity_campaigns` and return the refreshed hydrated dict."""
    ensure_trinity_tables(db_path)
    cid = int(campaign_id)
    alias_map = {
        "viral_dna": "viral_dna_json",
        "evidence": "evidence_json",
        "wechat": "wechat_json",
        "douyin": "douyin_json",
        "bilibili": "bilibili_json",
        "quality_audit": "quality_audit_json",
    }
    allowed = {
        "title",
        "source_trend_title",
        "benchmark_url",
        "viral_dna_json",
        "counter_angle",
        "evidence_json",
        "wechat_json",
        "douyin_json",
        "bilibili_json",
        "quality_audit_json",
        "status",
    }

    updates: dict[str, Any] = {}
    for raw_k, raw_v in fields.items():
        if raw_v is None:
            continue
        col = alias_map.get(raw_k, raw_k)
        if col not in allowed:
            continue
        if col.endswith("_json"):
            updates[col] = to_json_text(raw_v)
        else:
            updates[col] = str(raw_v)

    updates["updated_at"] = utc_now()
    set_clause = ", ".join(f"{col} = ?" for col in updates)
    params = [*updates.values(), cid]

    with db_cursor(db_path) as cur:
        cur.execute(f"UPDATE trinity_campaigns SET {set_clause} WHERE id = ?", params)
        if (cur.rowcount or 0) == 0:
            exists = cur.execute(
                "SELECT 1 FROM trinity_campaigns WHERE id = ?", (cid,)
            ).fetchone()
            if not exists:
                raise LookupError(f"trinity_campaign #{cid} does not exist")

    refreshed = get_trinity_campaign(cid, db_path=db_path)
    if refreshed is None:
        raise LookupError(f"trinity_campaign #{cid} not found after update")
    return refreshed


def get_trinity_campaign(
    campaign_id: int,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Fetch a single `trinity_campaigns` record by ID with decoded JSON payloads."""
    ensure_trinity_tables(db_path)
    with db_cursor(db_path) as cur:
        row = cur.execute(
            "SELECT * FROM trinity_campaigns WHERE id = ?",
            (int(campaign_id),),
        ).fetchone()
    return hydrate_campaign(row)


def list_trinity_campaigns(
    limit: int = 25,
    status: str = "",
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """List recent `trinity_campaigns` ordered newest/completed-ready first."""
    ensure_trinity_tables(db_path)
    safe_limit = max(1, min(200, int(limit or 25)))
    with db_cursor(db_path) as cur:
        if status and status.strip():
            rows = cur.execute(
                "SELECT * FROM trinity_campaigns WHERE status = ? ORDER BY id DESC LIMIT ?",
                (status.strip(), safe_limit),
            ).fetchall()
        else:
            rows = cur.execute(
                "SELECT * FROM trinity_campaigns ORDER BY id DESC LIMIT ?",
                (safe_limit,),
            ).fetchall()
    result: list[dict[str, Any]] = []
    for r in rows_to_dicts(rows):
        hydrated = hydrate_campaign(r)
        if hydrated is not None:
            result.append(hydrated)
    return result
