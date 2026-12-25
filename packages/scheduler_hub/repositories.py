"""Typed SQLite repositories for Content Calendar and Cron Automation Rules."""

from __future__ import annotations

from pathlib import Path

from packages.core.database import get_conn
from packages.core.migrations import run_migrations
from packages.core.repository import BaseRepository

_BOOTSTRAPPED_PATHS: set[str] = set()


def ensure_scheduler_schema(db_path: Path | str | None = None) -> None:
    """Idempotently guarantee v3 scheduler tables exist on the target SQLite database."""
    key = str(db_path or "default")
    if key in _BOOTSTRAPPED_PATHS:
        return
    with get_conn(db_path) as conn:
        run_migrations(conn)
    _BOOTSTRAPPED_PATHS.add(key)


class ContentCalendarRepository(BaseRepository):
    """Repository managing content_calendar Kanban & editorial schedule entries."""

    table_name = "content_calendar"
    primary_key = "id"
    default_order_by = "updated_at DESC, id DESC"
    allowed_columns = frozenset(
        {
            "id",
            "title",
            "stage",
            "target_platforms_json",
            "scheduled_for",
            "article_id",
            "video_project_id",
            "autopilot_run_id",
            "priority",
            "notes",
            "ab_titles_json",
            "created_at",
            "updated_at",
        }
    )
    json_field_aliases = {
        "target_platforms": "target_platforms_json",
        "ab_titles": "ab_titles_json",
    }

    def __init__(self, db_path: Path | str | None = None) -> None:
        super().__init__(db_path=db_path)
        ensure_scheduler_schema(db_path)


class AutomationRuleRepository(BaseRepository):
    """Repository managing automation_rules cron schedule configurations."""

    table_name = "automation_rules"
    primary_key = "id"
    default_order_by = "id ASC"
    allowed_columns = frozenset(
        {
            "id",
            "name",
            "cron_expr",
            "pipeline_preset",
            "config_json",
            "enabled",
            "last_run_at",
            "last_status",
            "run_count",
            "created_at",
        }
    )
    json_field_aliases = {
        "config": "config_json",
    }

    def __init__(self, db_path: Path | str | None = None) -> None:
        super().__init__(db_path=db_path)
        ensure_scheduler_schema(db_path)
