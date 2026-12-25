"""Unified public facade for ``packages.agent_runtime`` consumed by FastAPI routers & desktop/web UI."""

from __future__ import annotations

from typing import Any

from .models import TOOL_CATEGORIES, SkillSpec, ToolSpec
from .planner_react import (
    build_smart_intent_plan,
    extract_topic_from_prompt,
    is_agent_llm_configured,
    resolve_agent_llm_config,
    run_agent_chat,
)
from .session_service import (
    create_agent_session,
    get_agent_session,
    list_agent_sessions,
)
from .skill_registry import (
    delete_custom_skill,
    execute_skill,
    get_skill_detail,
    list_registered_skills,
    save_custom_skill,
)
from .storage import (
    ensure_agent_tables,
    get_agent_storage_stats,
    list_tool_run_logs,
)
from .super_agent import (
    MISSION_PROFILES,
    SUPER_SUB_AGENTS,
    OmniSuperAgent,
    get_super_agent_roster,
    run_super_agent_mission,
)
from .tool_registry import (
    export_mcp_manifest,
    export_openai_tools,
    get_tool_spec,
    invoke_tool_direct,
    list_registered_tools,
)


def get_agent_architecture_summary() -> dict[str, Any]:
    """Return high-level summary of registered Tools, composable Skills, Super Agent roster, and run stats."""
    ensure_agent_tables()
    tools = list_registered_tools(include_schema=False)
    skills = list_registered_skills(include_instructions=False)
    stats = get_agent_storage_stats()
    llm_cfg = resolve_agent_llm_config()
    llm_ready = is_agent_llm_configured()

    categories_summary: list[dict[str, Any]] = []
    for cat_key, cat_meta in TOOL_CATEGORIES.items():
        cat_tools = [t for t in tools if t["category"] == cat_key]
        categories_summary.append(
            {
                "key": cat_key,
                "label": cat_meta["label"],
                "icon": cat_meta["icon"],
                "description": cat_meta["description"],
                "count": len(cat_tools),
                "tool_names": [t["name"] for t in cat_tools],
            }
        )

    skills_by_source = {
        "creator_builtin": sum(1 for s in skills if s.get("source_type") == "creator_builtin"),
        "khazix_industry": sum(1 for s in skills if s.get("source_type") == "khazix_industry"),
        "user_custom": sum(1 for s in skills if s.get("source_type") == "user_custom"),
    }

    engine_label = "live_llm_react" if llm_ready else "smart_intent_planner"
    return {
        "ok": True,
        "modes_supported": ["traditional", "agent", "super_agent"],
        "active_agent_engine": engine_label,
        "engine_mode": engine_label,
        "llm_configured": llm_ready,
        "llm_ready": llm_ready,
        "llm_provider": llm_cfg["provider"],
        "llm_model": llm_cfg["model"],
        "total_tools": len(tools),
        "tools_count": len(tools),
        "category_count": len(categories_summary),
        "categories": categories_summary,
        "packages_covered": sorted({str(t["package_name"]) for t in tools}),
        "total_skills": len(skills),
        "skills_count": len(skills),
        "skills_by_source": skills_by_source,
        "super_agent_sub_agents": len(SUPER_SUB_AGENTS),
        "ecosystem_connectors_total": 16,
        "session_count": stats["session_count"],
        "sessions_count": stats["session_count"],
        "total_sessions": stats["session_count"],
        "message_count": stats["message_count"],
        "tool_run_count": stats["tool_run_count"],
        "tool_runs_count": stats["tool_run_count"],
        "total_tool_runs": stats["tool_run_count"],
        "runs_by_mode": stats["runs_by_mode"],
        "mcp_protocol_version": "2024-11-05",
        "quick_prompts": [
            "帮我围绕AI一人自媒体工作流生成一组爆款A/B标题、一张对比柱状图并排入内容日历",
            "围绕国产开源大模型最新应用做深度调研，撰写一篇公众号深度长文并渲染内联排版",
            "围绕普通人如何用Agent提效制作一套小红书3:4图文套卡、SOP流程图与金句海报",
            "围绕AI播客与知识变现趋势生成一期阿泽×知夏双人播客并导出剪映专业版草稿",
        ],
    }


__all__ = [
    "TOOL_CATEGORIES",
    "SUPER_SUB_AGENTS",
    "MISSION_PROFILES",
    "ToolSpec",
    "SkillSpec",
    "OmniSuperAgent",
    "ensure_agent_tables",
    "list_registered_tools",
    "get_tool_spec",
    "invoke_tool_direct",
    "export_openai_tools",
    "export_mcp_manifest",
    "list_registered_skills",
    "get_skill_detail",
    "save_custom_skill",
    "delete_custom_skill",
    "execute_skill",
    "create_agent_session",
    "list_agent_sessions",
    "get_agent_session",
    "run_agent_chat",
    "get_super_agent_roster",
    "run_super_agent_mission",
    "list_tool_run_logs",
    "get_agent_architecture_summary",
    "is_agent_llm_configured",
    "build_smart_intent_plan",
    "extract_topic_from_prompt",
]
