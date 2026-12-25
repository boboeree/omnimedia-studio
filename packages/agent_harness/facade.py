"""Unified public Facade for ``packages.agent_harness`` consumed by FastAPI routers, Copilot UI, and external MCP clients."""

from __future__ import annotations

from typing import Any

from .drivers import (
    ClaudeAgentSdkDriver,
    DeepSeekHarnessDriver,
    LocalDeterministicHarnessDriver,
    OPENAI_COMPAT_PROVIDERS,
    UniversalOpenAiMcpDriver,
    hydrate_ui_context_with_entities,
)
from .protocol import (
    CONCRETE_DRIVER_IDS,
    HARNESS_DRIVER_IDS,
    HARNESS_PERMISSION_MODES,
    PURE_READ_ONLY_TOOLS,
    REASONING_EFFORT_LEVELS,
    REASONING_TOKEN_BUDGETS,
    SLASH_COMMAND_SPECS,
    AgentHarnessDriver,
    HarnessDriverId,
    HarnessPermissionMode,
    HarnessRunRequest,
    HarnessRunResult,
    ParsedSlashCommand,
    ReasoningEffort,
    SlashCommandSpec,
    classify_tool_mutability,
    is_tool_allowed_under_permission,
    list_slash_command_specs,
    normalize_driver_id,
    normalize_permission_mode,
    normalize_reasoning_effort,
    parse_slash_command,
    strip_mcp_tool_prefix,
)
from .router import (
    HARNESS_COMPARISON_MATRIX,
    PERMISSION_MODE_CATALOG,
    UniversalHarnessRouter,
    get_harness_router,
    get_persisted_harness_config,
    resolve_ontology_context_lazy,
    save_persisted_harness_config,
)
from .tool_bridge import (
    MCP_PROTOCOL_VERSION,
    OMNIMEDIA_MCP_SERVER_NAME,
    OMNIMEDIA_MCP_SERVER_VERSION,
    UnifiedToolBridge,
    bind_context_to_tool_arguments,
    compute_harness_ui_effects,
    get_tool_bridge,
    repair_and_coerce_tool_arguments,
)


def get_harness_architecture() -> dict[str, Any]:
    """Return full Universal Agent Harness architecture overview, active driver, health, tool counts & SDK matrix."""
    return get_harness_router().get_architecture_overview()


def list_harness_drivers() -> dict[str, Any]:
    """Return all 4 pluggable Agent Harness drivers with live health probe and persisted config."""
    router = get_harness_router()
    drivers = router.list_drivers()
    cfg = get_persisted_harness_config()
    auto_drv = router.select_auto_driver_id()
    return {
        "ok": True,
        "configured_driver": cfg["driver_id"],
        "active_driver": auto_drv if cfg["driver_id"] == "auto" else cfg["driver_id"],
        "auto_selected_driver": auto_drv,
        "config": cfg,
        "drivers": drivers,
        "items": drivers,
        "count": len(drivers),
    }


def update_harness_config(
    *,
    driver_id: str | None = None,
    permission_mode: str | None = None,
    reasoning_effort: str | None = None,
    provider: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    """Persist default Universal Agent Harness driver & runtime options into SQLite ``settings``."""
    saved = save_persisted_harness_config(
        driver_id=driver_id,
        permission_mode=permission_mode,
        reasoning_effort=reasoning_effort,
        provider=provider,
        model=model,
    )
    router = get_harness_router()
    auto_drv = router.select_auto_driver_id()
    return {
        "ok": True,
        "config": saved,
        **saved,
        "active_driver": auto_drv if saved["driver_id"] == "auto" else saved["driver_id"],
        "auto_selected_driver": auto_drv,
    }


def run_harness_turn_typed(
    request: HarnessRunRequest | dict[str, Any],
    *,
    router: UniversalHarnessRouter | None = None,
) -> HarnessRunResult:
    """Execute a Universal Agent Harness turn and return a typed ``HarnessRunResult`` dataclass."""
    eff_router = router or get_harness_router()
    return eff_router.run(request)


def run_universal_harness_turn(
    request: HarnessRunRequest | dict[str, Any] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Execute a Universal Agent Harness turn accepting either ``HarnessRunRequest``, dict, or keyword args."""
    if request is None:
        payload: HarnessRunRequest | dict[str, Any] = dict(kwargs)
    elif isinstance(request, dict) and kwargs:
        merged = dict(request)
        merged.update(kwargs)
        payload = merged
    else:
        payload = request
    result = get_harness_router().run(payload)
    return result.to_dict()


# Friendly aliases for router/caller flexibility
run_harness_turn = run_universal_harness_turn
execute_harness_turn = run_universal_harness_turn


def dispatch_mcp_jsonrpc(
    rpc_request: dict[str, Any],
    *,
    permission_mode: str | None = None,
    session_id: str | None = None,
    ui_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Handle an incoming MCP ``2024-11-05`` JSON-RPC 2.0 request (``initialize``, ``tools/list``, ``tools/call``, ``resources/list``)."""
    eff_perm = permission_mode or get_persisted_harness_config()["permission_mode"]
    return get_tool_bridge().handle_mcp_jsonrpc(
        rpc_request,
        permission_mode=eff_perm,
        session_id=session_id,
        ui_context=ui_context,
    )


def export_cordis_patch_config(
    *,
    mcp_http_url: str = "http://127.0.0.1:8788/api/harness/mcp",
    permission_mode: str | None = None,
    reasoning_effort: str | None = None,
    model: str = "deepseek-reasoner",
    allowed_tools: list[str] | None = None,
) -> dict[str, Any]:
    """Export DeepSeek Harness (``dsh``) Cordis ``cordis.patch.yml`` + CLI/Python launch snippets."""
    cfg = get_persisted_harness_config()
    bundle = get_tool_bridge().export_deepseek_cordis_bundle(
        mcp_http_url=mcp_http_url,
        permission_mode=permission_mode or cfg["permission_mode"],
        reasoning_effort=reasoning_effort or cfg["reasoning_effort"],
        model=model or cfg["model"] or "deepseek-reasoner",
        allowed_tools=allowed_tools,
    )
    return {"ok": True, **bundle}


def export_claude_sdk_mcp_config(
    *,
    permission_mode: str | None = None,
    reasoning_effort: str | None = None,
    model: str = "claude-sonnet-4-5",
    max_turns: int = 8,
    allowed_tools: list[str] | None = None,
) -> dict[str, Any]:
    """Export JSON-serializable Claude Agent SDK ``ClaudeAgentOptions`` config & Python integration snippet."""
    cfg = get_persisted_harness_config()
    bundle = get_tool_bridge().export_claude_sdk_mcp_bundle(
        allowed_tools=allowed_tools,
        permission_mode=permission_mode or cfg["permission_mode"],
        reasoning_effort=reasoning_effort or cfg["reasoning_effort"],
        model=model or cfg["model"] or "claude-sonnet-4-5",
        max_turns=max_turns,
    )
    return {
        "ok": True,
        "sdk_installed": bundle["sdk_installed"],
        "sdk_version": bundle["sdk_version"],
        "server_name": bundle["server_name"],
        "server_version": bundle["server_version"],
        "tool_count": bundle["tool_count"],
        "tool_names": bundle["tool_names"],
        "allowed_tools": bundle["allowed_tools"],
        "claude_agent_options": bundle["serializable_options"],
        "serializable_options": bundle["serializable_options"],
        "python_snippet": bundle["python_snippet"],
    }


__all__ = [
    "HARNESS_DRIVER_IDS",
    "CONCRETE_DRIVER_IDS",
    "HARNESS_PERMISSION_MODES",
    "REASONING_EFFORT_LEVELS",
    "REASONING_TOKEN_BUDGETS",
    "PURE_READ_ONLY_TOOLS",
    "SLASH_COMMAND_SPECS",
    "PERMISSION_MODE_CATALOG",
    "HARNESS_COMPARISON_MATRIX",
    "MCP_PROTOCOL_VERSION",
    "OMNIMEDIA_MCP_SERVER_NAME",
    "OMNIMEDIA_MCP_SERVER_VERSION",
    "OPENAI_COMPAT_PROVIDERS",
    "HarnessDriverId",
    "HarnessPermissionMode",
    "ReasoningEffort",
    "SlashCommandSpec",
    "ParsedSlashCommand",
    "HarnessRunRequest",
    "HarnessRunResult",
    "AgentHarnessDriver",
    "UnifiedToolBridge",
    "ClaudeAgentSdkDriver",
    "DeepSeekHarnessDriver",
    "UniversalOpenAiMcpDriver",
    "LocalDeterministicHarnessDriver",
    "UniversalHarnessRouter",
    "normalize_driver_id",
    "normalize_permission_mode",
    "normalize_reasoning_effort",
    "strip_mcp_tool_prefix",
    "classify_tool_mutability",
    "is_tool_allowed_under_permission",
    "parse_slash_command",
    "list_slash_command_specs",
    "repair_and_coerce_tool_arguments",
    "bind_context_to_tool_arguments",
    "compute_harness_ui_effects",
    "hydrate_ui_context_with_entities",
    "get_tool_bridge",
    "get_harness_router",
    "get_persisted_harness_config",
    "save_persisted_harness_config",
    "resolve_ontology_context_lazy",
    "get_harness_architecture",
    "list_harness_drivers",
    "update_harness_config",
    "run_harness_turn_typed",
    "run_universal_harness_turn",
    "run_harness_turn",
    "execute_harness_turn",
    "dispatch_mcp_jsonrpc",
    "export_cordis_patch_config",
    "export_claude_sdk_mcp_config",
]
