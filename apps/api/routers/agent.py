"""Dual-Mode Agent, Tool & Skill Registry, and OmniSuperAgent Supervisor router (/api/agent/*)."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel
from packages.agent_runtime import facade as ag

router = APIRouter(prefix="/api/agent", tags=["agent"])


class ToolInvokeRequest(FlexibleModel):
    arguments: dict[str, Any] | None = None
    mode: str = "traditional"
    session_id: str | None = None


class SkillSaveRequest(FlexibleModel):
    name: str
    display_name: str = ""
    category: str = "editorial_visuals"
    description: str = ""
    bound_tools: list[str] | None = None
    pipeline_steps: list[dict[str, Any]] | None = None
    instructions_md: str = ""
    skill_md: str = ""
    tags: list[str] | None = None


class SkillExecuteRequest(FlexibleModel):
    inputs: dict[str, Any] | str | None = None
    mode: str = "traditional"
    session_id: str | None = None


class SessionCreateRequest(FlexibleModel):
    title: str = ""
    mode: str = "agent"
    skill_name: str = ""
    metadata: dict[str, Any] | None = None


class AgentChatRequest(FlexibleModel):
    prompt: str
    session_id: str | None = None
    skill_name: str | None = None
    allowed_tools: list[str] | None = None
    max_steps: int = 6
    task_id: int | str | None = None


class SuperMissionRequest(FlexibleModel):
    prompt: str
    deliverables_profile: str = "full_omnimedia"
    target_platforms: list[str] | None = None
    prefer_external_connectors: bool = True
    session_id: str | None = None
    task_id: int | str | None = None


@router.get("/summary")
async def get_summary() -> dict[str, Any]:
    return ag.get_agent_architecture_summary()


@router.get("/super-roster")
async def get_super_roster() -> dict[str, Any]:
    roster = ag.get_super_agent_roster()
    return {"ok": True, **roster}


@router.post("/super-mission")
async def execute_super_mission(body: SuperMissionRequest) -> dict[str, Any]:
    prompt = body.prompt.strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="请填写超级总控 Agent 的战役指令")
    res = await asyncio.to_thread(
        ag.run_super_agent_mission,
        prompt=prompt,
        deliverables_profile=body.deliverables_profile,
        target_platforms=body.target_platforms,
        prefer_external_connectors=body.prefer_external_connectors,
        session_id=body.session_id,
        task_id=body.task_id,
    )
    return {"ok": True, **res}


@router.get("/tools")
async def list_tools(
    category: str | None = None,
    q: str | None = None,
    query: str | None = None,
    include_schema: bool = True,
) -> dict[str, Any]:
    tools = ag.list_registered_tools(
        category=category or None,
        query=(q or query) or None,
        include_schema=include_schema,
    )
    return {"ok": True, "tools": tools, "items": tools, "count": len(tools)}


@router.post("/tools/{tool_name}/invoke")
async def invoke_tool(tool_name: str, body: ToolInvokeRequest | None = None) -> dict[str, Any]:
    spec = ag.get_tool_spec(tool_name)
    if spec is None:
        raise HTTPException(status_code=404, detail=f"未找到注册 Tool: {tool_name}")
    req = body or ToolInvokeRequest()
    res = await asyncio.to_thread(
        ag.invoke_tool_direct,
        tool_name,
        arguments=req.arguments,
        mode=req.mode or "traditional",
        session_id=req.session_id,
    )
    return {"ok": res.get("ok", True), **res}


@router.get("/mcp-manifest")
async def get_mcp_manifest() -> dict[str, Any]:
    manifest = ag.export_mcp_manifest()
    return {"ok": True, **manifest}


@router.get("/skills")
async def list_skills(
    category: str | None = None,
    source_type: str | None = None,
    include_instructions: bool = False,
) -> dict[str, Any]:
    skills = ag.list_registered_skills(
        category=category or None,
        source_type=source_type or None,
        include_instructions=include_instructions,
    )
    return {"ok": True, "skills": skills, "items": skills, "count": len(skills)}


@router.get("/skills/{name}")
async def get_skill(name: str) -> dict[str, Any]:
    detail = ag.get_skill_detail(name)
    if not detail:
        raise HTTPException(status_code=404, detail=f"未找到技能: {name}")
    return {"ok": True, "skill": detail, **detail}


@router.post("/skills")
async def save_skill(body: SkillSaveRequest) -> dict[str, Any]:
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="技能标识 name 不能为空")
    try:
        saved = ag.save_custom_skill(
            name=body.name.strip(),
            display_name=body.display_name.strip() or body.name.strip(),
            category=body.category,
            description=body.description,
            bound_tools=body.bound_tools,
            pipeline_steps=body.pipeline_steps,
            instructions_md=body.instructions_md,
            skill_md=body.skill_md,
            tags=body.tags,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "skill": saved, **saved}


@router.delete("/skills/{name}")
async def remove_skill(name: str) -> dict[str, Any]:
    try:
        res = ag.delete_custom_skill(name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if isinstance(res, dict) and res.get("ok") is False and not res.get("deleted"):
        raise HTTPException(status_code=404, detail=str(res.get("error") or f"无法删除技能: {name}"))
    return {"ok": True, **(res if isinstance(res, dict) else {"deleted": name})}


@router.post("/skills/{name}/execute")
async def run_skill(name: str, body: SkillExecuteRequest | None = None) -> dict[str, Any]:
    detail = ag.get_skill_detail(name)
    if not detail:
        raise HTTPException(status_code=404, detail=f"未找到技能: {name}")
    req = body or SkillExecuteRequest()
    res = await asyncio.to_thread(
        ag.execute_skill,
        name,
        inputs=req.inputs,
        mode=req.mode or "traditional",
        session_id=req.session_id,
    )
    return {"ok": res.get("ok", True), **res}


@router.get("/sessions")
async def list_sessions(limit: int = 30, offset: int = 0) -> dict[str, Any]:
    sessions = ag.list_agent_sessions(limit=limit, offset=offset)
    return {"ok": True, "sessions": sessions, "items": sessions, "count": len(sessions)}


@router.post("/sessions")
async def create_session(body: SessionCreateRequest | None = None) -> dict[str, Any]:
    req = body or SessionCreateRequest()
    sess = ag.create_agent_session(
        title=req.title,
        mode=req.mode,
        skill_name=req.skill_name,
        metadata=req.metadata,
    )
    return {"ok": True, "session": sess, **sess}


@router.get("/sessions/{session_id}")
async def get_session(session_id: str) -> dict[str, Any]:
    sess = ag.get_agent_session(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail=f"未找到 Agent 会话: {session_id}")
    return {"ok": True, "session": sess, **sess}


@router.post("/chat")
async def chat_with_agent(body: AgentChatRequest) -> dict[str, Any]:
    prompt = body.prompt.strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="请输入创作指令")
    res = await asyncio.to_thread(
        ag.run_agent_chat,
        prompt=prompt,
        session_id=body.session_id,
        skill_name=body.skill_name,
        allowed_tools=body.allowed_tools,
        max_steps=body.max_steps,
        task_id=body.task_id,
    )
    return {"ok": res.get("ok", True), **res}


@router.get("/logs")
async def list_logs(
    limit: int = 40,
    tool_name: str = "",
    mode: str = "",
    session_id: str = "",
    status: str = "",
) -> dict[str, Any]:
    logs = ag.list_tool_run_logs(
        limit=limit,
        tool_name=tool_name,
        mode=mode,
        session_id=session_id,
        status=status,
    )
    return {"ok": True, "logs": logs, "runs": logs, "items": logs, "count": len(logs)}
