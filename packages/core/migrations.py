"""Idempotent versioned SQLite schema migration runner for OmniMedia Studio v3."""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


@dataclass(frozen=True)
class MigrationStep:
    """Single immutable versioned SQL migration definition."""

    version: int
    name: str
    sql: str


MIGRATIONS: tuple[MigrationStep, ...] = (
    MigrationStep(
        version=1,
        name="v3_001_creator_subscriptions",
        sql="""
        CREATE TABLE IF NOT EXISTS creator_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            sub_type TEXT NOT NULL,
            target_id_or_url TEXT NOT NULL,
            category TEXT DEFAULT '科技',
            check_interval_min INTEGER DEFAULT 60,
            enabled INTEGER DEFAULT 1,
            last_synced_at TEXT DEFAULT '',
            last_item_count INTEGER DEFAULT 0,
            items_preview_json TEXT DEFAULT '[]',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_creator_subscriptions_enabled
            ON creator_subscriptions(enabled, sub_type);
        """,
    ),
    MigrationStep(
        version=2,
        name="v3_002_content_calendar",
        sql="""
        CREATE TABLE IF NOT EXISTS content_calendar (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            stage TEXT NOT NULL DEFAULT 'backlog',
            target_platforms_json TEXT DEFAULT '[]',
            scheduled_for TEXT DEFAULT '',
            article_id INTEGER DEFAULT 0,
            video_project_id INTEGER DEFAULT 0,
            autopilot_run_id INTEGER DEFAULT 0,
            priority TEXT DEFAULT 'normal',
            notes TEXT DEFAULT '',
            ab_titles_json TEXT DEFAULT '[]',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_content_calendar_stage
            ON content_calendar(stage, scheduled_for);
        CREATE INDEX IF NOT EXISTS idx_content_calendar_updated
            ON content_calendar(updated_at DESC);
        """,
    ),
    MigrationStep(
        version=3,
        name="v3_003_automation_rules",
        sql="""
        CREATE TABLE IF NOT EXISTS automation_rules (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            cron_expr TEXT NOT NULL DEFAULT '0 8 * * *',
            pipeline_preset TEXT NOT NULL DEFAULT 'daily_aihot_brief',
            config_json TEXT DEFAULT '{}',
            enabled INTEGER DEFAULT 1,
            last_run_at TEXT DEFAULT '',
            last_status TEXT DEFAULT '',
            run_count INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_automation_rules_enabled
            ON automation_rules(enabled, id ASC);
        """,
    ),
    MigrationStep(
        version=4,
        name="v3_004_autopilot_runs",
        sql="""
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
        CREATE INDEX IF NOT EXISTS idx_autopilot_runs_status
            ON autopilot_runs(status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_autopilot_runs_task
            ON autopilot_runs(task_id);
        """,
    ),
    MigrationStep(
        version=5,
        name="v3_005_domain_events",
        sql="""
        CREATE TABLE IF NOT EXISTS domain_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            source_module TEXT NOT NULL,
            entity_id TEXT DEFAULT '',
            payload_json TEXT DEFAULT '{}',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_domain_events_type
            ON domain_events(event_type, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_domain_events_entity
            ON domain_events(entity_id, id ASC);
        """,
    ),
)

V3_TABLES: tuple[str, ...] = (
    "schema_migrations",
    "creator_subscriptions",
    "content_calendar",
    "automation_rules",
    "autopilot_runs",
    "domain_events",
)


def _ensure_migrations_table(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );
        """
    )


def run_migrations(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Apply all pending versioned migrations idempotently and return newly applied steps."""
    _ensure_migrations_table(conn)

    rows = conn.execute("SELECT version FROM schema_migrations").fetchall()
    applied_versions = {int(row[0]) for row in rows}
    newly_applied: list[dict[str, Any]] = []

    for step in MIGRATIONS:
        # Always run idempotent CREATE TABLE/INDEX IF NOT EXISTS so tables exist even if
        # an external test reset tables manually, while recording each version once.
        conn.executescript(step.sql)
        if step.version not in applied_versions:
            applied_at = _utc_now()
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
                (step.version, step.name, applied_at),
            )
            newly_applied.append(
                {
                    "version": step.version,
                    "name": step.name,
                    "applied_at": applied_at,
                }
            )
            applied_versions.add(step.version)

    conn.commit()
    return newly_applied


def list_applied_migrations(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Return all recorded schema_migrations rows ordered by version ascending."""
    _ensure_migrations_table(conn)
    rows = conn.execute(
        "SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC"
    ).fetchall()
    return [
        {
            "version": int(row[0]),
            "name": str(row[1]),
            "applied_at": str(row[2]),
        }
        for row in rows
    ]


def get_migration_status(conn: sqlite3.Connection) -> dict[str, Any]:
    """Return summary of target schema version, applied migrations, and v3 table presence."""
    applied = list_applied_migrations(conn)
    existing_tables = {
        str(r[0])
        for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
    }
    latest_version = applied[-1]["version"] if applied else 0
    target_version = MIGRATIONS[-1].version if MIGRATIONS else 0
    return {
        "current_version": latest_version,
        "target_version": target_version,
        "up_to_date": latest_version >= target_version and all(t in existing_tables for t in V3_TABLES),
        "applied_count": len(applied),
        "total_migrations": len(MIGRATIONS),
        "applied": applied,
        "v3_tables_present": {table: (table in existing_tables) for table in V3_TABLES},
    }
