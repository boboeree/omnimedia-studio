"""Anthropic Claude Agent SDK Driver (``claude-agent-sdk`` v0.2.205+).

Integrates OmniMedia Studio's 64+ atomic capabilities directly into Claude Agent SDK via:
- In-process MCP Server: ``@tool`` + ``create_sdk_mcp_server(name="omnimedia", version="4.2.0", tools=...)``
- Native ``ClaudeAgentOptions`` with ``HookMatcher`` ``PreToolUse`` permission guardrails
- Extended Thinking (``ThinkingBlock`` -> ``thinking_trace``) and ``effort`` budget mapping
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import importlib.metadata
import os
import shutil
import time
from pathlib import Path
from typing import Any, AsyncIterator, Callable

from packages.agent_runtime.session_service import (
    append_agent_message,
    create_agent_session,
    get_agent_session,
)
from packages.core.database import get_setting

from ..protocol import (
    REASONING_TOKEN_BUDGETS,
    AgentHarnessDriver,
    HarnessRunRequest,
    HarnessRunResult,
    ParsedSlashCommand,
    is_tool_allowed_under_permission,
    normalize_permission_mode,
    normalize_reasoning_effort,
    strip_mcp_tool_prefix,
)
from ..tool_bridge import (
    OMNIMEDIA_MCP_SERVER_NAME,
    UnifiedToolBridge,
    compute_harness_ui_effects,
    get_tool_bridge,
)


def _load_claude_sdk() -> tuple[bool, str, Any]:
    try:
        import claude_agent_sdk  # type: ignore[import-not-found]

        try:
            ver = importlib.metadata.version("claude-agent-sdk")
        except importlib.metadata.PackageNotFoundError:
            ver = str(getattr(claude_agent_sdk, "__version__", "installed"))
        return True, ver, claude_agent_sdk
    except Exception:
        return False, "", None


def _resolve_anthropic_credentials(extra_env: dict[str, str] | None = None) -> dict[str, str]:
    env_map = extra_env or {}
    api_key = (
        env_map.get("ANTHROPIC_API_KEY", "")
        or os.getenv("ANTHROPIC_API_KEY", "")
        or get_setting("anthropic_api_key", "")
    ).strip()

    if not api_key:
        provider = (get_setting("llm_provider", "") or "").strip().lower()
        if provider in ("anthropic", "claude"):
            api_key = (get_setting("llm_api_key", "") or "").strip()

    base_url = (
        env_map.get("ANTHROPIC_BASE_URL", "")
        or os.getenv("ANTHROPIC_BASE_URL", "")
        or get_setting("anthropic_base_url", "")
    ).strip()

    default_model = (
        env_map.get("ANTHROPIC_MODEL", "")
        or os.getenv("ANTHROPIC_MODEL", "")
        or get_setting("anthropic_model", "")
        or "claude-sonnet-4-5"
    ).strip()

    return {
        "api_key": api_key,
        "base_url": base_url,
        "model": default_model,
    }


def _build_claude_system_prompt(
    request: HarnessRunRequest,
    resolved_ontology: dict[str, Any] | None = None,
    parsed_slash: ParsedSlashCommand | None = None,
) -> str:
    lines = [
        "你是 OmniMedia Studio（声浪工坊）搭载 Anthropic Claude Agent SDK 的全媒体创作与全工作台直控智能体。",
        "所有 64+ 项平台能力均已通过进程内 SDK MCP Server (`mcp__omnimedia__*`) 挂载。",
        "执行准则：",
        "1. 任何创作、排版、切镜、渲染、排期、订阅同步与合规检查请求，必须真实调用 `mcp__omnimedia__*` 原子工具落库执行。",
        f"2. 当前权限护栏模式：`{request.permission_mode}`（PreToolUse Hook 在工具执行前强制校验）。",
    ]
    if parsed_slash is not None:
        if parsed_slash.command == "plan":
            lines.append(
                "3. 当前处于 `/plan` 架构规划模式：仅可调用只读检视工具获取上下文，并输出结构化分步执行方案，不执行任何写库操作。"
            )
        elif parsed_slash.command == "goal":
            lines.append(
                "3. 当前处于 `/goal` 自主长程战役模式：请拆解完整多工坊交付链并依次调用工具直至所有目标产物落库完成。"
            )

    if request.ui_context:
        lines.append(f"\n当前前端活跃工作台上下文 (ui_context): {request.ui_context}")

    ont_md = str((resolved_ontology or {}).get("context_markdown") or "").strip()
    if ont_md:
        lines.append(f"\n已解析业务域实体实例上下文 (@Entity:ID):\n{ont_md}")

    return "\n".join(lines)


class _FallbackClaudeAgentOptions:
    """Lightweight compatible stand-in if ``claude_agent_sdk`` is absent in a stripped environment."""

    def __init__(self, **kwargs: Any) -> None:
        self.model: str | None = kwargs.get("model")
        self.mcp_servers: dict[str, Any] = dict(kwargs.get("mcp_servers") or {})
        self.allowed_tools: list[str] = list(kwargs.get("allowed_tools") or [])
        self.permission_mode: str | None = kwargs.get("permission_mode")
        self.max_turns: int | None = kwargs.get("max_turns")
        self.effort: str | None = kwargs.get("effort")
        self.max_thinking_tokens: int | None = kwargs.get("max_thinking_tokens")
        self.system_prompt: str | None = kwargs.get("system_prompt")
        self.hooks: dict[str, Any] | None = kwargs.get("hooks")
        self.env: dict[str, str] = dict(kwargs.get("env") or {})
        self._serializable: dict[str, Any] = dict(kwargs.get("_serializable") or {})

    def to_dict(self) -> dict[str, Any]:
        return dict(self._serializable)


class ClaudeAgentSdkDriver(AgentHarnessDriver):
    """Pluggable Agent Harness driver backed by ``claude_agent_sdk`` (In-Process MCP + HookMatcher)."""

    driver_id = "claude_agent_sdk"
    display_name = "Anthropic Claude Agent SDK"
    vendor = "Anthropic"
    architecture_paradigm = "In-Process SDK MCP Server (@tool + create_sdk_mcp_server) + PreToolUse HookMatcher"
    capabilities = {
        "supports_thinking_trace": True,
        "supports_in_process_mcp": True,
        "supports_cordis_plugins": False,
        "supports_parallel_tool_calls": True,
        "supports_pre_tool_hooks": True,
        "supports_slash_commands": True,
        "supports_offline_execution": False,
        "supports_subagents": True,
        "wire_protocol": "claude_agent_sdk_in_process_mcp",
        "supported_models": [
            "claude-sonnet-4-5",
            "claude-opus-4-5",
            "claude-haiku-4-5",
        ],
    }

    def __init__(
        self,
        *,
        query_runner: Callable[..., AsyncIterator[Any]] | None = None,
        transport: Any = None,
    ) -> None:
        self._query_runner = query_runner
        self._transport = transport

    def probe_health(self) -> dict[str, Any]:
        sdk_installed, sdk_version, sdk_mod = _load_claude_sdk()
        creds = _resolve_anthropic_credentials()
        api_key_present = bool(creds["api_key"])

        bundled_cli = False
        if sdk_installed and sdk_mod is not None and getattr(sdk_mod, "__file__", None):
            bundled_path = Path(sdk_mod.__file__).parent / "_bundled" / "claude"
            bundled_cli = bundled_path.exists()
        system_cli = bool(shutil.which("claude"))
        cli_ready = bundled_cli or system_cli

        ready_live = bool(sdk_installed and cli_ready and (api_key_present or self._query_runner is not None))
        if ready_live:
            status = "ready"
            reason = f"claude-agent-sdk v{sdk_version} + bundled CLI + ANTHROPIC_API_KEY ready."
        elif sdk_installed and not api_key_present:
            status = "standby_missing_api_key"
            reason = (
                f"claude-agent-sdk v{sdk_version} (in-process MCP & bundled CLI present); "
                "set ANTHROPIC_API_KEY to activate live cloud execution."
            )
        elif sdk_installed:
            status = "standby_missing_cli"
            reason = f"claude-agent-sdk v{sdk_version} installed; Claude CLI binary not detected."
        else:
            status = "unavailable"
            reason = "claude-agent-sdk Python package is not installed."

        return {
            "driver_id": self.driver_id,
            "available": sdk_installed,
            "ready_for_live_execution": ready_live,
            "sdk_installed": sdk_installed,
            "sdk_version": sdk_version,
            "bundled_cli_present": bundled_cli,
            "system_cli_present": system_cli,
            "api_key_configured": api_key_present,
            "default_model": creds["model"],
            "supported_models": list(self.capabilities["supported_models"]),
            "status": status,
            "reason": reason,
        }

    def build_sdk_options(
        self,
        request: HarnessRunRequest | dict[str, Any] | None = None,
        *,
        bridge: UnifiedToolBridge | None = None,
        resolved_ontology: dict[str, Any] | None = None,
        parsed_slash: ParsedSlashCommand | None = None,
        record_sink: list[dict[str, Any]] | None = None,
    ) -> Any:
        """Construct a real ``claude_agent_sdk.ClaudeAgentOptions`` instance with in-process MCP & ``PreToolUse`` hook."""
        req = (
            HarnessRunRequest.from_dict(request)
            if request is not None
            else HarnessRunRequest(prompt="inspect claude sdk options")
        )
        eff_bridge = bridge or get_tool_bridge()
        sdk_installed, _, sdk_mod = _load_claude_sdk()
        creds = _resolve_anthropic_credentials(req.extra_env)

        eff_model = (req.model or creds["model"] or "claude-sonnet-4-5").strip()
        eff_perm = normalize_permission_mode(req.permission_mode)
        eff_effort = normalize_reasoning_effort(req.reasoning_effort)
        thinking_budget = REASONING_TOKEN_BUDGETS.get(eff_effort, 4096)

        bundle = eff_bridge.export_claude_sdk_mcp_bundle(
            allowed_tools=req.allowed_tools,
            permission_mode=eff_perm,
            reasoning_effort=eff_effort,
            model=eff_model,
            max_turns=req.max_turns,
            session_id=req.session_id,
            ui_context=req.ui_context,
            record_sink=record_sink,
        )

        sys_prompt = _build_claude_system_prompt(req, resolved_ontology=resolved_ontology, parsed_slash=parsed_slash)
        claude_perm_map = {
            "read_only": "plan",
            "workspace_write": "acceptEdits",
            "auto_approve": "bypassPermissions",
        }
        claude_perm = claude_perm_map.get(eff_perm, "bypassPermissions")

        env_vars: dict[str, str] = {}
        if creds["api_key"]:
            env_vars["ANTHROPIC_API_KEY"] = creds["api_key"]
        if creds["base_url"]:
            env_vars["ANTHROPIC_BASE_URL"] = creds["base_url"]

        if sdk_installed and sdk_mod is not None:
            ClaudeAgentOptions = sdk_mod.ClaudeAgentOptions
            HookMatcher = sdk_mod.HookMatcher

            async def _pre_tool_use_guard(
                input_data: dict[str, Any],
                tool_use_id: str | None,
                context: Any,
            ) -> dict[str, Any]:
                raw_tool_name = str(input_data.get("tool_name") or "")
                canonical = strip_mcp_tool_prefix(raw_tool_name)
                tool_input = input_data.get("tool_input") if isinstance(input_data.get("tool_input"), dict) else {}
                allowed, _, deny_reason = is_tool_allowed_under_permission(canonical, eff_perm, tool_input)
                if not allowed:
                    return {
                        "hookSpecificOutput": {
                            "hookEventName": "PreToolUse",
                            "permissionDecision": "deny",
                            "permissionDecisionReason": deny_reason,
                        }
                    }
                return {}

            opts = ClaudeAgentOptions(
                model=eff_model,
                mcp_servers={OMNIMEDIA_MCP_SERVER_NAME: bundle["mcp_server"]},
                allowed_tools=list(bundle["allowed_tools"]),
                permission_mode=claude_perm,
                max_turns=req.max_turns,
                effort=eff_effort,
                max_thinking_tokens=thinking_budget,
                system_prompt=sys_prompt,
                hooks={
                    "PreToolUse": [
                        HookMatcher(matcher=None, hooks=[_pre_tool_use_guard]),
                    ]
                },
                env=env_vars,
            )
            # Attach serializable wire metadata for effortless test & router inspection
            setattr(opts, "serializable_config", bundle["serializable_options"])
            setattr(opts, "mcp_bundle", bundle)
            return opts

        return _FallbackClaudeAgentOptions(
            model=eff_model,
            mcp_servers=bundle["serializable_options"]["mcp_servers"],
            allowed_tools=bundle["allowed_tools"],
            permission_mode=claude_perm,
            max_turns=req.max_turns,
            effort=eff_effort,
            max_thinking_tokens=thinking_budget,
            system_prompt=sys_prompt,
            hooks={"PreToolUse": ["PermissionModeGuardHook"]},
            env=env_vars,
            _serializable=bundle["serializable_options"],
        )

    async def _execute_async_query(
        self,
        prompt: str,
        sdk_options: Any,
        sdk_mod: Any,
    ) -> dict[str, Any]:
        runner = self._query_runner
        if runner is None:
            query_fn = sdk_mod.query
            if self._transport is not None:
                stream = query_fn(prompt=prompt, options=sdk_options, transport=self._transport)
            else:
                stream = query_fn(prompt=prompt, options=sdk_options)
        else:
            stream = runner(prompt=prompt, options=sdk_options)

        thinking_trace: list[str] = []
        plan_steps: list[dict[str, Any]] = []
        text_chunks: list[str] = []
        usage: dict[str, Any] = {}
        finish_reason = "stop"

        async for msg in stream:
            msg_cls = type(msg).__name__
            if msg_cls == "AssistantMessage" or hasattr(msg, "content"):
                blocks = getattr(msg, "content", None)
                if isinstance(blocks, list):
                    for blk in blocks:
                        blk_cls = type(blk).__name__
                        if blk_cls == "ThinkingBlock" or hasattr(blk, "thinking"):
                            th = str(getattr(blk, "thinking", "") or "").strip()
                            if th:
                                thinking_trace.append(th)
                        elif blk_cls == "ToolUseBlock" or (hasattr(blk, "name") and hasattr(blk, "input")):
                            tname = strip_mcp_tool_prefix(str(getattr(blk, "name", "")))
                            tinput = getattr(blk, "input", {})
                            plan_steps.append(
                                {
                                    "step": len(plan_steps) + 1,
                                    "tool": tname,
                                    "label": tname,
                                    "args": tinput if isinstance(tinput, dict) else {},
                                }
                            )
                        elif blk_cls == "TextBlock" or hasattr(blk, "text"):
                            txt = str(getattr(blk, "text", "") or "").strip()
                            if txt:
                                text_chunks.append(txt)
            if msg_cls == "ResultMessage" or hasattr(msg, "result"):
                res_txt = str(getattr(msg, "result", "") or "").strip()
                if res_txt and not text_chunks:
                    text_chunks.append(res_txt)
                raw_usage = getattr(msg, "usage", None)
                if isinstance(raw_usage, dict):
                    usage = dict(raw_usage)
                stop_r = getattr(msg, "stop_reason", None) or getattr(msg, "subtype", None)
                if stop_r:
                    finish_reason = str(stop_r)

        return {
            "thinking_trace": thinking_trace,
            "plan_steps": plan_steps,
            "final_text": "\n\n".join(text_chunks).strip(),
            "usage": usage,
            "finish_reason": finish_reason,
        }

    def run_turn(
        self,
        request: HarnessRunRequest,
        *,
        bridge: Any = None,
        resolved_ontology: dict[str, Any] | None = None,
        parsed_slash: ParsedSlashCommand | None = None,
    ) -> HarnessRunResult:
        t0 = time.perf_counter()
        eff_bridge: UnifiedToolBridge = bridge or get_tool_bridge()
        sdk_installed, sdk_version, sdk_mod = _load_claude_sdk()
        creds = _resolve_anthropic_credentials(request.extra_env)
        eff_model = (request.model or creds["model"] or "claude-sonnet-4-5").strip()

        recorded_calls: list[dict[str, Any]] = []
        sdk_options = self.build_sdk_options(
            request,
            bridge=eff_bridge,
            resolved_ontology=resolved_ontology,
            parsed_slash=parsed_slash,
            record_sink=recorded_calls,
        )
        wire_artifacts = {
            "sdk_installed": sdk_installed,
            "sdk_version": sdk_version,
            "claude_agent_options": getattr(sdk_options, "serializable_config", {}),
        }

        if not sdk_installed or sdk_mod is None:
            raise RuntimeError(
                "ClaudeAgentSdkUnavailable: claude-agent-sdk package is not installed in Python environment."
            )

        if not creds["api_key"] and self._query_runner is None and self._transport is None:
            raise RuntimeError(
                "ClaudeAgentSdkCredentialsMissing: ANTHROPIC_API_KEY is not configured in environment or settings."
            )

        # Ensure persistent OmniMedia session
        existing = get_agent_session(request.session_id) if request.session_id else None
        if existing is None:
            created = create_agent_session(
                title=request.prompt[:32] or "Claude SDK 会话",
                mode="claude_agent_sdk",
                session_id=request.session_id,
            )
            eff_session_id = str(created["session_id"])
        else:
            eff_session_id = str(existing["session_id"])

        append_agent_message(
            session_id=eff_session_id,
            role="user",
            content=request.prompt,
            engine_mode=self.driver_id,
        )

        coro = self._execute_async_query(request.prompt, sdk_options, sdk_mod)
        try:
            asyncio.get_running_loop()
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                outcome = pool.submit(asyncio.run, coro).result(timeout=180)
        except RuntimeError:
            outcome = asyncio.run(coro)

        deliverables: list[dict[str, Any]] = []
        for tc in recorded_calls:
            deliverables.extend(tc.get("deliverables") or [])

        resolved_entities = list((resolved_ontology or {}).get("instances") or [])
        ui_effects = compute_harness_ui_effects(
            recorded_calls,
            deliverables=deliverables,
            ui_context=request.ui_context,
            resolved_entities=resolved_entities,
        )

        final_response = outcome["final_text"] or (
            f"已完成 Claude Agent SDK 执行（共调用 {len(recorded_calls)} 项进程内 MCP 工具）。"
        )

        append_agent_message(
            session_id=eff_session_id,
            role="assistant",
            content=final_response,
            engine_mode=self.driver_id,
            plan=outcome["plan_steps"],
            tool_traces=recorded_calls,
            deliverables=deliverables,
        )

        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return HarnessRunResult(
            ok=True,
            session_id=eff_session_id,
            requested_driver=request.driver_id,
            executed_driver=self.driver_id,
            fallback_used=False,
            fallback_reason="",
            provider="anthropic",
            model=eff_model,
            permission_mode=request.permission_mode,
            slash_command=parsed_slash.to_dict() if parsed_slash else None,
            finish_reason=outcome["finish_reason"],
            thinking_trace=outcome["thinking_trace"],
            plan_steps=outcome["plan_steps"],
            tool_calls=recorded_calls,
            resolved_entities=resolved_entities,
            ui_effects=ui_effects,
            final_response=final_response,
            usage=outcome["usage"],
            duration_ms=duration_ms,
            deliverables=deliverables,
            wire_artifacts=wire_artifacts,
        )
