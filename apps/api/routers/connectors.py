"""16 Flagship Giant OSS Components & Auto-Hybrid Endpoint Hub router (/api/connectors/*)."""

from __future__ import annotations

import asyncio
import importlib
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel

router = APIRouter(prefix="/api/connectors", tags=["connectors"])


def _conn_facade() -> Any:
    try:
        return importlib.import_module("packages.ecosystem_connectors.facade")
    except ModuleNotFoundError as exc:
        raise HTTPException(status_code=503, detail=f"巨无霸组件连接器模块正在初始化: {exc}") from exc


class ConnectorConfigRequest(FlexibleModel):
    endpoint_url: str | None = None
    api_key: str | None = None
    routing_mode: str | None = None
    enabled: bool | None = None


class ConnectorInvokeRequest(FlexibleModel):
    action: str = "default"
    payload: dict[str, Any] | None = None


@router.get("")
async def get_connectors(category: str | None = None) -> dict[str, Any]:
    ec = _conn_facade()
    items = ec.list_connectors(category=category or None)
    summary = ec.get_ecosystem_summary()
    return {
        "ok": True,
        **summary,
        "connectors": items,
        "items": items,
        "count": len(items),
        "summary": summary,
    }


@router.get("/blueprints")
async def get_blueprints() -> dict[str, Any]:
    ec = _conn_facade()
    bp = ec.export_integration_blueprints()
    return {"ok": True, **bp}


@router.post("/probe-all")
async def probe_all(timeout_sec: float = 2.5) -> dict[str, Any]:
    ec = _conn_facade()
    res = await asyncio.to_thread(ec.probe_all_connectors, timeout_sec=timeout_sec)
    return {"ok": True, **res}


@router.get("/{connector_id}")
async def get_single_connector(connector_id: str) -> dict[str, Any]:
    ec = _conn_facade()
    conn = ec.get_connector(connector_id)
    if not conn:
        raise HTTPException(status_code=404, detail=f"未找到组件接入点: {connector_id}")
    return {"ok": True, "connector": conn, **conn}


@router.post("/{connector_id}/configure")
async def configure_single_connector(connector_id: str, body: ConnectorConfigRequest) -> dict[str, Any]:
    ec = _conn_facade()
    try:
        res = ec.configure_connector(
            connector_id,
            endpoint_url=body.endpoint_url,
            api_key=body.api_key,
            routing_mode=body.routing_mode,
            enabled=body.enabled,
        )
    except (KeyError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if not res:
        raise HTTPException(status_code=404, detail=f"未找到组件接入点: {connector_id}")
    return {"ok": True, "connector": res, **res}


@router.post("/{connector_id}/probe")
async def probe_single_connector(connector_id: str, timeout_sec: float = 3.0) -> dict[str, Any]:
    ec = _conn_facade()
    try:
        res = await asyncio.to_thread(ec.probe_connector_health, connector_id, timeout_sec=timeout_sec)
    except (KeyError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, **res}


@router.post("/{connector_id}/invoke")
async def invoke_single_connector(
    connector_id: str,
    body: ConnectorInvokeRequest | None = None,
) -> dict[str, Any]:
    ec = _conn_facade()
    req = body or ConnectorInvokeRequest()
    try:
        res = await asyncio.to_thread(
            ec.invoke_connector,
            connector_id,
            action=req.action or "default",
            payload=req.payload,
        )
    except (KeyError, LookupError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": res.get("ok", True), **res}
