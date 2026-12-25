"""Clean public facade for OmniMedia Studio v3 One-Click Autopilot Engine."""

from __future__ import annotations

import logging
import threading
from typing import Any

from packages.autopilot_engine.dag_runner import run_autopilot
from packages.autopilot_engine.presets import list_autopilot_presets, resolve_autopilot_params
from packages.autopilot_engine.run_store import (
    create_autopilot_run_row,
    ensure_autopilot_table,
    get_autopilot_run,
    list_autopilot_runs,
)
from packages.autopilot_engine.storm_researcher import STORM_PERSONAS, run_storm_research
from packages.core.task_queue import create_task

logger = logging.getLogger(__name__)


def _coalesce_query(query_or_url: str, extra: dict[str, Any]) -> str:
    if query_or_url and str(query_or_url).strip():
        return str(query_or_url).strip()
    for alias in ("query", "topic", "url", "input", "prompt"):
        val = extra.get(alias)
        if val and str(val).strip():
            return str(val).strip()
    return ""


def start_autopilot_sync(
    mode: str = "topic",
    query_or_url: str = "",
    trend_id: int = 0,
    aihot_item_id: int = 0,
    angle: str = "contrarian",
    video_mode: str = "single",
    target_platform: str = "douyin",
    export_jianying: bool = True,
    create_calendar: bool = True,
    preset_id: str = "",
    use_llm: bool = True,
    **extra: Any,
) -> dict[str, Any]:
    """Run the complete 5-stage Autopilot pipeline synchronously and return the hydrated run dict."""
    resolved_input = _coalesce_query(query_or_url, extra)
    return run_autopilot(
        mode=mode,
        query_or_url=resolved_input,
        trend_id=int(trend_id or 0),
        aihot_item_id=int(aihot_item_id or 0),
        angle=angle,
        video_mode=video_mode,
        target_platform=target_platform,
        export_jianying=bool(export_jianying),
        create_calendar=bool(create_calendar),
        task_id=int(extra.get("task_id") or 0),
        run_id=int(extra.get("run_id") or 0),
        preset_id=preset_id,
        use_llm=bool(use_llm),
    )


def start_autopilot_async(
    mode: str = "topic",
    query_or_url: str = "",
    trend_id: int = 0,
    aihot_item_id: int = 0,
    angle: str = "contrarian",
    video_mode: str = "single",
    target_platform: str = "douyin",
    export_jianying: bool = True,
    create_calendar: bool = True,
    preset_id: str = "",
    use_llm: bool = True,
    **extra: Any,
) -> dict[str, Any]:
    """Pre-create linked async_tasks + autopilot_runs rows and launch the 5-stage DAG in a background thread."""
    ensure_autopilot_table()
    resolved_input = _coalesce_query(query_or_url, extra)
    cfg = resolve_autopilot_params(
        mode=mode,
        query_or_url=resolved_input,
        trend_id=int(trend_id or 0),
        aihot_item_id=int(aihot_item_id or 0),
        angle=angle,
        video_mode=video_mode,
        target_platform=target_platform,
        export_jianying=bool(export_jianying),
        create_calendar=bool(create_calendar),
        preset_id=preset_id,
    )
    eff_mode = cfg["mode"]
    summary = cfg["query_or_url"][:60] or (
        f"热榜 #{cfg['trend_id']}" if cfg["trend_id"] else (
            f"AI情报 #{cfg['aihot_item_id']}" if cfg["aihot_item_id"] else f"自动选题 ({eff_mode})"
        )
    )

    task_id = create_task("autopilot_run", f"一键全自动生产：{summary[:28]}")
    run_id = create_autopilot_run_row(
        task_id=task_id,
        mode=eff_mode,
        input_summary=summary,
        config=cfg,
        current_stage="queued",
        progress=2,
        status="running",
    )

    def _worker() -> None:
        try:
            run_autopilot(
                mode=eff_mode,
                query_or_url=cfg["query_or_url"],
                trend_id=cfg["trend_id"],
                aihot_item_id=cfg["aihot_item_id"],
                angle=cfg["angle"],
                video_mode=cfg["video_mode"],
                target_platform=cfg["target_platform"],
                export_jianying=cfg["export_jianying"],
                create_calendar=cfg["create_calendar"],
                task_id=task_id,
                run_id=run_id,
                preset_id=cfg["preset_id"],
                use_llm=bool(use_llm),
            )
        except Exception as exc:
            logger.warning("Background autopilot run #%s failed: %s", run_id, exc)

    thread = threading.Thread(
        target=_worker,
        name=f"autopilot-run-{run_id}",
        daemon=True,
    )
    thread.start()

    return {
        "id": run_id,
        "run_id": run_id,
        "task_id": task_id,
        "mode": eff_mode,
        "preset_id": cfg["preset_id"],
        "input_summary": summary,
        "current_stage": "queued",
        "progress": 2,
        "status": "running",
        "config": cfg,
    }


__all__ = [
    "STORM_PERSONAS",
    "get_autopilot_run",
    "list_autopilot_presets",
    "list_autopilot_runs",
    "run_autopilot",
    "run_storm_research",
    "start_autopilot_async",
    "start_autopilot_sync",
]
