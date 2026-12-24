"""SQLite persistence layer for OmniMedia Studio (9 core tables)."""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

from backend.config import AIHOT_SEED_SOURCES, DB_PATH, DEFAULT_PERSONA


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


@contextmanager
def get_conn() -> Iterable[sqlite3.Connection]:
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS trends (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                platform TEXT NOT NULL,
                platform_label TEXT NOT NULL,
                title TEXT NOT NULL,
                summary TEXT DEFAULT '',
                url TEXT DEFAULT '',
                hot_value TEXT DEFAULT '',
                normalized_score INTEGER DEFAULT 75,
                category TEXT DEFAULT '综合',
                extra_json TEXT DEFAULT '{}',
                fetched_at TEXT NOT NULL,
                UNIQUE(platform, title)
            );

            CREATE TABLE IF NOT EXISTS ai_sources (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT 'rss',
                feed_url TEXT NOT NULL,
                tier TEXT NOT NULL DEFAULT 'T2',
                first_party INTEGER NOT NULL DEFAULT 0,
                enabled INTEGER NOT NULL DEFAULT 1,
                last_fetched_at TEXT DEFAULT '',
                last_count INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS ai_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_id TEXT NOT NULL,
                source_name TEXT NOT NULL,
                tier TEXT NOT NULL DEFAULT 'T2',
                url TEXT NOT NULL UNIQUE,
                original_title TEXT NOT NULL,
                zh_title TEXT NOT NULL,
                raw_summary TEXT DEFAULT '',
                answer_summary TEXT DEFAULT '',
                recommend_reason TEXT DEFAULT '',
                category TEXT DEFAULT 'industry',
                tags_json TEXT DEFAULT '[]',
                entities_json TEXT DEFAULT '[]',
                prefilter_status TEXT DEFAULT 'PASS',
                score_1 INTEGER DEFAULT 0,
                score_2 INTEGER DEFAULT 0,
                final_score INTEGER DEFAULT 0,
                selected INTEGER DEFAULT 0,
                cluster_id INTEGER DEFAULT 0,
                published_at TEXT DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ai_clusters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                cluster_key TEXT NOT NULL UNIQUE,
                cluster_title TEXT NOT NULL,
                summary TEXT DEFAULT '',
                category TEXT DEFAULT 'industry',
                entities_json TEXT DEFAULT '[]',
                source_count INTEGER DEFAULT 1,
                heat_score REAL DEFAULT 0.0,
                is_rising INTEGER DEFAULT 0,
                is_new INTEGER DEFAULT 1,
                item_ids_json TEXT DEFAULT '[]',
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ai_digests (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                issue_date TEXT NOT NULL,
                title TEXT NOT NULL,
                lead_summary TEXT DEFAULT '',
                sections_json TEXT DEFAULT '[]',
                markdown_content TEXT DEFAULT '',
                item_count INTEGER DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS assets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                source_platform TEXT DEFAULT 'upload',
                source_url TEXT DEFAULT '',
                asset_type TEXT NOT NULL DEFAULT 'video',
                file_path TEXT NOT NULL,
                cover_path TEXT DEFAULT '',
                duration_sec REAL DEFAULT 0.0,
                width INTEGER DEFAULT 0,
                height INTEGER DEFAULT 0,
                watermark_removed INTEGER DEFAULT 0,
                metadata_json TEXT DEFAULT '{}',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS articles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trend_id INTEGER DEFAULT 0,
                source_type TEXT DEFAULT 'trend',
                title TEXT NOT NULL,
                subtitle TEXT DEFAULT '',
                digest TEXT DEFAULT '',
                angle_type TEXT DEFAULT 'contrarian',
                persona TEXT DEFAULT '',
                markdown_content TEXT NOT NULL,
                wechat_html TEXT DEFAULT '',
                theme TEXT DEFAULT 'vermilion_editorial',
                cover_path TEXT DEFAULT '',
                originality_score INTEGER DEFAULT 0,
                compliance_json TEXT DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS video_projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                trend_id INTEGER DEFAULT 0,
                title TEXT NOT NULL,
                short_title TEXT DEFAULT '',
                target_platform TEXT DEFAULT 'douyin',
                aspect_ratio TEXT DEFAULT '9:16',
                angle_type TEXT DEFAULT 'contrarian',
                voice_id TEXT DEFAULT 'zh-CN-YunxiNeural',
                speech_rate TEXT DEFAULT '+6%',
                bgm_style TEXT DEFAULT 'tech_pulse',
                theme TEXT DEFAULT 'vermilion',
                scenes_json TEXT DEFAULT '[]',
                audio_path TEXT DEFAULT '',
                srt_path TEXT DEFAULT '',
                cover_path TEXT DEFAULT '',
                video_path TEXT DEFAULT '',
                duration_sec REAL DEFAULT 0.0,
                width INTEGER DEFAULT 0,
                height INTEGER DEFAULT 0,
                status TEXT DEFAULT 'draft',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS publish_jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content_type TEXT NOT NULL,
                content_id INTEGER DEFAULT 0,
                platform TEXT NOT NULL,
                mode TEXT DEFAULT 'sandbox_bundle',
                adapted_payload_json TEXT DEFAULT '{}',
                compliance_passed INTEGER DEFAULT 0,
                compliance_report_json TEXT DEFAULT '{}',
                bundle_path TEXT DEFAULT '',
                status TEXT DEFAULT 'prepared',
                log_text TEXT DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )

        # Seed default AIHOT sources if absent
        for src in AIHOT_SEED_SOURCES:
            conn.execute(
                """
                INSERT OR IGNORE INTO ai_sources (id, name, kind, feed_url, tier, first_party, enabled)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    src["id"],
                    src["name"],
                    src["kind"],
                    src["feed_url"],
                    src["tier"],
                    src["first_party"],
                    src["enabled"],
                ),
            )

        # Seed default persona if absent
        now = utc_now()
        default_settings = {
            "persona": DEFAULT_PERSONA,
            "author_name": "声浪观察局",
            "llm_base_url": "",
            "llm_model": "gpt-4o-mini",
            "llm_api_key": "",
            "wechat_app_id": "",
            "wechat_app_secret": "",
        }
        for key, val in default_settings.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)",
                (key, json.dumps(val, ensure_ascii=False), now),
            )


def get_setting(key: str, default: Any = None) -> Any:
    with get_conn() as conn:
        row = conn.execute("SELECT value_json FROM settings WHERE key = ?", (key,)).fetchone()
        if not row:
            return default
        try:
            return json.loads(row["value_json"])
        except json.JSONDecodeError:
            return default


def set_setting(key: str, value: Any) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at
            """,
            (key, json.dumps(value, ensure_ascii=False), utc_now()),
        )


def get_all_settings(mask_secrets: bool = True) -> Dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute("SELECT key, value_json FROM settings").fetchall()
    result: Dict[str, Any] = {}
    for row in rows:
        try:
            val = json.loads(row["value_json"])
        except json.JSONDecodeError:
            val = row["value_json"]
        if mask_secrets and row["key"] in ("llm_api_key", "wechat_app_secret") and isinstance(val, str) and val:
            result[row["key"]] = val[:4] + "****" + val[-2:] if len(val) > 6 else "****"
            result[f"{row['key']}_configured"] = True
        else:
            result[row["key"]] = val
            if row["key"] in ("llm_api_key", "wechat_app_secret"):
                result[f"{row['key']}_configured"] = bool(val)
    return result


def row_to_dict(row: Optional[sqlite3.Row]) -> Optional[Dict[str, Any]]:
    if row is None:
        return None
    d = dict(row)
    for k in list(d.keys()):
        if k.endswith("_json") and isinstance(d[k], str):
            base = k[:-5]
            try:
                d[base] = json.loads(d[k])
            except json.JSONDecodeError:
                d[base] = {}
    return d


def rows_to_dicts(rows: List[sqlite3.Row]) -> List[Dict[str, Any]]:
    return [row_to_dict(r) for r in rows if r is not None]
