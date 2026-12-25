"""FastAPI Router for OmniMedia Studio's Formal Domain · Entity · Live Instance & Lineage Ontology (`/api/ontology/*`)."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from apps.api.schemas import FlexibleModel
from packages.domain_ontology import facade as ontology_facade

router = APIRouter(prefix="/api/ontology", tags=["Domain Ontology"])


class EntityInstanceActRequest(FlexibleModel):
    """Payload for executing a bound atomic tool directly on a live EntityInstance."""

    tool_name: str
    arguments: dict[str, Any] | None = None


class ResolveMentionsRequest(FlexibleModel):
    """Payload for resolving `@EntityKey:ID` & `@EntityKey:latest` mentions in user/agent prompts."""

    text: str = ""
    prompt: str = ""
    refs: list[str] | None = None
    entity_refs: list[str] | None = None
    active_view: str = ""


@router.get("/overview")
async def get_ontology_overview() -> dict[str, Any]:
    """Return all 6 business domains, 16 formal entities with live SQLite counts, and React Flow ER graph."""
    return await asyncio.to_thread(ontology_facade.get_ontology_overview)


@router.get("/domains")
async def get_business_domains() -> dict[str, Any]:
    """Return the 6 macro Business Domains hydrated with entity summaries and live SQLite row counts."""
    domains = await asyncio.to_thread(ontology_facade.list_business_domains)
    return {
        "ok": True,
        "count": len(domains),
        "domains": domains,
        "items": domains,
    }


@router.get("/entities")
async def get_entity_models(domain_key: str = Query(default="", description="Optional business domain key filter")) -> dict[str, Any]:
    """Return all 16 formal EntityModels (or filtered by `domain_key`) with schema, state machine, relations & bound tools."""
    entities = await asyncio.to_thread(
        ontology_facade.list_entity_models,
        domain_key=domain_key,
        include_latest_preview=True,
    )
    return {
        "ok": True,
        "domain_key": domain_key,
        "count": len(entities),
        "entities": entities,
        "items": entities,
    }


@router.get("/entities/{entity_key}")
async def get_single_entity_model(entity_key: str) -> dict[str, Any]:
    """Return full schema metadata, state machine, relations, bound tools, and live count for one EntityModel."""
    entity = await asyncio.to_thread(ontology_facade.get_entity_model, entity_key)
    if entity is None:
        raise HTTPException(status_code=404, detail=f"未找到业务实体模型: {entity_key}")
    return {
        "ok": True,
        "entity": entity,
        **entity,
    }


@router.get("/entities/{entity_key}/instances")
async def get_entity_instances(
    entity_key: str,
    q: str = Query(default="", description="Full-text search filter across entity columns"),
    limit: int = Query(default=30, ge=1, le=200),
) -> dict[str, Any]:
    """Query live SQLite instances for an EntityModel, returning normalized `@EntityKey:ID` snapshots."""
    try:
        res = await asyncio.to_thread(
            ontology_facade.query_entity_instances,
            entity_key,
            q=q,
            limit=limit,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return {
        **res,
        "items": res["instances"],
    }


@router.get("/instances/{entity_key}/{instance_id}")
async def get_single_instance_detail(entity_key: str, instance_id: str) -> dict[str, Any]:
    """Return a single live EntityInstance enriched with upstream & downstream Lineage Graph (`nodes` & `edges`)."""
    try:
        detail = await asyncio.to_thread(
            ontology_facade.get_entity_instance_detail,
            entity_key,
            instance_id,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    if detail is None:
        raise HTTPException(
            status_code=404,
            detail=f"未找到实体实例 @{entity_key}:{instance_id}",
        )
    return {
        "ok": True,
        **detail,
    }


@router.post("/instances/{entity_key}/{instance_id}/act")
async def act_on_single_instance(
    entity_key: str,
    instance_id: str,
    body: EntityInstanceActRequest,
) -> dict[str, Any]:
    """Execute a bound atomic tool directly on a live EntityInstance with automatic PK & context injection."""
    try:
        res = await asyncio.to_thread(
            ontology_facade.act_on_entity_instance,
            entity_key,
            instance_id,
            body.tool_name,
            body.arguments,
        )
    except (KeyError, LookupError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "ok": bool(res.get("ok", False)),
        **res,
    }


@router.post("/resolve-mentions")
async def post_resolve_mentions(body: ResolveMentionsRequest) -> dict[str, Any]:
    """Parse `@EntityKey:ID` & `@EntityKey:latest` tokens in text + explicit refs into live SQLite context Markdown."""
    eff_text = body.text if body.text else body.prompt
    merged_refs: list[str] = []
    for src_list in (body.refs, body.entity_refs):
        if isinstance(src_list, list):
            for item in src_list:
                if item and str(item) not in merged_refs:
                    merged_refs.append(str(item))

    resolved = await asyncio.to_thread(
        ontology_facade.resolve_entity_mentions,
        prompt_text=eff_text,
        explicit_refs=merged_refs or None,
        active_view=body.active_view,
    )
    return {
        "ok": True,
        **resolved,
    }
