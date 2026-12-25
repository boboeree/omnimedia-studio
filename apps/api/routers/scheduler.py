"""Content Calendar & Cron Automation Rules router (/api/calendar/*)."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel
from packages.scheduler_hub import facade as sched

router = APIRouter(prefix="/api/calendar", tags=["calendar"])


class CalendarItemCreateRequest(FlexibleModel):
    title: str
    stage: str = "backlog"
    priority: str = "normal"
    scheduled_for: str = ""
    target_platforms: list[str] | str | None = None
    article_id: int = 0
    video_project_id: int = 0
    autopilot_run_id: int = 0
    notes: str = ""
    ab_titles: list[Any] | None = None


class CalendarItemUpdateRequest(FlexibleModel):
    title: str | None = None
    stage: str | None = None
    priority: str | None = None
    scheduled_for: str | None = None
    target_platforms: list[str] | str | None = None
    article_id: int | None = None
    video_project_id: int | None = None
    autopilot_run_id: int | None = None
    notes: str | None = None
    ab_titles: list[Any] | None = None


class AutomationRuleCreateRequest(FlexibleModel):
    name: str
    cron_expr: str = "0 8 * * *"
    pipeline_preset: str = "daily_aihot_brief"
    config: dict[str, Any] | None = None
    enabled: bool = True


class RuleToggleRequest(FlexibleModel):
    enabled: bool | None = None


@router.get("/items")
async def get_calendar_items(
    stage: str = "",
    platform: str = "",
    month: str = "",
    week: str = "",
    search: str = "",
    q: str = "",
    limit: int = 200,
    offset: int = 0,
) -> dict[str, Any]:
    res = sched.list_calendar_items(
        stage=stage,
        platform=platform,
        month=month,
        week=week,
        search=search or q,
        limit=limit,
        offset=offset,
    )
    if isinstance(res, dict):
        items = res.get("items", [])
        return {"ok": True, **res, "items": items, "calendar": items, "count": len(items)}
    items_list = list(res)
    return {"ok": True, "items": items_list, "calendar": items_list, "count": len(items_list)}


@router.post("/items")
async def create_item(body: CalendarItemCreateRequest) -> dict[str, Any]:
    if not body.title.strip():
        raise HTTPException(status_code=400, detail="排期卡片标题不能为空")
    try:
        item = sched.create_calendar_item(
            title=body.title.strip(),
            stage=body.stage,
            target_platforms=body.target_platforms,
            scheduled_for=body.scheduled_for,
            article_id=int(body.article_id or 0),
            video_project_id=int(body.video_project_id or 0),
            autopilot_run_id=int(body.autopilot_run_id or 0),
            priority=body.priority,
            notes=body.notes,
            ab_titles=body.ab_titles,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "item": item, **item}


@router.patch("/items/{item_id}")
async def patch_item(item_id: int, body: CalendarItemUpdateRequest) -> dict[str, Any]:
    updates = body.model_dump(exclude_none=True)
    try:
        updated = sched.update_calendar_item(item_id, updates=updates)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail=f"未找到内容日历卡片 #{item_id}")
    return {"ok": True, "item": updated, **updated}


@router.delete("/items/{item_id}")
async def remove_item(item_id: int) -> dict[str, Any]:
    res = sched.delete_calendar_item(item_id)
    if isinstance(res, dict) and res.get("deleted") is False:
        raise HTTPException(status_code=404, detail=f"未找到内容日历卡片 #{item_id}")
    return {"ok": True, **(res if isinstance(res, dict) else {"deleted": item_id})}


@router.get("/rules")
async def get_rules(enabled_only: bool = False) -> dict[str, Any]:
    rules = sched.list_automation_rules(enabled_only=enabled_only)
    return {"ok": True, "rules": rules, "items": rules, "count": len(rules)}


@router.post("/rules")
async def add_rule(body: AutomationRuleCreateRequest) -> dict[str, Any]:
    try:
        rule = sched.create_automation_rule(
            name=body.name.strip(),
            cron_expr=body.cron_expr.strip(),
            pipeline_preset=body.pipeline_preset,
            config=body.config,
            enabled=body.enabled,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "rule": rule, **rule}


@router.patch("/rules/{rule_id}/toggle")
async def toggle_rule(rule_id: int, body: RuleToggleRequest | None = None) -> dict[str, Any]:
    enabled = body.enabled if body is not None else None
    updated = sched.toggle_automation_rule(rule_id, enabled=enabled)
    if not updated:
        raise HTTPException(status_code=404, detail=f"未找到定时规则 #{rule_id}")
    return {"ok": True, "rule": updated, **updated}


@router.post("/rules/{rule_id}/trigger")
async def trigger_rule(rule_id: int) -> dict[str, Any]:
    try:
        out = await asyncio.to_thread(sched.trigger_automation_rule, rule_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if not out:
        raise HTTPException(status_code=404, detail=f"未找到定时规则 #{rule_id}")
    return {"ok": True, **out}


@router.delete("/rules/{rule_id}")
async def remove_rule(rule_id: int) -> dict[str, Any]:
    res = sched.delete_automation_rule(rule_id)
    if isinstance(res, dict) and res.get("deleted") is False:
        raise HTTPException(status_code=404, detail=f"未找到定时规则 #{rule_id}")
    return {"ok": True, **(res if isinstance(res, dict) else {"deleted": rule_id})}
