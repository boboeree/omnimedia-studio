"""OmniMedia Studio Universal Agent Harness Layer (``packages.agent_harness``).

Unifies Anthropic Claude Agent SDK (``claude-agent-sdk``), DeepSeek Harness (``dsh`` Cordis DI + Thinking Tool Loop),
Universal OpenAI-Compatible + MCP Runtime, and Local Deterministic Ontology Planner under one vendor-neutral protocol.
"""

from __future__ import annotations

from .facade import (
    AgentHarnessDriver,
    ClaudeAgentSdkDriver,
    DeepSeekHarnessDriver,
    HarnessRunRequest,
    HarnessRunResult,
    LocalDeterministicHarnessDriver,
    UnifiedToolBridge,
    UniversalHarnessRouter,
    UniversalOpenAiMcpDriver,
    dispatch_mcp_jsonrpc,
    export_claude_sdk_mcp_config,
    export_cordis_patch_config,
    get_harness_architecture,
    get_harness_router,
    get_tool_bridge,
    list_harness_drivers,
    parse_slash_command,
    run_harness_turn,
    run_harness_turn_typed,
    run_universal_harness_turn,
    update_harness_config,
)

__all__ = [
    "AgentHarnessDriver",
    "ClaudeAgentSdkDriver",
    "DeepSeekHarnessDriver",
    "UniversalOpenAiMcpDriver",
    "LocalDeterministicHarnessDriver",
    "UnifiedToolBridge",
    "UniversalHarnessRouter",
    "HarnessRunRequest",
    "HarnessRunResult",
    "get_tool_bridge",
    "get_harness_router",
    "get_harness_architecture",
    "list_harness_drivers",
    "update_harness_config",
    "run_universal_harness_turn",
    "run_harness_turn",
    "run_harness_turn_typed",
    "dispatch_mcp_jsonrpc",
    "export_cordis_patch_config",
    "export_claude_sdk_mcp_config",
    "parse_slash_command",
]
