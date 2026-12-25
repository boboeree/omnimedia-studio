"""Pluggable Flagship Giant OSS Component & Auto-Hybrid Endpoint Integration Hub."""

from __future__ import annotations

from .facade import (
    CONNECTOR_CATALOG,
    CONNECTOR_CATEGORIES,
    SPECIALIST_AGENT_CONNECTOR_MAP,
    VALID_PROTOCOLS,
    VALID_ROUTING_MODES,
    ConnectorSpec,
    configure_connector,
    ensure_connector_tables,
    export_integration_blueprints,
    get_connector,
    get_connector_spec,
    get_ecosystem_summary,
    invoke_connector,
    list_connectors,
    probe_all_connectors,
    probe_connector_health,
    resolve_connector_id,
)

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
