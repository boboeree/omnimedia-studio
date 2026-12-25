"""Unified public facade for OmniMedia Studio v3 Scheduler Hub (Calendar, Title A/B Scorer, Cron Rules)."""

from __future__ import annotations

from .ab_title_scorer import TITLE_ARCHETYPES, generate_ab_titles, score_ab_titles
from .calendar_service import (
    CALENDAR_STAGES,
    STAGE_META,
    create_calendar_item,
    delete_calendar_item,
    get_calendar_item,
    list_calendar_items,
    move_calendar_stage,
    update_calendar_item,
)
from .cron_scheduler import (
    create_automation_rule,
    cron_matches,
    delete_automation_rule,
    get_scheduler_status,
    list_automation_rules,
    next_cron_run,
    parse_cron_expr,
    register_pipeline_handler,
    start_scheduler,
    stop_scheduler,
    toggle_automation_rule,
    trigger_automation_rule,
    trigger_rule_now,
)

__all__ = [
    "CALENDAR_STAGES",
    "STAGE_META",
    "TITLE_ARCHETYPES",
    "list_calendar_items",
    "get_calendar_item",
    "create_calendar_item",
    "update_calendar_item",
    "move_calendar_stage",
    "delete_calendar_item",
    "score_ab_titles",
    "generate_ab_titles",
    "list_automation_rules",
    "create_automation_rule",
    "toggle_automation_rule",
    "delete_automation_rule",
    "trigger_automation_rule",
    "trigger_rule_now",
    "start_scheduler",
    "stop_scheduler",
    "get_scheduler_status",
    "register_pipeline_handler",
    "parse_cron_expr",
    "cron_matches",
    "next_cron_run",
]
