"""Public Facade for ``packages.ecosystem_connectors`` (16 Flagship Giant OSS Components & Auto-Hybrid Hub)."""

from __future__ import annotations

import concurrent.futures
import time
from typing import Any, Callable

from packages.core.database import utc_now

from . import (
    crawler_harvest_giants,
    editorial_publish_giants,
    media_av_giants,
    workflow_giants,
)
from .blueprints import export_integration_blueprints as _export_integration_blueprints
from .models import (
    CONNECTOR_CATALOG,
    CONNECTOR_CATEGORIES,
    SPECIALIST_AGENT_CONNECTOR_MAP,
    VALID_PROTOCOLS,
    VALID_ROUTING_MODES,
    ConnectorSpec,
    get_connector_spec,
    list_connector_specs,
    resolve_connector_id,
)
from .storage import (
    db_cursor,
    ensure_connector_tables,
    get_all_connector_states,
    get_connector_runtime_state,
    record_invocation_metrics,
    record_probe_result,
    upsert_connector_config,
)

_ALL_PROBE_HANDLERS: dict[str, Callable[[str, str, float], tuple[bool, str]]] = {
    **workflow_giants.PROBE_HANDLERS,
    **media_av_giants.PROBE_HANDLERS,
    **crawler_harvest_giants.PROBE_HANDLERS,
    **editorial_publish_giants.PROBE_HANDLERS,
}

_ALL_REMOTE_HANDLERS: dict[str, Callable[[str, str, str, dict[str, Any], float], dict[str, Any]]] = {
    **workflow_giants.REMOTE_HANDLERS,
    **media_av_giants.REMOTE_HANDLERS,
    **crawler_harvest_giants.REMOTE_HANDLERS,
    **editorial_publish_giants.REMOTE_HANDLERS,
}

_ALL_NATIVE_HANDLERS: dict[str, Callable[[str, dict[str, Any]], dict[str, Any]]] = {
    **workflow_giants.NATIVE_HANDLERS,
    **media_av_giants.NATIVE_HANDLERS,
    **crawler_harvest_giants.NATIVE_HANDLERS,
    **editorial_publish_giants.NATIVE_HANDLERS,
}


def list_connectors(category: str | None = None) -> list[dict[str, Any]]:
    """Return all 16 Flagship Giant OSS Connectors hydrated with persisted SQLite routing & telemetry state."""
    states = get_all_connector_states()
    specs = list_connector_specs(category=category)
    return [spec.to_dict(states.get(spec.connector_id)) for spec in specs]


def get_connector(connector_id: str) -> dict[str, Any] | None:
    """Return a single hydrated connector dictionary by canonical ID or alias, or None if not found."""
    spec, state = get_connector_runtime_state(connector_id)
    if spec is None:
        return None
    return spec.to_dict(state)


def configure_connector(
    connector_id: str,
    endpoint_url: str | None = None,
    api_key: str | None = None,
    routing_mode: str | None = None,
    enabled: bool | None = None,
) -> dict[str, Any]:
    """Update endpoint URL, API key/token, routing mode (auto_hybrid | embedded_native | remote_endpoint), or enabled state."""
    updated = upsert_connector_config(
        connector_id,
        endpoint_url=endpoint_url,
        api_key=api_key,
        routing_mode=routing_mode,
        enabled=enabled,
    )
    return {"ok": True, **updated, "connector": updated}


def _execute_single_probe(
    spec: ConnectorSpec,
    state: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    """Run health probe logic for a single connector without touching SQLite (thread-safe for batch execution)."""
    t0 = time.perf_counter()
    endpoint_url = str(state.get("endpoint_url") or spec.default_endpoint)
    auth_token = str(state.get("auth_token") or "")
    routing_mode = str(state.get("routing_mode") or spec.default_routing_mode)
    enabled = bool(state.get("enabled", 1))

    probe_fn = _ALL_PROBE_HANDLERS.get(spec.connector_id)
    remote_online = False
    detail = "Native engine ready"

    if not enabled:
        status = "disabled"
        detail = "Connector disabled by user configuration (native fallback standby)"
    elif routing_mode == "embedded_native" and not endpoint_url.startswith(("http://", "https://")):
        if probe_fn is not None:
            try:
                _, detail = probe_fn(endpoint_url, auth_token, min(timeout_sec, 1.5))
            except Exception as exc:
                detail = f"Native SDK check: {exc}"
        status = "native_ready"
    else:
        if probe_fn is not None:
            try:
                remote_online, detail = probe_fn(endpoint_url, auth_token, max(0.2, float(timeout_sec)))
            except Exception as exc:
                remote_online = False
                detail = f"Probe exception: {exc}"
        status = (
            "online"
            if remote_online
            else ("offline" if routing_mode == "remote_endpoint" else "native_fallback")
        )

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    effective_route = (
        "remote_endpoint"
        if (remote_online and routing_mode != "embedded_native" and enabled)
        else "embedded_native"
    )
    return {
        "ok": status != "offline",
        "connector_id": spec.connector_id,
        "name": spec.name,
        "category": spec.category,
        "protocol": spec.protocol,
        "endpoint_url": endpoint_url,
        "routing_mode": routing_mode,
        "enabled": enabled,
        "status": status,
        "probe_status": status,
        "remote_reachable": remote_online,
        "remote_online": remote_online,
        "native_ready": True,
        "effective_route": effective_route,
        "latency_ms": latency_ms,
        "probe_ms": latency_ms,
        "detail": detail,
        "checked_at": utc_now(),
    }


def probe_connector_health(connector_id: str, timeout_sec: float = 3.0) -> dict[str, Any]:
    """Probe a single connector's remote endpoint health, persist status/latency, and report Auto-Hybrid readiness."""
    spec, state = get_connector_runtime_state(connector_id)
    if spec is None:
        return {
            "ok": False,
            "connector_id": str(connector_id),
            "status": "unknown",
            "remote_reachable": False,
            "native_ready": False,
            "latency_ms": 0.0,
            "error": f"Unknown connector_id: {connector_id}",
        }

    outcome = _execute_single_probe(spec, state, timeout_sec=timeout_sec)
    record_probe_result(
        spec.connector_id,
        status=outcome["status"],
        latency_ms=outcome["latency_ms"],
        detail=outcome["detail"],
    )
    refreshed = get_connector(spec.connector_id)
    return {**outcome, "connector": refreshed}


def probe_all_connectors(timeout_sec: float = 2.5) -> dict[str, Any]:
    """Concurrently probe all 16 flagship connectors in parallel (<3s) and batch-commit telemetry to SQLite."""
    t0 = time.perf_counter()
    states = get_all_connector_states()
    per_timeout = max(0.25, min(float(timeout_sec), 2.0))

    outcomes_by_id: dict[str, dict[str, Any]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        future_map = {
            pool.submit(_execute_single_probe, spec, states.get(spec.connector_id, {}), per_timeout): spec
            for spec in CONNECTOR_CATALOG
        }
        for fut, spec in future_map.items():
            try:
                outcomes_by_id[spec.connector_id] = fut.result(timeout=per_timeout + 0.6)
            except Exception as exc:
                outcomes_by_id[spec.connector_id] = {
                    "ok": True,
                    "connector_id": spec.connector_id,
                    "name": spec.name,
                    "category": spec.category,
                    "protocol": spec.protocol,
                    "endpoint_url": spec.default_endpoint,
                    "routing_mode": spec.default_routing_mode,
                    "enabled": True,
                    "status": "native_fallback",
                    "probe_status": "native_fallback",
                    "remote_reachable": False,
                    "remote_online": False,
                    "native_ready": True,
                    "effective_route": "embedded_native",
                    "latency_ms": round(per_timeout * 1000.0, 2),
                    "probe_ms": round(per_timeout * 1000.0, 2),
                    "detail": f"Probe timed out -> native fallback ready ({exc})",
                    "checked_at": utc_now(),
                }

    now = utc_now()
    with db_cursor() as cur:
        for cid, out in outcomes_by_id.items():
            cur.execute(
                """
                UPDATE ecosystem_connectors
                SET last_probe_status = ?,
                    last_probe_ms = ?,
                    last_probe_detail = ?,
                    updated_at = ?
                WHERE connector_id = ?
                """,
                (
                    str(out["status"]),
                    float(out["latency_ms"]),
                    str(out.get("detail") or "")[:400],
                    now,
                    cid,
                ),
            )

    ordered_results = [outcomes_by_id[spec.connector_id] for spec in CONNECTOR_CATALOG]
    remote_online = sum(1 for r in ordered_results if r.get("remote_reachable"))
    total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    hydrated_connectors = list_connectors()

    return {
        "ok": True,
        "total": len(ordered_results),
        "remote_online": remote_online,
        "online_count": remote_online,
        "online_remote_count": remote_online,
        "native_ready_count": len(ordered_results),
        "operational_count": sum(1 for r in ordered_results if r.get("ok")),
        "duration_ms": total_ms,
        "results": ordered_results,
        "connectors": hydrated_connectors,
    }


def invoke_connector(
    connector_id: str,
    action: str = "default",
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Invoke one of the 16 Giant Connectors with Auto-Hybrid routing (Remote Endpoint -> Embedded Native fallback).

    Always returns:
      ``{ok, connector_id, action, routed_via: "remote_endpoint" | "embedded_native", duration_ms, result}``
    along with diagnostic metadata.
    """
    t0 = time.perf_counter()
    eff_action = (action or "default").strip() or "default"
    eff_payload: dict[str, Any] = dict(payload) if isinstance(payload, dict) else {}

    spec, state = get_connector_runtime_state(connector_id)
    if spec is None:
        return {
            "ok": False,
            "connector_id": str(connector_id),
            "action": eff_action,
            "routed_via": "embedded_native",
            "duration_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            "error": f"Unknown connector_id: {connector_id}",
            "result": {"error": f"Unknown connector_id: {connector_id}"},
        }

    canonical_id = spec.connector_id
    routing_mode = str(state.get("routing_mode") or spec.default_routing_mode)
    endpoint_url = str(state.get("endpoint_url") or spec.default_endpoint)
    auth_token = str(state.get("auth_token") or "")
    enabled = bool(state.get("enabled", 1))
    timeout_sec = float(eff_payload.get("timeout_sec") or 6.0)

    remote_fn = _ALL_REMOTE_HANDLERS[canonical_id]
    native_fn = _ALL_NATIVE_HANDLERS[canonical_id]

    if not enabled and routing_mode == "remote_endpoint":
        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "ok": False,
            "connector_id": canonical_id,
            "name": spec.name,
            "category": spec.category,
            "protocol": spec.protocol,
            "action": eff_action,
            "routing_mode": routing_mode,
            "routed_via": "remote_endpoint",
            "fallback_used": False,
            "endpoint_url": endpoint_url,
            "duration_ms": duration_ms,
            "error": f"Connector {canonical_id} is currently disabled",
            "result": {"error": f"Connector {canonical_id} is currently disabled"},
        }

    routed_via = "embedded_native"
    fallback_used = False
    remote_error = ""
    ok = True
    result_data: dict[str, Any] = {}

    try_remote = (
        enabled
        and routing_mode in ("auto_hybrid", "remote_endpoint")
        and not (
            routing_mode == "auto_hybrid"
            and spec.protocol in ("Python-SDK", "Dataset-Bridge")
            and not endpoint_url.startswith(("http://", "https://"))
        )
    )

    if try_remote:
        try:
            result_data = remote_fn(eff_action, endpoint_url, auth_token, eff_payload, timeout_sec)
            routed_via = "remote_endpoint"
            record_probe_result(
                canonical_id,
                status="online",
                latency_ms=(time.perf_counter() - t0) * 1000.0,
                detail=f"Remote invocation ({eff_action}) succeeded",
            )
        except Exception as exc:
            remote_error = str(exc)
            if routing_mode == "remote_endpoint":
                ok = False
                routed_via = "remote_endpoint"
                result_data = {
                    "error": f"Remote endpoint {endpoint_url} failed: {remote_error}",
                    "hint": "Switch routing_mode to 'auto_hybrid' to enable seamless native engine fallback.",
                }
            else:
                fallback_used = True

    if ok and routed_via != "remote_endpoint":
        try:
            result_data = native_fn(eff_action, eff_payload)
            routed_via = "embedded_native"
        except Exception as native_exc:
            ok = False
            routed_via = "embedded_native"
            result_data = {
                "error": f"Embedded native fallback failed: {native_exc}",
                "remote_error": remote_error,
            }

    duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    record_invocation_metrics(
        canonical_id,
        routed_via=routed_via,
        duration_ms=duration_ms,
        ok=ok,
    )

    response: dict[str, Any] = {
        "ok": ok,
        "connector_id": canonical_id,
        "name": spec.name,
        "category": spec.category,
        "protocol": spec.protocol,
        "action": eff_action,
        "routing_mode": routing_mode,
        "routed_via": routed_via,
        "fallback_used": fallback_used,
        "endpoint_url": endpoint_url,
        "duration_ms": duration_ms,
        "result": result_data,
    }
    if remote_error:
        response["remote_error"] = remote_error
    if not ok and isinstance(result_data, dict) and result_data.get("error"):
        response["error"] = str(result_data["error"])
    return response


def export_integration_blueprints(base_url: str = "http://127.0.0.1:8000") -> dict[str, Any]:
    """Return ready-to-download n8n_workflow_json, dify_openapi_schema, mcp_server_config, and docker_compose_giants_yaml."""
    return _export_integration_blueprints(base_url=base_url)


def get_ecosystem_summary() -> dict[str, Any]:
    """Return ecosystem-wide counts, track breakdowns, protocol stats, and SuperAgent specialist bindings."""
    items = list_connectors()
    total = len(items)
    enabled_cnt = sum(1 for c in items if c.get("enabled"))
    remote_cnt = sum(1 for c in items if c.get("remote_reachable"))
    hybrid_cnt = sum(1 for c in items if c.get("routing_mode") == "auto_hybrid")
    total_calls = sum(int(c.get("total_calls") or 0) for c in items)

    categories_summary: list[dict[str, Any]] = []
    for cat_key, meta in CONNECTOR_CATEGORIES.items():
        cat_items = [c for c in items if c["category"] == cat_key]
        categories_summary.append(
            {
                **meta,
                "count": len(cat_items),
                "remote_online_count": sum(1 for c in cat_items if c.get("remote_reachable")),
                "connector_ids": [c["connector_id"] for c in cat_items],
            }
        )

    protocol_counts: dict[str, int] = {}
    for proto in VALID_PROTOCOLS:
        protocol_counts[proto] = sum(1 for c in items if c.get("protocol") == proto)

    return {
        "ok": True,
        "total_connectors": total,
        "enabled_count": enabled_cnt,
        "remote_online_count": remote_cnt,
        "native_ready_count": total,
        "auto_hybrid_count": hybrid_cnt,
        "total_invocations": total_calls,
        "routing_modes": list(VALID_ROUTING_MODES),
        "protocols": protocol_counts,
        "categories": categories_summary,
        "specialist_agent_bindings": SPECIALIST_AGENT_CONNECTOR_MAP,
        "blueprints_available": [
            "n8n_workflow_json",
            "dify_openapi_schema",
            "mcp_server_config",
            "docker_compose_giants_yaml",
        ],
    }


__all__ = [
    "CONNECTOR_CATALOG",
    "CONNECTOR_CATEGORIES",
    "SPECIALIST_AGENT_CONNECTOR_MAP",
    "VALID_PROTOCOLS",
    "VALID_ROUTING_MODES",
    "ConnectorSpec",
    "configure_connector",
    "ensure_connector_tables",
    "export_integration_blueprints",
    "get_connector",
    "get_connector_spec",
    "get_ecosystem_summary",
    "invoke_connector",
    "list_connectors",
    "probe_all_connectors",
    "probe_connector_health",
    "resolve_connector_id",
]
