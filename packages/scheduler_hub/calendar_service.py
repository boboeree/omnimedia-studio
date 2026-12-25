"""Content Calendar Kanban CRUD, stage transitions, and weekly/monthly schedule grouping."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from packages.core.config import EXTENDED_PLATFORM_SPECS
from packages.core.database import utc_now
from packages.core.events import publish_event
from packages.core.logging_config import get_logger

from .repositories import ContentCalendarRepository

logger = get_logger("scheduler_hub.calendar")

CALENDAR_STAGES: tuple[str, ...] = (
    "backlog",
    "drafting",
    "review",
    "scheduled",
    "published",
)

STAGE_META: dict[str, dict[str, str]] = {
    "backlog": {"stage": "backlog", "label": "选题待办", "en_label": "Backlog"},
    "drafting": {"stage": "drafting", "label": "创作中", "en_label": "Drafting"},
    "review": {"stage": "review", "label": "待审校", "en_label": "Review"},
    "scheduled": {"stage": "scheduled", "label": "定时待发", "en_label": "Scheduled"},
    "published": {"stage": "published", "label": "已发布", "en_label": "Published"},
}

VALID_PRIORITIES = frozenset({"low", "normal", "high", "urgent"})


def _normalize_stage(stage: str | None, fallback: str = "backlog") -> str:
    candidate = str(stage or "").strip().lower()
    if candidate in STAGE_META:
        return candidate
    if fallback in STAGE_META:
        return fallback
    raise ValueError(f"Unsupported calendar stage: {stage!r}. Expected one of {CALENDAR_STAGES}")


def _normalize_priority(priority: str | None) -> str:
    candidate = str(priority or "normal").strip().lower()
    return candidate if candidate in VALID_PRIORITIES else "normal"


def _normalize_platforms(platforms: Any) -> list[str]:
    if platforms is None:
        return []
    if isinstance(platforms, str):
        raw = [p.strip() for p in platforms.split(",") if p.strip()]
    elif isinstance(platforms, (list, tuple, set)):
        raw = [str(p).strip() for p in platforms if str(p).strip()]
    else:
        return []
    known_first = [p for p in raw if p in EXTENDED_PLATFORM_SPECS or p]
    deduped: list[str] = []
    for item in known_first:
        if item not in deduped:
            deduped.append(item)
    return deduped


def _extract_date_key(item: dict[str, Any]) -> str:
    """Resolve YYYY-MM-DD calendar bucket from scheduled_for or created_at."""
    for field in ("scheduled_for", "updated_at", "created_at"):
        raw = str(item.get(field) or "").strip()
        if len(raw) >= 10 and raw[4:5] == "-" and raw[7:8] == "-":
            return raw[:10]
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _parse_iso_date(date_str: str) -> date:
    try:
        return date.fromisoformat(date_str[:10])
    except ValueError:
        return datetime.now(timezone.utc).date()


def _enrich_item(item: dict[str, Any]) -> dict[str, Any]:
    enriched = dict(item)
    st = _normalize_stage(enriched.get("stage"), fallback="backlog")
    enriched["stage"] = st
    enriched["stage_label"] = STAGE_META[st]["label"]
    platforms = enriched.get("target_platforms")
    if not isinstance(platforms, list):
        platforms = []
    enriched["target_platforms"] = platforms
    ab_titles = enriched.get("ab_titles")
    if not isinstance(ab_titles, list):
        ab_titles = []
    enriched["ab_titles"] = ab_titles
    date_key = _extract_date_key(enriched)
    dt_obj = _parse_iso_date(date_key)
    iso_year, iso_week, _ = dt_obj.isocalendar()
    enriched["calendar_date"] = date_key
    enriched["calendar_month"] = date_key[:7]
    enriched["calendar_week"] = f"{iso_year:04d}-W{iso_week:02d}"
    return enriched


def _default_next_morning_iso() -> str:
    tomorrow = datetime.now(timezone.utc).replace(hour=8, minute=0, second=0, microsecond=0) + timedelta(days=1)
    return tomorrow.isoformat()


def create_calendar_item(
    title: str | dict[str, Any],
    stage: str = "backlog",
    target_platforms: list[str] | str | None = None,
    scheduled_for: str = "",
    article_id: int = 0,
    video_project_id: int = 0,
    autopilot_run_id: int = 0,
    priority: str = "normal",
    notes: str = "",
    ab_titles: list[Any] | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Create a new Content Calendar card (accepting either keyword fields or a payload dict)."""
    if isinstance(title, dict):
        payload = title
        resolved_title = str(payload.get("title") or "").strip()
        stage = str(payload.get("stage", stage))
        target_platforms = payload.get("target_platforms", payload.get("platforms", target_platforms))
        scheduled_for = str(payload.get("scheduled_for") or scheduled_for or "")
        article_id = int(payload.get("article_id") or article_id or 0)
        video_project_id = int(payload.get("video_project_id") or video_project_id or 0)
        autopilot_run_id = int(payload.get("autopilot_run_id") or autopilot_run_id or 0)
        priority = str(payload.get("priority") or priority or "normal")
        notes = str(payload.get("notes") or notes or "")
        ab_titles = payload.get("ab_titles", ab_titles)
    else:
        resolved_title = str(title or "").strip()

    if not resolved_title:
        raise ValueError("内容日历标题不能为空 (title is required)")

    norm_stage = _normalize_stage(stage, fallback="backlog")
    norm_priority = _normalize_priority(priority)
    norm_platforms = _normalize_platforms(target_platforms)
    clean_scheduled = str(scheduled_for or "").strip()
    if norm_stage == "scheduled" and not clean_scheduled:
        clean_scheduled = _default_next_morning_iso()

    now = utc_now()
    repo = ContentCalendarRepository(db_path=db_path)
    created = repo.create(
        {
            "title": resolved_title,
            "stage": norm_stage,
            "target_platforms": norm_platforms,
            "scheduled_for": clean_scheduled,
            "article_id": int(article_id or 0),
            "video_project_id": int(video_project_id or 0),
            "autopilot_run_id": int(autopilot_run_id or 0),
            "priority": norm_priority,
            "notes": str(notes or ""),
            "ab_titles": list(ab_titles) if isinstance(ab_titles, (list, tuple)) else [],
            "created_at": now,
            "updated_at": now,
        }
    )
    enriched = _enrich_item(created)
    publish_event(
        event_type="calendar.item_created",
        source_module="scheduler_hub.calendar_service",
        entity_id=enriched["id"],
        payload={"id": enriched["id"], "title": enriched["title"], "stage": enriched["stage"]},
        db_path=db_path,
    )
    logger.info("Created content calendar item #%s (%s) in stage=%s", enriched["id"], enriched["title"], norm_stage)
    return enriched


def get_calendar_item(item_id: int, db_path: Path | str | None = None) -> dict[str, Any] | None:
    """Fetch a single Content Calendar item by ID."""
    repo = ContentCalendarRepository(db_path=db_path)
    found = repo.get_by_id(int(item_id))
    return _enrich_item(found) if found is not None else None


def update_calendar_item(
    item_id: int,
    updates: dict[str, Any] | None = None,
    db_path: Path | str | None = None,
    **kwargs: Any,
) -> dict[str, Any] | None:
    """Update fields or transition Kanban stage on an existing Content Calendar item."""
    repo = ContentCalendarRepository(db_path=db_path)
    existing = repo.get_by_id(int(item_id))
    if existing is None:
        return None

    merged: dict[str, Any] = {}
    if isinstance(updates, dict):
        merged.update(updates)
    merged.update(kwargs)

    patch: dict[str, Any] = {}
    old_stage = str(existing.get("stage") or "backlog")
    new_stage = old_stage

    if "title" in merged and merged["title"] is not None:
        clean_title = str(merged["title"]).strip()
        if not clean_title:
            raise ValueError("内容日历标题不能为空")
        patch["title"] = clean_title

    if "stage" in merged and merged["stage"] is not None:
        requested = str(merged["stage"]).strip().lower()
        if requested not in STAGE_META:
            raise ValueError(f"无效的排期阶段: {requested!r} (支持: {', '.join(CALENDAR_STAGES)})")
        new_stage = requested
        patch["stage"] = new_stage

    if "target_platforms" in merged or "platforms" in merged:
        raw_plat = merged.get("target_platforms", merged.get("platforms"))
        patch["target_platforms"] = _normalize_platforms(raw_plat)
    elif "target_platforms_json" in merged and merged["target_platforms_json"] is not None:
        patch["target_platforms_json"] = merged["target_platforms_json"]

    if "scheduled_for" in merged and merged["scheduled_for"] is not None:
        patch["scheduled_for"] = str(merged["scheduled_for"]).strip()
    elif new_stage == "scheduled" and not str(existing.get("scheduled_for") or "").strip():
        patch["scheduled_for"] = _default_next_morning_iso()

    for int_field in ("article_id", "video_project_id", "autopilot_run_id"):
        if int_field in merged and merged[int_field] is not None:
            patch[int_field] = int(merged[int_field] or 0)

    if "priority" in merged and merged["priority"] is not None:
        patch["priority"] = _normalize_priority(str(merged["priority"]))

    if "notes" in merged and merged["notes"] is not None:
        patch["notes"] = str(merged["notes"])

    if "ab_titles" in merged and merged["ab_titles"] is not None:
        patch["ab_titles"] = list(merged["ab_titles"]) if isinstance(merged["ab_titles"], (list, tuple)) else []
    elif "ab_titles_json" in merged and merged["ab_titles_json"] is not None:
        patch["ab_titles_json"] = merged["ab_titles_json"]

    patch["updated_at"] = utc_now()
    updated = repo.update(int(item_id), patch)
    if updated is None:
        return None

    enriched = _enrich_item(updated)
    ev_type = "calendar.stage_changed" if new_stage != old_stage else "calendar.item_updated"
    publish_event(
        event_type=ev_type,
        source_module="scheduler_hub.calendar_service",
        entity_id=enriched["id"],
        payload={
            "id": enriched["id"],
            "title": enriched["title"],
            "old_stage": old_stage,
            "stage": enriched["stage"],
            "scheduled_for": enriched.get("scheduled_for", ""),
        },
        db_path=db_path,
    )
    return enriched


def move_calendar_stage(
    item_id: int,
    stage: str,
    scheduled_for: str | None = None,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Dedicated helper transitioning a Kanban card to a target stage."""
    payload: dict[str, Any] = {"stage": stage}
    if scheduled_for is not None:
        payload["scheduled_for"] = scheduled_for
    return update_calendar_item(item_id=item_id, updates=payload, db_path=db_path)


def delete_calendar_item(item_id: int, db_path: Path | str | None = None) -> dict[str, Any]:
    """Delete a Content Calendar item by ID."""
    repo = ContentCalendarRepository(db_path=db_path)
    deleted = repo.delete(int(item_id))
    if deleted:
        publish_event(
            event_type="calendar.item_deleted",
            source_module="scheduler_hub.calendar_service",
            entity_id=int(item_id),
            payload={"id": int(item_id)},
            db_path=db_path,
        )
    return {"ok": deleted, "deleted": deleted, "id": int(item_id)}


def _build_weekly_groups(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_week: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in items:
        by_week[item["calendar_week"]].append(item)

    groups: list[dict[str, Any]] = []
    for week_key in sorted(by_week.keys()):
        week_items = by_week[week_key]
        sample_dt = _parse_iso_date(week_items[0]["calendar_date"])
        monday = sample_dt - timedelta(days=sample_dt.weekday())
        sunday = monday + timedelta(days=6)
        days_map: dict[str, list[dict[str, Any]]] = {
            (monday + timedelta(days=offset)).isoformat(): [] for offset in range(7)
        }
        for entry in week_items:
            d_key = entry["calendar_date"]
            days_map.setdefault(d_key, []).append(entry)
        groups.append(
            {
                "week": week_key,
                "start_date": monday.isoformat(),
                "end_date": sunday.isoformat(),
                "count": len(week_items),
                "days": days_map,
                "items": week_items,
            }
        )
    return groups


def _build_monthly_groups(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_month: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in items:
        by_month[item["calendar_month"]].append(item)

    groups: list[dict[str, Any]] = []
    for month_key in sorted(by_month.keys()):
        month_items = by_month[month_key]
        by_date: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for entry in month_items:
            by_date[entry["calendar_date"]].append(entry)
        groups.append(
            {
                "month": month_key,
                "count": len(month_items),
                "by_date": dict(sorted(by_date.items())),
                "items": month_items,
            }
        )
    return groups


def list_calendar_items(
    stage: str = "",
    platform: str = "",
    month: str = "",
    week: str = "",
    search: str = "",
    limit: int = 200,
    offset: int = 0,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """List Content Calendar cards with 5-column Kanban board grouping plus weekly & monthly views."""
    repo = ContentCalendarRepository(db_path=db_path)
    filters: dict[str, Any] = {}
    if stage and stage.strip().lower() in STAGE_META:
        filters["stage"] = stage.strip().lower()

    page = repo.paginate(
        filters=filters,
        order_by="CASE WHEN scheduled_for != '' THEN 0 ELSE 1 END ASC"
        if False
        else "updated_at DESC, id DESC",
        limit=limit,
        offset=offset,
        search_column="title" if search else "",
        search_query=search,
    )

    enriched = [_enrich_item(row) for row in page["items"]]

    if platform:
        plat_clean = platform.strip().lower()
        enriched = [
            it
            for it in enriched
            if plat_clean in [str(p).lower() for p in (it.get("target_platforms") or [])]
        ]
    if month:
        m_clean = month.strip()[:7]
        enriched = [it for it in enriched if it["calendar_month"] == m_clean]
    if week:
        w_clean = week.strip()
        enriched = [it for it in enriched if it["calendar_week"] == w_clean]

    kanban: dict[str, list[dict[str, Any]]] = {st: [] for st in CALENDAR_STAGES}
    for it in enriched:
        kanban[it["stage"]].append(it)

    columns = [
        {
            "stage": st,
            "label": STAGE_META[st]["label"],
            "en_label": STAGE_META[st]["en_label"],
            "count": len(kanban[st]),
            "items": kanban[st],
        }
        for st in CALENDAR_STAGES
    ]
    stage_counts = {st: len(kanban[st]) for st in CALENDAR_STAGES}

    return {
        "items": enriched,
        "total": len(enriched) if (platform or month or week) else page["total"],
        "limit": page["limit"],
        "offset": page["offset"],
        "stages": list(CALENDAR_STAGES),
        "stage_meta": STAGE_META,
        "stage_counts": stage_counts,
        "kanban": kanban,
        "columns": columns,
        "weekly": _build_weekly_groups(enriched),
        "monthly": _build_monthly_groups(enriched),
    }
