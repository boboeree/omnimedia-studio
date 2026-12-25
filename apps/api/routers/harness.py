"""FastAPI Router for the Universal Agent Harness Layer (``/api/harness/*``).

Exposes:
- ``GET  /api/harness/architecture``
- ``GET  /api/harness/drivers``
- ``GET  /api/harness/config`` & ``POST /api/harness/config``
- ``POST /api/harness/run``
- ``POST /api/harness/mcp`` (Standard MCP ``2024-11-05`` Streamable HTTP JSON-RPC 2.0 server)
- ``GET  /api/harness/export/cordis-patch``
- ``GET  /api/harness/export/claude-sdk-config``
"""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Body, Header, HTTPException, Query

from apps.api.schemas import FlexibleModel
from packages.agent_harness import facade as harness

router = APIRouter(prefix="/api/harness", tags=["Universal Agent Harness"])


class HarnessConfigUpdateBody(FlexibleModel):
    driver_id: str | None = None
    harness_driver: str | None = None
    permission_mode: str | None = None
    reasoning_effort: str | None = None
    provider: str | None = None
    model: str | None = None


class HarnessRunBody(FlexibleModel):
    prompt: str
    session_id: str | None = None
    driver_id: str | None = None
    harness_driver: str | None = None
    provider: str = ""
    model: str = ""
    permission_mode: str | None = None
    reasoning_effort: str | None = None
    max_turns: int | None = None
    max_steps: int | None = None
    ui_context: dict[str, Any] | None = None
    entity_refs: list[str] | None = None
    allowed_tools: list[str] | None = None
    allow_fallback: bool = True
    skill_name: str | None = None
    task_id: int | str | None = None


@router.get("/architecture")
async def get_architecture() -> dict[str, Any]:
    return await asyncio.to_thread(harness.get_harness_architecture)


@router.get("/drivers")
async def get_drivers() -> dict[str, Any]:
    return await asyncio.to_thread(harness.list_harness_drivers)


@router.get("/config")
async def get_config() -> dict[str, Any]:
    cfg = await asyncio.to_thread(harness.get_persisted_harness_config)
    auto_drv = await asyncio.to_thread(harness.get_harness_router().select_auto_driver_id)
    return {
        "ok": True,
        "config": cfg,
        **cfg,
        "active_driver": auto_drv if cfg["driver_id"] == "auto" else cfg["driver_id"],
        "auto_selected_driver": auto_drv,
    }


@router.post("/config")
async def save_config(body: HarnessConfigUpdateBody) -> dict[str, Any]:
    eff_driver = body.driver_id if body.driver_id is not None else body.harness_driver
    return await asyncio.to_thread(
        harness.update_harness_config,
        driver_id=eff_driver,
        permission_mode=body.permission_mode,
        reasoning_effort=body.reasoning_effort,
        provider=body.provider,
        model=body.model,
    )


@router.post("/run")
async def run_harness(body: HarnessRunBody) -> dict[str, Any]:
    clean_prompt = (body.prompt or "").strip()
    if not clean_prompt:
        raise HTTPException(status_code=400, detail="请输入 Agent Harness 指令 (prompt 不能为空)")

    persisted = await asyncio.to_thread(harness.get_persisted_harness_config)
    eff_driver = body.driver_id or body.harness_driver or persisted["driver_id"] or "auto"
    eff_perm = body.permission_mode or persisted["permission_mode"] or "auto_approve"
    eff_effort = body.reasoning_effort or persisted["reasoning_effort"] or "medium"
    eff_turns = body.max_turns or body.max_steps or 6

    req_payload: dict[str, Any] = {
        "prompt": clean_prompt,
        "session_id": body.session_id,
        "driver_id": eff_driver,
        "provider": body.provider or persisted["provider"],
        "model": body.model or persisted["model"],
        "permission_mode": eff_perm,
        "reasoning_effort": eff_effort,
        "max_turns": eff_turns,
        "ui_context": body.ui_context or {},
        "entity_refs": body.entity_refs or [],
        "allowed_tools": body.allowed_tools,
        "allow_fallback": body.allow_fallback,
        "skill_name": body.skill_name,
        "task_id": body.task_id,
    }
    return await asyncio.to_thread(harness.run_universal_harness_turn, req_payload)


@router.post("/mcp")
async def mcp_jsonrpc_endpoint(
    payload: dict[str, Any] | list[dict[str, Any]] = Body(...),
    permission_mode: str | None = Query(default=None),
    x_harness_permission_mode: str | None = Header(default=None),
) -> dict[str, Any] | list[dict[str, Any]]:
    """Standard MCP (``2024-11-05``) JSON-RPC 2.0 Streamable HTTP endpoint."""
    eff_perm = permission_mode or x_harness_permission_mode
    if isinstance(payload, list):
        responses: list[dict[str, Any]] = []
        for item in payload:
            res = await asyncio.to_thread(
                harness.dispatch_mcp_jsonrpc,
                item,
                permission_mode=eff_perm,
            )
            responses.append(res)
        return responses

    return await asyncio.to_thread(
        harness.dispatch_mcp_jsonrpc,
        payload,
        permission_mode=eff_perm,
    )


@router.get("/export/cordis-patch")
async def export_cordis_patch(
    mcp_http_url: str = Query(default="http://127.0.0.1:8788/api/harness/mcp"),
    permission_mode: str | None = Query(default=None),
    reasoning_effort: str | None = Query(default=None),
    model: str = Query(default="deepseek-reasoner"),
) -> dict[str, Any]:
    return await asyncio.to_thread(
        harness.export_cordis_patch_config,
        mcp_http_url=mcp_http_url,
        permission_mode=permission_mode,
        reasoning_effort=reasoning_effort,
        model=model,
    )


@router.get("/export/claude-sdk-config")
async def export_claude_sdk_config(
    permission_mode: str | None = Query(default=None),
    reasoning_effort: str | None = Query(default=None),
    model: str = Query(default="claude-sonnet-4-5"),
    max_turns: int = Query(default=8, ge=1, le=20),
) -> dict[str, Any]:
    return await asyncio.to_thread(
        harness.export_claude_sdk_mcp_config,
        permission_mode=permission_mode,
        reasoning_effort=reasoning_effort,
        model=model,
        max_turns=max_turns,
    )
