"""SQLite (WAL) database schema, connection helpers, seeding, and settings store."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import (
    AIHOT_THRESHOLDS,
    COOKIES_DIR,
    DB_PATH,
    DEFAULT_PERSONA,
    INDUSTRY_DIR,
    PLATFORM_SPECS,
)
from .migrations import run_migrations

SECRET_SETTING_KEYS = {
    "llm_api_key",
    "image_api_key",
    "tts_api_key",
    "pexels_api_key",
    "pixabay_api_key",
    "wechat_app_secret",
    "proxy_url",
}

DEFAULT_SETTINGS: dict[str, str] = {
    "llm_provider": "openai_compatible",
    "llm_base_url": "",
    "llm_model": "gpt-4o-mini",
    "llm_api_key": "",
    "llm_temperature": "0.5",
    "tts_provider": "edge_tts",
    "tts_default_voice": "zh-CN-YunxiNeural",
    "tts_api_base_url": "",
    "tts_api_key": "",
    "tts_model": "",
    "image_api_base_url": "",
    "image_api_key": "",
    "image_model": "",
    "pexels_api_key": "",
    "pixabay_api_key": "",
    "wechat_app_id": "",
    "wechat_app_secret": "",
    "proxy_url": "",
    "threshold_t1": str(AIHOT_THRESHOLDS["T1"]),
    "threshold_t1_5": str(AIHOT_THRESHOLDS["T1_5"]),
    "threshold_t2": str(AIHOT_THRESHOLDS["T2"]),
    "persona_name": str(DEFAULT_PERSONA["name"]),
    "persona_handle": str(DEFAULT_PERSONA["handle"]),
    "persona_positioning": str(DEFAULT_PERSONA["positioning"]),
    "persona_tone": str(DEFAULT_PERSONA["tone"]),
    "persona_experience_bank": str(DEFAULT_PERSONA["experience_bank"]),
    "persona_signature_cta": str(DEFAULT_PERSONA["signature_cta"]),
    "persona_forbidden_topics": str(DEFAULT_PERSONA["forbidden_topics"]),
    "default_wechat_theme": "vermilion_editorial",
    "link_footnotes_enabled": "1",
    "brand_name": "OmniMedia Studio 声浪工坊",
}

EXTRA_DEFAULT_SOURCES: list[dict[str, Any]] = [
    {
        "id": "rss-arxiv-cs-ai",
        "name": "arXiv cs.AI",
        "kind": "rss",
        "config": {"feedUrl": "https://export.arxiv.org/rss/cs.AI"},
        "tier": "T1",
        "first_party": True,
        "owner_entity_id": "",
        "participation_mode": "editorial",
        "interval_minutes": 180,
        "tags": ["研究", "论文"],
        "enabled": 1,
    },
    {
        "id": "json-huggingface-daily-papers",
        "name": "Hugging Face Daily Papers",
        "kind": "json_api",
        "config": {"apiUrl": "https://huggingface.co/api/daily_papers"},
        "tier": "T1",
        "first_party": True,
        "owner_entity_id": "hugging-face",
        "participation_mode": "editorial",
        "interval_minutes": 180,
        "tags": ["官方", "论文", "开源"],
        "enabled": 1,
    },
    {
        "id": "json-hackernews-ai",
        "name": "Hacker News · AI",
        "kind": "json_api",
        "config": {
            "apiUrl": "https://hn.algolia.com/api/v1/search_by_date?query=AI%20OR%20LLM&tags=story&hitsPerPage=20"
        },
        "tier": "T2",
        "first_party": False,
        "owner_entity_id": "",
        "participation_mode": "editorial",
        "interval_minutes": 90,
        "tags": ["社区", "动态"],
        "enabled": 1,
    },
]

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS ai_sources (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    config_json TEXT DEFAULT '{}',
    tier TEXT DEFAULT 'T2',
    first_party INTEGER DEFAULT 0,
    owner_entity_id TEXT DEFAULT '',
    participation_mode TEXT DEFAULT 'editorial',
    interval_minutes INTEGER DEFAULT 120,
    tags_json TEXT DEFAULT '[]',
    site_fulltext INTEGER DEFAULT 0,
    syndicate_fulltext INTEGER DEFAULT 0,
    enabled INTEGER DEFAULT 1,
    last_fetched_at TEXT DEFAULT '',
    last_error TEXT DEFAULT '',
    item_count INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ai_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id TEXT DEFAULT '',
    source_name TEXT DEFAULT '',
    source_kind TEXT DEFAULT 'rss',
    tier TEXT DEFAULT 'T2',
    url TEXT UNIQUE,
    original_title TEXT DEFAULT '',
    zh_title TEXT DEFAULT '',
    raw_summary TEXT DEFAULT '',
    body_original TEXT DEFAULT '',
    body_zh TEXT DEFAULT '',
    answer_summary TEXT DEFAULT '',
    recommend_reason TEXT DEFAULT '',
    item_type TEXT DEFAULT 'industry_event',
    category TEXT DEFAULT 'industry',
    tags_json TEXT DEFAULT '[]',
    entities_json TEXT DEFAULT '[]',
    facts_json TEXT DEFAULT '{}',
    prefilter_status TEXT DEFAULT 'PASS',
    dim_scores_json TEXT DEFAULT '{}',
    score_1 REAL DEFAULT 0,
    score_2 REAL DEFAULT 0,
    final_score REAL DEFAULT 0,
    selected INTEGER DEFAULT 0,
    cluster_id INTEGER DEFAULT 0,
    prompt_hash TEXT DEFAULT '',
    published_at TEXT DEFAULT '',
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ai_clusters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    story_digest TEXT DEFAULT '',
    primary_item_id INTEGER DEFAULT 0,
    item_ids_json TEXT DEFAULT '[]',
    source_names_json TEXT DEFAULT '[]',
    unique_source_count INTEGER DEFAULT 1,
    item_count INTEGER DEFAULT 1,
    heat_score REAL DEFAULT 0,
    delta_6h REAL DEFAULT 0,
    is_rising INTEGER DEFAULT 0,
    is_new INTEGER DEFAULT 1,
    category TEXT DEFAULT 'industry',
    entities_json TEXT DEFAULT '[]',
    manual_locked INTEGER DEFAULT 0,
    first_seen_at TEXT DEFAULT '',
    last_seen_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT '',
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ai_cluster_relations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cluster_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL,
    other_item_id INTEGER DEFAULT 0,
    relation TEXT DEFAULT 'same_event',
    similarity REAL DEFAULT 0,
    reason TEXT DEFAULT '',
    manual_locked INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS ai_periodicals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    period_type TEXT NOT NULL,
    issue_key TEXT NOT NULL,
    title TEXT NOT NULL,
    lead_summary TEXT DEFAULT '',
    sections_json TEXT DEFAULT '[]',
    markdown_content TEXT DEFAULT '',
    item_count INTEGER DEFAULT 0,
    created_at TEXT DEFAULT '',
    UNIQUE(period_type, issue_key)
);

CREATE TABLE IF NOT EXISTS ai_selectbench_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_name TEXT DEFAULT 'gold.example.jsonl',
    prompt_hash TEXT DEFAULT '',
    sample_count INTEGER DEFAULT 0,
    best_threshold REAL DEFAULT 65,
    best_f1 REAL DEFAULT 0,
    best_precision REAL DEFAULT 0,
    best_recall REAL DEFAULT 0,
    curve_json TEXT DEFAULT '[]',
    cases_json TEXT DEFAULT '[]',
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS omni_trends (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL,
    rank INTEGER DEFAULT 0,
    title TEXT NOT NULL,
    url TEXT DEFAULT '',
    hot_score REAL DEFAULT 0,
    hot_label TEXT DEFAULT '',
    category TEXT DEFAULT '',
    summary TEXT DEFAULT '',
    author TEXT DEFAULT '',
    cover_url TEXT DEFAULT '',
    extra_json TEXT DEFAULT '{}',
    fetched_at TEXT DEFAULT '',
    created_at TEXT DEFAULT '',
    UNIQUE(platform, title)
);

CREATE TABLE IF NOT EXISTS scraped_articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url TEXT UNIQUE,
    title TEXT DEFAULT '',
    author TEXT DEFAULT '',
    source_name TEXT DEFAULT '',
    published_at TEXT DEFAULT '',
    markdown_content TEXT DEFAULT '',
    plain_text TEXT DEFAULT '',
    images_json TEXT DEFAULT '[]',
    word_count INTEGER DEFAULT 0,
    metadata_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS topic_dossiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic TEXT NOT NULL,
    keywords_json TEXT DEFAULT '[]',
    summary TEXT DEFAULT '',
    core_angle TEXT DEFAULT '',
    hv_json TEXT DEFAULT '{}',
    evidence_items_json TEXT DEFAULT '[]',
    trend_refs_json TEXT DEFAULT '[]',
    article_refs_json TEXT DEFAULT '[]',
    disassembly_refs_json TEXT DEFAULT '[]',
    ai_item_ids_json TEXT DEFAULT '[]',
    status TEXT DEFAULT 'ready',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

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

CREATE TABLE IF NOT EXISTS viral_disassemblies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_type TEXT NOT NULL,
    source_ref_id INTEGER DEFAULT 0,
    source_url TEXT DEFAULT '',
    title TEXT DEFAULT '',
    platform TEXT DEFAULT '',
    hook_formula TEXT DEFAULT '',
    transcript_json TEXT DEFAULT '[]',
    shots_json TEXT DEFAULT '[]',
    pacing_dna_json TEXT DEFAULT '{}',
    skeleton_json TEXT DEFAULT '{}',
    wpm REAL DEFAULT 0,
    total_duration_sec REAL DEFAULT 0,
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    subtitle TEXT DEFAULT '',
    topic TEXT DEFAULT '',
    dossier_id INTEGER DEFAULT 0,
    disassembly_id INTEGER DEFAULT 0,
    markdown_content TEXT DEFAULT '',
    wechat_html TEXT DEFAULT '',
    theme TEXT DEFAULT 'vermilion_editorial',
    link_footnotes_enabled INTEGER DEFAULT 1,
    cover_path TEXT DEFAULT '',
    cards_json TEXT DEFAULT '[]',
    hkr_score_json TEXT DEFAULT '{}',
    originality_json TEXT DEFAULT '{}',
    agent_cast_log_json TEXT DEFAULT '[]',
    rewrites_json TEXT DEFAULT '{}',
    word_count INTEGER DEFAULT 0,
    status TEXT DEFAULT 'draft',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS video_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    topic TEXT DEFAULT '',
    article_id INTEGER DEFAULT 0,
    dossier_id INTEGER DEFAULT 0,
    disassembly_id INTEGER DEFAULT 0,
    aspect_ratio TEXT DEFAULT '9:16',
    target_platform TEXT DEFAULT 'douyin',
    voice_id TEXT DEFAULT 'zh-CN-YunxiNeural',
    subtitle_style TEXT DEFAULT 'douyin_pop',
    bgm_style TEXT DEFAULT 'tech_pulse',
    ken_burns INTEGER DEFAULT 1,
    show_chapters INTEGER DEFAULT 0,
    scenes_json TEXT DEFAULT '[]',
    chapters_json TEXT DEFAULT '[]',
    tags_json TEXT DEFAULT '[]',
    short_title TEXT DEFAULT '',
    description TEXT DEFAULT '',
    output_video_path TEXT DEFAULT '',
    voiceover_path TEXT DEFAULT '' ,
    srt_path TEXT DEFAULT '',
    vtt_path TEXT DEFAULT '',
    cover_path TEXT DEFAULT '',
    duration_sec REAL DEFAULT 0,
    originality_json TEXT DEFAULT '{}',
    status TEXT DEFAULT 'draft',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS publish_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT UNIQUE NOT NULL,
    display_name TEXT DEFAULT '',
    account_name TEXT DEFAULT '',
    auth_mode TEXT DEFAULT 'cookie',
    cookie_path TEXT DEFAULT '',
    cookie_valid INTEGER DEFAULT 0,
    last_checked_at TEXT DEFAULT '',
    config_json TEXT DEFAULT '{}',
    status TEXT DEFAULT 'unconfigured',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS publish_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id TEXT DEFAULT '',
    platform TEXT NOT NULL,
    article_id INTEGER DEFAULT 0,
    video_id INTEGER DEFAULT 0,
    mode TEXT DEFAULT 'package',
    title TEXT DEFAULT '',
    short_title TEXT DEFAULT '',
    payload_json TEXT DEFAULT '{}',
    compliance_report_json TEXT DEFAULT '{}',
    passed INTEGER DEFAULT 0,
    bundle_path TEXT DEFAULT '',
    bundle_url TEXT DEFAULT '',
    remote_url TEXT DEFAULT '',
    screenshot_path TEXT DEFAULT '',
    status TEXT DEFAULT 'pending',
    error_message TEXT DEFAULT '',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS async_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_type TEXT NOT NULL,
    title TEXT DEFAULT '',
    status TEXT DEFAULT 'pending',
    progress REAL DEFAULT 0,
    step TEXT DEFAULT '',
    result_json TEXT DEFAULT '{}',
    error TEXT DEFAULT '',
    created_at TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT DEFAULT '',
    updated_at TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_ai_items_selected ON ai_items(selected, final_score DESC);
CREATE INDEX IF NOT EXISTS idx_ai_items_cluster ON ai_items(cluster_id);
CREATE INDEX IF NOT EXISTS idx_ai_items_published ON ai_items(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_omni_trends_platform ON omni_trends(platform, rank ASC);
CREATE INDEX IF NOT EXISTS idx_publish_jobs_batch ON publish_jobs(batch_id);
CREATE INDEX IF NOT EXISTS idx_async_tasks_status ON async_tasks(status, created_at DESC);
"""


def utc_now() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_conn(db_path: Path | str | None = None) -> sqlite3.Connection:
    """Open a SQLite connection configured with WAL mode and Row factory."""
    target = Path(db_path) if db_path else DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), timeout=20.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA busy_timeout=10000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def row_to_dict(row: sqlite3.Row | dict[str, Any] | None) -> dict[str, Any] | None:
    """Convert a SQLite Row to dict, decoding *_json fields into base keys while preserving originals."""
    if row is None:
        return None
    data = dict(row)
    parsed_additions: dict[str, Any] = {}
    for key, value in data.items():
        if key.endswith("_json"):
            base_key = key[:-5]
            if base_key not in data:
                if isinstance(value, str):
                    try:
                        parsed_additions[base_key] = json.loads(value) if value else None
                    except json.JSONDecodeError:
                        parsed_additions[base_key] = [] if value.strip().startswith("[") else {}
                else:
                    parsed_additions[base_key] = value
    data.update(parsed_additions)
    return data


def rows_to_dicts(rows: list[sqlite3.Row] | tuple[sqlite3.Row, ...] | Any) -> list[dict[str, Any]]:
    """Convert a sequence of SQLite Rows to dicts with decoded *_json companion keys."""
    result: list[dict[str, Any]] = []
    for row in rows:
        item = row_to_dict(row)
        if item is not None:
            result.append(item)
    return result


def _seed_ai_sources(conn: sqlite3.Connection) -> None:
    now = utc_now()
    sources: list[dict[str, Any]] = []
    src_file = INDUSTRY_DIR / "sources.json"
    if src_file.is_file():
        try:
            payload = json.loads(src_file.read_text(encoding="utf-8"))
            raw_list = payload.get("sources", payload) if isinstance(payload, dict) else payload
            if isinstance(raw_list, list):
                sources.extend(raw_list)
        except (OSError, json.JSONDecodeError):
            pass

    sources.extend(EXTRA_DEFAULT_SOURCES)

    for src in sources:
        if not isinstance(src, dict) or not src.get("id") or not src.get("name"):
            continue
        conn.execute(
            """
            INSERT OR IGNORE INTO ai_sources (
                id, name, kind, config_json, tier, first_party, owner_entity_id,
                participation_mode, interval_minutes, tags_json, site_fulltext,
                syndicate_fulltext, enabled, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(src["id"]),
                str(src["name"]),
                str(src.get("kind", "rss")),
                json.dumps(src.get("config", {}), ensure_ascii=False),
                str(src.get("tier", "T2")),
                1 if src.get("first_party") else 0,
                str(src.get("owner_entity_id", "")),
                str(src.get("participation_mode", "editorial")),
                int(src.get("interval_minutes", 120)),
                json.dumps(src.get("tags", []), ensure_ascii=False),
                1 if src.get("site_fulltext") else 0,
                1 if src.get("syndicate_fulltext") else 0,
                int(src.get("enabled", 1)),
                now,
            ),
        )


def _seed_settings(conn: sqlite3.Connection) -> None:
    now = utc_now()
    for key, value in DEFAULT_SETTINGS.items():
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
            (key, value, now),
        )


def _seed_publish_accounts(conn: sqlite3.Connection) -> None:
    now = utc_now()
    for platform, spec in PLATFORM_SPECS.items():
        auth_mode = "api" if platform == "wechat_mp" else "cookie"
        default_cookie = str(COOKIES_DIR / f"{platform}_storage_state.json") if auth_mode == "cookie" else ""
        conn.execute(
            """
            INSERT OR IGNORE INTO publish_accounts (
                platform, display_name, account_name, auth_mode, cookie_path,
                cookie_valid, config_json, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 0, ?, 'unconfigured', ?, ?)
            """,
            (
                platform,
                str(spec.get("name", platform)),
                "",
                auth_mode,
                default_cookie,
                json.dumps({"creator_url": spec.get("creator_url", "")}, ensure_ascii=False),
                now,
                now,
            ),
        )


def _seed_automation_rules(conn: sqlite3.Connection) -> None:
    """Seed 2 default cron automation rules on fresh v3 upgrade when automation_rules is empty."""
    row = conn.execute("SELECT COUNT(*) FROM automation_rules").fetchone()
    existing_count = int(row[0]) if row else 0
    if existing_count > 0:
        return

    now = utc_now()
    default_rules = [
        (
            "每日早八点 AIHOT 情报自动成文成片",
            "0 8 * * *",
            "daily_aihot_brief",
            json.dumps(
                {
                    "mode": "aihot",
                    "angle": "contrarian",
                    "video_mode": "single",
                    "target_platform": "wechat_mp",
                    "export_jianying": True,
                    "create_calendar": True,
                },
                ensure_ascii=False,
            ),
            1,
            now,
        ),
        (
            "工作日傍晚全网科技热榜双人播客",
            "0 19 * * 1-5",
            "dual_host_podcast_pack",
            json.dumps(
                {
                    "mode": "trend",
                    "angle": "deep_dive",
                    "video_mode": "podcast",
                    "target_platform": "bilibili",
                    "export_jianying": True,
                    "create_calendar": True,
                },
                ensure_ascii=False,
            ),
            1,
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO automation_rules (
            name, cron_expr, pipeline_preset, config_json, enabled, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        default_rules,
    )


def init_db(db_path: Path | str | None = None) -> None:
    """Create all 17 v2 tables, apply v3 versioned migrations, and seed defaults."""
    with get_conn(db_path) as conn:
        conn.executescript(_SCHEMA_SQL)
        _seed_ai_sources(conn)
        _seed_settings(conn)
        _seed_publish_accounts(conn)
        run_migrations(conn)
        _seed_automation_rules(conn)
        conn.commit()


def get_setting(key: str, default: str = "") -> str:
    """Fetch a single setting value from SQLite."""
    try:
        with get_conn() as conn:
            row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
            if row is not None and row["value"] is not None:
                return str(row["value"])
    except sqlite3.OperationalError:
        pass
    return default


def set_setting(key: str, value: Any) -> None:
    """Insert or update a single setting value."""
    text_val = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO settings (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            """,
            (str(key), text_val, utc_now()),
        )
        conn.commit()


def _mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 8:
        return "*" * len(value)
    return f"{value[:3]}{'*' * min(8, len(value) - 6)}{value[-3:]}"


def get_all_settings(mask_secrets: bool = True) -> dict[str, str]:
    """Return all settings, optionally masking secret API keys and app secrets."""
    result: dict[str, str] = dict(DEFAULT_SETTINGS)
    try:
        with get_conn() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
            for row in rows:
                result[str(row["key"])] = "" if row["value"] is None else str(row["value"])
    except sqlite3.OperationalError:
        pass

    if mask_secrets:
        for secret_key in SECRET_SETTING_KEYS:
            if result.get(secret_key):
                result[secret_key] = _mask_secret(result[secret_key])
    return result
