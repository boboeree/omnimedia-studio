"""SQLite storage repository, schema bootstrap, and unified Material Library CRUD for media_harvester."""

from __future__ import annotations

import json
import re
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from packages.core import config as _core_config
from packages.core.database import get_conn, get_setting, row_to_dict, rows_to_dicts, utc_now
from packages.core.media_probe import compute_dhash, media_url_for, probe_media

STORAGE_DIR: Path = Path(_core_config.STORAGE_DIR)
ASSETS_DIR: Path = Path(_core_config.ASSETS_DIR)
COVERS_DIR: Path = Path(_core_config.COVERS_DIR)
COOKIES_DIR: Path = Path(_core_config.COOKIES_DIR)
DATA_DIR: Path = Path(_core_config.DATA_DIR)
BROLL_DIR: Path = Path(getattr(_core_config, "BROLL_DIR", STORAGE_DIR / "broll"))
HARVEST_TMP_DIR: Path = STORAGE_DIR / ".tmp_harvest"

for _dir in (STORAGE_DIR, ASSETS_DIR, COVERS_DIR, COOKIES_DIR, BROLL_DIR, HARVEST_TMP_DIR):
    _dir.mkdir(parents=True, exist_ok=True)


_HARVESTER_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS media_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT DEFAULT '',
    source_platform TEXT DEFAULT 'local',
    source_url TEXT DEFAULT '',
    asset_type TEXT DEFAULT 'video',
    file_path TEXT DEFAULT '',
    cover_path TEXT DEFAULT '',
    duration_sec REAL DEFAULT 0,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    watermark_removed INTEGER DEFAULT 0,
    dhash_before TEXT DEFAULT '',
    dhash_after TEXT DEFAULT '',
    hamming_dist INTEGER DEFAULT 0,
    cc_subtitles_json TEXT DEFAULT '[]',
    top_comments_json TEXT DEFAULT '[]',
    metadata_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS broll_library (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    media_asset_id INTEGER DEFAULT 0,
    title TEXT NOT NULL DEFAULT '',
    source_platform TEXT DEFAULT 'generic',
    source_provider TEXT DEFAULT 'harvester',
    source_url TEXT DEFAULT '',
    asset_type TEXT DEFAULT 'video',
    category TEXT DEFAULT 'broll',
    orientation TEXT DEFAULT 'landscape',
    file_path TEXT DEFAULT '',
    cover_path TEXT DEFAULT '',
    subtitle_path TEXT DEFAULT '',
    audio_path TEXT DEFAULT '',
    duration_sec REAL DEFAULT 0,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    fps REAL DEFAULT 0,
    video_codec TEXT DEFAULT '',
    audio_codec TEXT DEFAULT '',
    size_bytes INTEGER DEFAULT 0,
    license TEXT DEFAULT '',
    author TEXT DEFAULT '',
    watermark_removed INTEGER DEFAULT 0,
    tags_json TEXT DEFAULT '[]',
    metadata_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS harvest_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_uid TEXT UNIQUE NOT NULL,
    raw_input TEXT DEFAULT '',
    resolved_url TEXT DEFAULT '',
    platform TEXT DEFAULT 'unknown',
    mode TEXT DEFAULT 'video',
    quality TEXT DEFAULT '720p',
    engine TEXT DEFAULT 'yt_dlp',
    status TEXT DEFAULT 'pending',
    progress REAL DEFAULT 0,
    media_asset_id INTEGER DEFAULT 0,
    broll_id INTEGER DEFAULT 0,
    file_path TEXT DEFAULT '',
    cover_path TEXT DEFAULT '',
    subtitle_path TEXT DEFAULT '',
    audio_path TEXT DEFAULT '',
    title TEXT DEFAULT '',
    duration_sec REAL DEFAULT 0,
    error_message TEXT DEFAULT '',
    options_json TEXT DEFAULT '{}',
    result_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_broll_library_platform
    ON broll_library(source_platform, asset_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_broll_library_media_asset
    ON broll_library(media_asset_id);
CREATE INDEX IF NOT EXISTS idx_broll_library_category
    ON broll_library(category, orientation);
CREATE INDEX IF NOT EXISTS idx_harvest_jobs_status
    ON harvest_jobs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_harvest_jobs_platform
    ON harvest_jobs(platform, created_at DESC);
"""


@contextmanager
def db_cursor(db_path: Path | str | None = None) -> Iterator[sqlite3.Cursor]:
    """Transactional SQLite cursor helper committing on success and rolling back on error."""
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


def ensure_harvester_tables(db_path: Path | str | None = None) -> None:
    """Idempotently ensure `broll_library`, `harvest_jobs`, and `media_assets` tables exist."""
    with db_cursor(db_path) as cur:
        cur.executescript(_HARVESTER_SCHEMA_SQL)


def normalize_tags(tags: list[str] | tuple[str, ...] | set[str] | str | None) -> list[str]:
    """Normalize comma/space/list tags into a clean deduplicated list."""
    if not tags:
        return []
    raw_items: list[str] = []
    if isinstance(tags, str):
        raw_items = re.split(r"[,，;；\n]+", tags)
    elif isinstance(tags, (list, tuple, set)):
        for elem in tags:
            if isinstance(elem, str):
                raw_items.extend(re.split(r"[,，;；]+", elem))
            elif elem is not None:
                raw_items.append(str(elem))

    seen: set[str] = set()
    cleaned: list[str] = []
    for item in raw_items:
        t = item.strip().lstrip("#").strip()
        if not t:
            continue
        t = t[:40]
        low = t.lower()
        if low not in seen:
            seen.add(low)
            cleaned.append(t)
        if len(cleaned) >= 30:
            break
    return cleaned


def infer_orientation(width: int, height: int) -> str:
    """Classify frame geometry into landscape, portrait, or square."""
    if width <= 0 or height <= 0:
        return "landscape"
    if width > int(height * 1.06):
        return "landscape"
    if height > int(width * 1.06):
        return "portrait"
    return "square"


def read_studio_setting(key: str, default: str = "") -> str:
    """Read a setting from `settings` or optional `studio_settings` table safely."""
    val = get_setting(key, "")
    if val:
        return val
    try:
        with db_cursor() as cur:
            row = cur.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='studio_settings'"
            ).fetchone()
            if row:
                srow = cur.execute(
                    "SELECT value FROM studio_settings WHERE key = ? LIMIT 1",
                    (key,),
                ).fetchone()
                if srow and srow["value"]:
                    return str(srow["value"])
    except sqlite3.Error:
        pass
    return default


def _convert_playwright_json_to_netscape(json_path: Path, out_txt: Path) -> str | None:
    """Convert Playwright storage_state JSON cookies into Netscape cookies.txt for yt-dlp."""
    try:
        payload = json.loads(json_path.read_text(encoding="utf-8"))
        cookies = payload.get("cookies") if isinstance(payload, dict) else payload
        if not isinstance(cookies, list) or not cookies:
            return None
        lines = ["# Netscape HTTP Cookie File"]
        for c in cookies:
            if not isinstance(c, dict) or not c.get("domain") or not c.get("name"):
                continue
            domain = str(c["domain"])
            include_sub = "TRUE" if domain.startswith(".") else "FALSE"
            path = str(c.get("path") or "/")
            secure = "TRUE" if c.get("secure") else "FALSE"
            expires = int(float(c.get("expires") or 0))
            if expires < 0:
                expires = 0
            name = str(c["name"])
            value = str(c.get("value") or "")
            lines.append(f"{domain}\t{include_sub}\t{path}\t{secure}\t{expires}\t{name}\t{value}")
        if len(lines) <= 1:
            return None
        out_txt.parent.mkdir(parents=True, exist_ok=True)
        out_txt.write_text("\n".join(lines) + "\n", encoding="utf-8")
        return str(out_txt)
    except (OSError, ValueError, TypeError):
        return None


def resolve_cookies_file(platform: str, cookies_path: str | Path | None = None) -> str | None:
    """Resolve an optional Netscape cookies.txt file for yt-dlp or HTTP resolvers."""
    candidates: list[Path] = []
    if cookies_path:
        candidates.append(Path(cookies_path))
    safe_plat = re.sub(r"[^a-zA-Z0-9_-]", "", (platform or "generic").lower()) or "generic"
    candidates.extend(
        [
            DATA_DIR / "cookies" / f"{safe_plat}.txt",
            COOKIES_DIR / f"{safe_plat}.txt",
            DATA_DIR / "cookies" / "cookies.txt",
            COOKIES_DIR / "cookies.txt",
            COOKIES_DIR / f"{safe_plat}_storage_state.json",
        ]
    )
    for cand in candidates:
        if not cand.is_file() or cand.stat().st_size == 0:
            continue
        if cand.suffix.lower() == ".json":
            converted = _convert_playwright_json_to_netscape(
                cand, HARVEST_TMP_DIR / f"netscape_{safe_plat}.txt"
            )
            if converted:
                return converted
            continue
        return str(cand)
    return None


def _table_columns(cur: sqlite3.Cursor, table_name: str) -> set[str]:
    return {str(r[1]) for r in cur.execute(f"PRAGMA table_info({table_name})").fetchall()}


def _hydrate_material_dict(item: dict[str, Any]) -> dict[str, Any]:
    """Attach `/media/...` URLs and normalized fields for API/UI/downstream compatibility."""
    fp = str(item.get("file_path") or "")
    cp = str(item.get("cover_path") or "")
    sp = str(item.get("subtitle_path") or "")
    ap = str(item.get("audio_path") or "")
    item["media_url"] = media_url_for(fp) if fp else ""
    item["cover_url"] = media_url_for(cp) if cp else ""
    item["subtitle_url"] = media_url_for(sp) if sp else ""
    item["audio_url"] = media_url_for(ap) if ap else ""
    if "tags" not in item or not isinstance(item.get("tags"), list):
        raw_tags = item.get("tags_json")
        if isinstance(raw_tags, str) and raw_tags:
            try:
                item["tags"] = normalize_tags(json.loads(raw_tags))
            except json.JSONDecodeError:
                item["tags"] = []
        else:
            meta = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
            item["tags"] = normalize_tags(meta.get("tags"))
    if "asset_id" not in item:
        item["asset_id"] = int(item.get("media_asset_id") or item.get("id") or 0)
    if "broll_id" not in item:
        item["broll_id"] = int(item.get("id") or 0)
    return item


def register_media_asset(
    *,
    title: str,
    source_platform: str,
    source_url: str = "",
    asset_type: str = "video",
    file_path: str | Path | None = None,
    cover_path: str | Path | None = None,
    watermark_removed: int | bool = 0,
    dhash_before: str = "",
    dhash_after: str = "",
    hamming_dist: int = 0,
    cc_subtitles: list[dict[str, Any]] | None = None,
    top_comments: list[dict[str, Any]] | None = None,
    metadata: dict[str, Any] | None = None,
    probe_info: dict[str, Any] | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Register a downloaded video/audio/image into `media_assets` for full studio compatibility."""
    ensure_harvester_tables(db_path)
    fp_str = str(file_path) if file_path else ""
    cp_str = str(cover_path) if cover_path else ""
    info = probe_info if probe_info is not None else (probe_media(fp_str) if fp_str and Path(fp_str).is_file() else {})

    duration_sec = round(float(info.get("duration_sec") or 0.0), 3)
    width = int(info.get("width") or 0)
    height = int(info.get("height") or 0)
    if not dhash_after and cp_str and Path(cp_str).is_file():
        dhash_after = compute_dhash(cp_str)

    now = utc_now()
    payload: dict[str, Any] = {
        "title": (title or "未命名素材").strip()[:160],
        "source_platform": (source_platform or "generic").strip(),
        "source_url": (source_url or "").strip(),
        "asset_type": (asset_type or "video").strip(),
        "file_path": fp_str,
        "cover_path": cp_str,
        "duration_sec": duration_sec,
        "width": width,
        "height": height,
        "watermark_removed": 1 if watermark_removed else 0,
        "dhash_before": dhash_before,
        "dhash_after": dhash_after,
        "hamming_dist": int(hamming_dist or 0),
        "cc_subtitles_json": json.dumps(cc_subtitles or [], ensure_ascii=False),
        "top_comments_json": json.dumps(top_comments or [], ensure_ascii=False),
        "metadata_json": json.dumps(metadata or {}, ensure_ascii=False),
        "created_at": now,
    }

    with db_cursor(db_path) as cur:
        cols = _table_columns(cur, "media_assets")
        valid = {k: v for k, v in payload.items() if k in cols}
        col_sql = ", ".join(valid.keys())
        val_sql = ", ".join("?" for _ in valid)
        cur.execute(f"INSERT INTO media_assets ({col_sql}) VALUES ({val_sql})", tuple(valid.values()))
        asset_id = int(cur.lastrowid or 0)
        row = cur.execute("SELECT * FROM media_assets WHERE id = ? LIMIT 1", (asset_id,)).fetchone()

    out = row_to_dict(row) or {"id": asset_id, **payload}
    out["media_url"] = media_url_for(fp_str) if fp_str else ""
    out["cover_url"] = media_url_for(cp_str) if cp_str else ""
    return out


def register_harvested_material(
    *,
    title: str,
    source_platform: str,
    source_provider: str = "yt_dlp",
    source_url: str = "",
    asset_type: str = "video",
    category: str = "harvested",
    file_path: str | Path | None = None,
    cover_path: str | Path | None = None,
    subtitle_path: str | Path | None = None,
    audio_path: str | Path | None = None,
    license_name: str = "",
    author: str = "",
    watermark_removed: int | bool = 0,
    dhash_before: str = "",
    dhash_after: str = "",
    hamming_dist: int = 0,
    tags: list[str] | str | None = None,
    cc_subtitles: list[dict[str, Any]] | None = None,
    top_comments: list[dict[str, Any]] | None = None,
    metadata: dict[str, Any] | None = None,
    existing_media_asset_id: int = 0,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Register harvested asset into BOTH `media_assets` and `broll_library` atomically."""
    ensure_harvester_tables(db_path)
    fp_str = str(file_path) if file_path else ""
    cp_str = str(cover_path) if cover_path else ""
    sp_str = str(subtitle_path) if subtitle_path else ""
    ap_str = str(audio_path) if audio_path else ""

    info = probe_media(fp_str) if fp_str and Path(fp_str).is_file() else {}
    duration_sec = round(float(info.get("duration_sec") or 0.0), 3)
    width = int(info.get("width") or 0)
    height = int(info.get("height") or 0)
    fps = round(float(info.get("fps") or 0.0), 3)
    video_codec = str(info.get("video_codec") or "")
    audio_codec = str(info.get("audio_codec") or "")
    size_bytes = int(info.get("size_bytes") or (Path(fp_str).stat().st_size if fp_str and Path(fp_str).is_file() else 0))

    norm_tags = normalize_tags(tags)
    merged_meta: dict[str, Any] = dict(metadata or {})
    merged_meta.update(
        {
            "tags": norm_tags,
            "source_provider": source_provider,
            "category": category,
            "license": license_name,
            "author": author,
            "subtitle_path": sp_str,
            "audio_path": ap_str,
            "video_codec": video_codec,
            "audio_codec": audio_codec,
            "size_bytes": size_bytes,
        }
    )

    if existing_media_asset_id > 0:
        media_asset_id = int(existing_media_asset_id)
    else:
        media_row = register_media_asset(
            title=title,
            source_platform=source_platform,
            source_url=source_url,
            asset_type=asset_type,
            file_path=fp_str,
            cover_path=cp_str,
            watermark_removed=watermark_removed,
            dhash_before=dhash_before,
            dhash_after=dhash_after,
            hamming_dist=hamming_dist,
            cc_subtitles=cc_subtitles,
            top_comments=top_comments,
            metadata=merged_meta,
            probe_info=info,
            db_path=db_path,
        )
        media_asset_id = int(media_row["id"])

    now = utc_now()
    orientation = infer_orientation(width, height)
    clean_title = (title or "未命名素材").strip()[:160]
    cat_clean = (category or "broll").strip().lower()
    if (asset_type or "").strip().lower() == "audio":
        lib_asset_type = "audio"
    elif cat_clean == "broll":
        lib_asset_type = "broll"
    elif cat_clean in ("shot", "shot_slice"):
        lib_asset_type = "shot"
    else:
        lib_asset_type = (asset_type or "video").strip()

    with db_cursor(db_path) as cur:
        cur.execute(
            """
            INSERT INTO broll_library (
                media_asset_id, title, source_platform, source_provider, source_url,
                asset_type, category, orientation, file_path, cover_path,
                subtitle_path, audio_path, duration_sec, width, height, fps,
                video_codec, audio_codec, size_bytes, license, author,
                watermark_removed, tags_json, metadata_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                media_asset_id,
                clean_title,
                (source_platform or "generic").strip(),
                (source_provider or "harvester").strip(),
                (source_url or "").strip(),
                lib_asset_type,
                cat_clean,
                orientation,
                fp_str,
                cp_str,
                sp_str,
                ap_str,
                duration_sec,
                width,
                height,
                fps,
                video_codec,
                audio_codec,
                size_bytes,
                (license_name or "").strip(),
                (author or "").strip(),
                1 if watermark_removed else 0,
                json.dumps(norm_tags, ensure_ascii=False),
                json.dumps(merged_meta, ensure_ascii=False),
                now,
                now,
            ),
        )
        broll_id = int(cur.lastrowid or 0)
        row = cur.execute("SELECT * FROM broll_library WHERE id = ? LIMIT 1", (broll_id,)).fetchone()

    item = _hydrate_material_dict(row_to_dict(row) or {"id": broll_id, "media_asset_id": media_asset_id})
    item["broll_id"] = broll_id
    item["asset_id"] = media_asset_id
    item["media_asset_id"] = media_asset_id
    item["probe"] = info
    return item


def create_harvest_job(
    raw_input: str,
    *,
    resolved_url: str = "",
    platform: str = "unknown",
    mode: str = "video",
    quality: str = "720p",
    engine: str = "yt_dlp",
    options: dict[str, Any] | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Create and persist a new row in `harvest_jobs`."""
    ensure_harvester_tables(db_path)
    job_uid = f"hjob_{uuid.uuid4().hex[:12]}"
    now = utc_now()
    with db_cursor(db_path) as cur:
        cur.execute(
            """
            INSERT INTO harvest_jobs (
                job_uid, raw_input, resolved_url, platform, mode, quality,
                engine, status, progress, options_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'running', 5.0, ?, ?, ?)
            """,
            (
                job_uid,
                (raw_input or "")[:1000],
                (resolved_url or "")[:1000],
                platform or "unknown",
                mode or "video",
                quality or "720p",
                engine or "yt_dlp",
                json.dumps(options or {}, ensure_ascii=False),
                now,
                now,
            ),
        )
        job_id = int(cur.lastrowid or 0)
        row = cur.execute("SELECT * FROM harvest_jobs WHERE id = ? LIMIT 1", (job_id,)).fetchone()
    return row_to_dict(row) or {"id": job_id, "job_uid": job_uid}


def update_harvest_job(
    job_id_or_uid: int | str,
    db_path: Path | str | None = None,
    **fields: Any,
) -> dict[str, Any] | None:
    """Update status, progress, output paths, or error details on a `harvest_jobs` record."""
    ensure_harvester_tables(db_path)
    allowed = {
        "resolved_url",
        "platform",
        "mode",
        "quality",
        "engine",
        "status",
        "progress",
        "media_asset_id",
        "broll_id",
        "file_path",
        "cover_path",
        "subtitle_path",
        "audio_path",
        "title",
        "duration_sec",
        "error_message",
        "options_json",
        "result_json",
    }
    updates: dict[str, Any] = {}
    for k, v in fields.items():
        col = f"{k}_json" if k in ("options", "result") else k
        if col not in allowed:
            continue
        if col.endswith("_json") and not isinstance(v, str):
            updates[col] = json.dumps(v if v is not None else {}, ensure_ascii=False)
        else:
            updates[col] = v
    updates["updated_at"] = utc_now()

    where_col = "id" if isinstance(job_id_or_uid, int) else "job_uid"
    set_sql = ", ".join(f"{col} = ?" for col in updates.keys())
    params = [*updates.values(), job_id_or_uid]

    with db_cursor(db_path) as cur:
        cur.execute(f"UPDATE harvest_jobs SET {set_sql} WHERE {where_col} = ?", params)
        row = cur.execute(f"SELECT * FROM harvest_jobs WHERE {where_col} = ? LIMIT 1", (job_id_or_uid,)).fetchone()
    return row_to_dict(row)


def list_harvest_jobs(
    status: str | None = None,
    platform: str | None = None,
    limit: int = 50,
    offset: int = 0,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """List recent harvest jobs filtered optionally by status or platform."""
    ensure_harvester_tables(db_path)
    clauses: list[str] = []
    params: list[Any] = []
    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if platform and platform != "all":
        clauses.append("platform = ?")
        params.append(platform)
    where_sql = f" WHERE {' AND '.join(clauses)}" if clauses else ""
    safe_limit = max(1, min(200, int(limit)))
    safe_offset = max(0, int(offset))
    with db_cursor(db_path) as cur:
        rows = cur.execute(
            f"SELECT * FROM harvest_jobs{where_sql} ORDER BY id DESC LIMIT ? OFFSET ?",
            [*params, safe_limit, safe_offset],
        ).fetchall()
    return rows_to_dicts(rows)


def _sync_unlinked_media_assets(db_path: Path | str | None = None) -> None:
    """Import any legacy `media_assets` rows not yet linked into `broll_library`."""
    ensure_harvester_tables(db_path)
    with db_cursor(db_path) as cur:
        unlinked = cur.execute(
            """
            SELECT ma.*
            FROM media_assets ma
            LEFT JOIN broll_library bl ON bl.media_asset_id = ma.id
            WHERE bl.id IS NULL
            ORDER BY ma.id ASC
            """
        ).fetchall()
        if not unlinked:
            return
        now = utc_now()
        for row in unlinked:
            d = row_to_dict(row) or {}
            fp = str(d.get("file_path") or "")
            w = int(d.get("width") or 0)
            h = int(d.get("height") or 0)
            size_b = Path(fp).stat().st_size if fp and Path(fp).is_file() else 0
            meta = d.get("metadata") if isinstance(d.get("metadata"), dict) else {}
            tags = normalize_tags(meta.get("tags"))
            cur.execute(
                """
                INSERT INTO broll_library (
                    media_asset_id, title, source_platform, source_provider, source_url,
                    asset_type, category, orientation, file_path, cover_path,
                    duration_sec, width, height, size_bytes, watermark_removed,
                    tags_json, metadata_json, created_at, updated_at
                ) VALUES (?, ?, ?, 'legacy_extractor', ?, ?, 'harvested', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(d["id"]),
                    str(d.get("title") or "历史提取素材")[:160],
                    str(d.get("source_platform") or "local"),
                    str(d.get("source_url") or ""),
                    str(d.get("asset_type") or "video"),
                    infer_orientation(w, h),
                    fp,
                    str(d.get("cover_path") or ""),
                    float(d.get("duration_sec") or 0.0),
                    w,
                    h,
                    size_b,
                    int(d.get("watermark_removed") or 0),
                    json.dumps(tags, ensure_ascii=False),
                    json.dumps(meta, ensure_ascii=False),
                    str(d.get("created_at") or now),
                    now,
                ),
            )


def get_material_item(
    item_id: int,
    *,
    by_media_asset_id: bool = False,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Lookup a Material Library item by `broll_library.id` or `media_assets.id`."""
    _sync_unlinked_media_assets(db_path)
    with db_cursor(db_path) as cur:
        if by_media_asset_id:
            row = cur.execute(
                "SELECT * FROM broll_library WHERE media_asset_id = ? ORDER BY id DESC LIMIT 1",
                (int(item_id),),
            ).fetchone()
            if row is None:
                row = cur.execute(
                    "SELECT * FROM broll_library WHERE id = ? LIMIT 1",
                    (int(item_id),),
                ).fetchone()
        else:
            row = cur.execute(
                "SELECT * FROM broll_library WHERE id = ? LIMIT 1",
                (int(item_id),),
            ).fetchone()
            if row is None:
                row = cur.execute(
                    "SELECT * FROM broll_library WHERE media_asset_id = ? ORDER BY id DESC LIMIT 1",
                    (int(item_id),),
                ).fetchone()
    if row is None:
        return None
    return _hydrate_material_dict(row_to_dict(row) or {})


def list_material_library(
    platform: str | None = None,
    asset_type: str | None = None,
    tag: str | None = None,
    query: str | None = None,
    category: str | None = None,
    orientation: str | None = None,
    limit: int = 60,
    offset: int = 0,
    include_legacy_assets: bool = True,
    db_path: Path | str | None = None,
    q: str | None = None,
) -> dict[str, Any]:
    """Query, search, and filter the unified Material & B-Roll Library."""
    ensure_harvester_tables(db_path)
    if include_legacy_assets:
        _sync_unlinked_media_assets(db_path)

    clauses: list[str] = []
    params: list[Any] = []

    if platform and platform.strip() and platform.strip().lower() != "all":
        clauses.append("source_platform = ?")
        params.append(platform.strip().lower())
    if asset_type and asset_type.strip() and asset_type.strip().lower() != "all":
        at_low = asset_type.strip().lower()
        if at_low == "broll":
            clauses.append("(asset_type = 'broll' OR category = 'broll')")
        elif at_low in ("shot", "shot_slice"):
            clauses.append("(asset_type = 'shot' OR category IN ('shot', 'shot_slice'))")
        elif at_low == "video":
            clauses.append("asset_type IN ('video', 'broll', 'shot')")
        else:
            clauses.append("asset_type = ?")
            params.append(at_low)
    if category and category.strip() and category.strip().lower() != "all":
        clauses.append("category = ?")
        params.append(category.strip().lower())
    if orientation and orientation.strip() and orientation.strip().lower() != "all":
        clauses.append("orientation = ?")
        params.append(orientation.strip().lower())
    if tag and tag.strip():
        clean_tag = tag.strip().lstrip("#")
        clauses.append("LOWER(tags_json) LIKE ?")
        params.append(f'%"{clean_tag.lower()}"%')
    effective_query = (query if query is not None else q) or ""
    if effective_query.strip():
        like_q = f"%{effective_query.strip()}%"
        clauses.append("(title LIKE ? OR tags_json LIKE ? OR author LIKE ? OR source_platform LIKE ?)")
        params.extend([like_q, like_q, like_q, like_q])

    where_sql = f" WHERE {' AND '.join(clauses)}" if clauses else ""
    safe_limit = max(1, min(500, int(limit)))
    safe_offset = max(0, int(offset))

    with db_cursor(db_path) as cur:
        total_row = cur.execute(f"SELECT COUNT(*) FROM broll_library{where_sql}", params).fetchone()
        total = int(total_row[0]) if total_row else 0

        rows = cur.execute(
            f"SELECT * FROM broll_library{where_sql} ORDER BY id DESC LIMIT ? OFFSET ?",
            [*params, safe_limit, safe_offset],
        ).fetchall()

        plat_rows = cur.execute(
            "SELECT source_platform, COUNT(*) AS cnt FROM broll_library GROUP BY source_platform ORDER BY cnt DESC"
        ).fetchall()
        type_rows = cur.execute(
            "SELECT asset_type, COUNT(*) AS cnt FROM broll_library GROUP BY asset_type ORDER BY cnt DESC"
        ).fetchall()
        tag_rows = cur.execute("SELECT tags_json FROM broll_library WHERE tags_json != '[]' LIMIT 300").fetchall()

    items = [_hydrate_material_dict(d) for d in rows_to_dicts(rows)]
    tag_counts: dict[str, int] = {}
    for tr in tag_rows:
        try:
            parsed = json.loads(tr["tags_json"] or "[]")
            if isinstance(parsed, list):
                for t in parsed:
                    ts = str(t).strip()
                    if ts:
                        tag_counts[ts] = tag_counts.get(ts, 0) + 1
        except (json.JSONDecodeError, TypeError):
            continue

    sorted_tags = [k for k, _ in sorted(tag_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:40]]
    return {
        "ok": True,
        "items": items,
        "materials": items,
        "assets": items,
        "count": len(items),
        "total": total,
        "limit": safe_limit,
        "offset": safe_offset,
        "has_more": (safe_offset + len(items)) < total,
        "facets": {
            "platforms": {str(r["source_platform"]): int(r["cnt"]) for r in plat_rows},
            "asset_types": {str(r["asset_type"]): int(r["cnt"]) for r in type_rows},
            "tags": sorted_tags,
        },
    }


def tag_material_item(
    item_id: int,
    tags: list[str] | str,
    mode: str = "set",
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Update tags on a Material Library item (`mode`: `set`, `add`, or `remove`) and sync `media_assets`."""
    item = get_material_item(int(item_id), db_path=db_path)
    if item is None:
        raise ValueError(f"未找到素材库条目 #{item_id}")

    incoming = normalize_tags(tags)
    existing = normalize_tags(item.get("tags") or [])
    op = (mode or "set").strip().lower()
    if op in ("add", "append"):
        final_tags = normalize_tags([*existing, *incoming])
    elif op in ("remove", "delete"):
        rem_low = {t.lower() for t in incoming}
        final_tags = [t for t in existing if t.lower() not in rem_low]
    else:
        final_tags = incoming

    broll_id = int(item["id"])
    media_asset_id = int(item.get("media_asset_id") or 0)
    now = utc_now()

    meta = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
    meta["tags"] = final_tags

    with db_cursor(db_path) as cur:
        cur.execute(
            "UPDATE broll_library SET tags_json = ?, metadata_json = ?, updated_at = ? WHERE id = ?",
            (
                json.dumps(final_tags, ensure_ascii=False),
                json.dumps(meta, ensure_ascii=False),
                now,
                broll_id,
            ),
        )
        if media_asset_id > 0:
            ma_row = cur.execute(
                "SELECT metadata_json FROM media_assets WHERE id = ? LIMIT 1",
                (media_asset_id,),
            ).fetchone()
            if ma_row:
                try:
                    ma_meta = json.loads(ma_row["metadata_json"] or "{}")
                except json.JSONDecodeError:
                    ma_meta = {}
                if not isinstance(ma_meta, dict):
                    ma_meta = {}
                ma_meta["tags"] = final_tags
                cur.execute(
                    "UPDATE media_assets SET metadata_json = ? WHERE id = ?",
                    (json.dumps(ma_meta, ensure_ascii=False), media_asset_id),
                )

    updated = get_material_item(broll_id, db_path=db_path)
    return updated or {**item, "tags": final_tags}


def update_material_tracks(
    item_id: int,
    *,
    subtitle_path: str | Path | None = None,
    audio_path: str | Path | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Attach extracted `.srt` or `.mp3` paths back onto an existing `broll_library` item."""
    item = get_material_item(int(item_id), db_path=db_path)
    if not item:
        return None
    updates: list[str] = ["updated_at = ?"]
    params: list[Any] = [utc_now()]
    if subtitle_path is not None:
        updates.append("subtitle_path = ?")
        params.append(str(subtitle_path))
    if audio_path is not None:
        updates.append("audio_path = ?")
        params.append(str(audio_path))
    params.append(int(item["id"]))
    with db_cursor(db_path) as cur:
        cur.execute(f"UPDATE broll_library SET {', '.join(updates)} WHERE id = ?", params)
    return get_material_item(int(item["id"]), db_path=db_path)


def delete_material_item(
    item_id: int,
    *,
    delete_files: bool = False,
    delete_media_asset: bool = True,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Delete a material item from `broll_library` (and optionally `media_assets` & disk files)."""
    item = get_material_item(int(item_id), db_path=db_path)
    if item is None:
        raise ValueError(f"未找到素材库条目 #{item_id}")

    broll_id = int(item["id"])
    media_asset_id = int(item.get("media_asset_id") or 0)

    with db_cursor(db_path) as cur:
        cur.execute("DELETE FROM broll_library WHERE id = ?", (broll_id,))
        if delete_media_asset and media_asset_id > 0:
            cur.execute("DELETE FROM media_assets WHERE id = ?", (media_asset_id,))

    removed_files: list[str] = []
    if delete_files:
        storage_root = STORAGE_DIR.resolve()
        for key in ("file_path", "cover_path", "subtitle_path", "audio_path"):
            raw_p = str(item.get(key) or "")
            if not raw_p:
                continue
            try:
                p = Path(raw_p).resolve()
                p.relative_to(storage_root)
                if p.is_file():
                    p.unlink()
                    removed_files.append(str(p))
            except (ValueError, OSError):
                continue

    return {
        "ok": True,
        "deleted_broll_id": broll_id,
        "deleted_media_asset_id": media_asset_id if delete_media_asset else 0,
        "removed_files": removed_files,
    }


def get_library_stats(db_path: Path | str | None = None) -> dict[str, Any]:
    """Return quick counts of `broll_library`, `media_assets`, and `harvest_jobs`."""
    ensure_harvester_tables(db_path)
    with db_cursor(db_path) as cur:
        broll_cnt = int((cur.execute("SELECT COUNT(*) FROM broll_library").fetchone() or [0])[0])
        assets_cnt = int((cur.execute("SELECT COUNT(*) FROM media_assets").fetchone() or [0])[0])
        jobs_cnt = int((cur.execute("SELECT COUNT(*) FROM harvest_jobs").fetchone() or [0])[0])
    return {
        "broll_library_count": broll_cnt,
        "media_assets_count": assets_cnt,
        "harvest_jobs_count": jobs_cnt,
    }
