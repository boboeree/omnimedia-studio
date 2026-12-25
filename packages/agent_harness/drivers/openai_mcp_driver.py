"""Universal OpenAI-Compatible + MCP Runtime Driver (``universal_openai_mcp``).

Vendor-neutral ``httpx`` multi-turn function-calling harness unified with ``UnifiedToolBridge``
supporting:
- OpenAI (``https://api.openai.com/v1``)
- Qwen / DashScope (``https://dashscope.aliyuncs.com/compatible-mode/v1``)
- GLM / Zhipu AI (``https://open.bigmodel.cn/api/paas/v4``)
- Kimi / Moonshot AI (``https://api.moonshot.cn/v1``)
- Google Gemini OpenAI-Compat (``https://generativelanguage.googleapis.com/v1beta/openai``)
- SiliconFlow (``https://api.siliconflow.cn/v1``)
- Local Ollama (``http://127.0.0.1:11434/v1`` — zero cloud API key required)
"""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any

import httpx

from packages.agent_runtime.session_service import (
    append_agent_message,
    create_agent_session,
    get_agent_session,
)
from packages.agent_runtime.storage import build_result_preview
from packages.core.database import get_setting

from ..protocol import (
    AgentHarnessDriver,
    HarnessRunRequest,
    HarnessRunResult,
    ParsedSlashCommand,
    normalize_permission_mode,
    strip_mcp_tool_prefix,
)
from ..tool_bridge import (
    UnifiedToolBridge,
    compute_harness_ui_effects,
    get_tool_bridge,
)

OPENAI_COMPAT_PROVIDERS: dict[str, dict[str, str]] = {
    "openai": {
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4.1-mini",
        "env_key": "OPENAI_API_KEY",
    },
    "openai_compatible": {
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini",
        "env_key": "OPENAI_API_KEY",
    },
    "qwen": {
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "default_model": "qwen-plus",
        "env_key": "DASHSCOPE_API_KEY",
    },
    "dashscope": {
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "default_model": "qwen-plus",
        "env_key": "DASHSCOPE_API_KEY",
    },
    "glm": {
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "default_model": "glm-4-plus",
        "env_key": "ZHIPUAI_API_KEY",
    },
    "zhipu": {
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "default_model": "glm-4-plus",
        "env_key": "ZHIPUAI_API_KEY",
    },
    "kimi": {
        "base_url": "https://api.moonshot.cn/v1",
        "default_model": "kimi-k2-0711-preview",
        "env_key": "MOONSHOT_API_KEY",
    },
    "moonshot": {
        "base_url": "https://api.moonshot.cn/v1",
        "default_model": "moonshot-v1-32k",
        "env_key": "MOONSHOT_API_KEY",
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "default_model": "gemini-2.5-flash",
        "env_key": "GEMINI_API_KEY",
    },
    "siliconflow": {
        "base_url": "https://api.siliconflow.cn/v1",
        "default_model": "Qwen/Qwen2.5-72B-Instruct",
        "env_key": "SILICONFLOW_API_KEY",
    },
    "ollama": {
        "base_url": "http://127.0.0.1:11434/v1",
        "default_model": "qwen2.5:14b",
        "env_key": "",
    },
}

_THINK_TAG_RE = re.compile(r"<think>(.*?)</think>", flags=re.DOTALL | re.IGNORECASE)


def _probe_local_ollama(base_url: str = "http://127.0.0.1:11434", timeout: float = 0.3) -> tuple[bool, list[str]]:
    """Fast non-blocking probe of local Ollama daemon."""
    root = base_url.rstrip("/")
    if root.endswith("/v1"):
        root = root[:-3]
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.get(f"{root}/api/tags")
            if resp.status_code == 200:
                body = resp.json()
                models = [
                    str(m.get("name") or "")
                    for m in (body.get("models") or [])
                    if isinstance(m, dict) and m.get("name")
                ]
                return True, models
    except Exception:
        pass
    return False, []


def _resolve_openai_compat_config(request: HarnessRunRequest | None = None) -> dict[str, Any]:
    extra = (request.extra_env if request else None) or {}
    req_provider = (request.provider if request and request.provider else "").strip().lower()
    setting_provider = (get_setting("llm_provider", "openai_compatible") or "openai_compatible").strip().lower()

    # Ignore anthropic/deepseek setting_provider when resolving OpenAI-compat defaults unless explicitly requested
    if req_provider:
        provider = req_provider
    elif setting_provider in OPENAI_COMPAT_PROVIDERS:
        provider = setting_provider
    else:
        # Auto-detect from environment keys
        if extra.get("OPENAI_API_KEY") or os.getenv("OPENAI_API_KEY"):
            provider = "openai"
        elif extra.get("DASHSCOPE_API_KEY") or os.getenv("DASHSCOPE_API_KEY"):
            provider = "qwen"
        elif extra.get("ZHIPUAI_API_KEY") or os.getenv("ZHIPUAI_API_KEY"):
            provider = "glm"
        elif extra.get("MOONSHOT_API_KEY") or os.getenv("MOONSHOT_API_KEY"):
            provider = "kimi"
        elif extra.get("GEMINI_API_KEY") or os.getenv("GEMINI_API_KEY"):
            provider = "gemini"
        else:
            provider = "openai_compatible"

    preset = OPENAI_COMPAT_PROVIDERS.get(provider, OPENAI_COMPAT_PROVIDERS["openai_compatible"])
    env_key_name = preset["env_key"]

    api_key = ""
    if env_key_name:
        api_key = (extra.get(env_key_name, "") or os.getenv(env_key_name, "")).strip()
    if not api_key:
        api_key = (
            extra.get("OPENAI_API_KEY", "")
            or extra.get("LLM_API_KEY", "")
            or os.getenv("OPENAI_API_KEY", "")
            or os.getenv("LLM_API_KEY", "")
            or get_setting("openai_api_key", "")
            or (
                get_setting("llm_api_key", "")
                if setting_provider not in ("anthropic", "claude", "deepseek")
                else ""
            )
        ).strip()

    base_url = (
        extra.get("OPENAI_BASE_URL", "")
        or extra.get("LLM_BASE_URL", "")
        or os.getenv("OPENAI_BASE_URL", "")
        or os.getenv("LLM_BASE_URL", "")
        or (get_setting("llm_base_url", "") if setting_provider == provider else "")
        or preset["base_url"]
    ).strip().rstrip("/")

    model = (
        (request.model if request and request.model else "")
        or extra.get("OPENAI_MODEL", "")
        or extra.get("LLM_MODEL", "")
        or os.getenv("OPENAI_MODEL", "")
        or os.getenv("LLM_MODEL", "")
        or (get_setting("llm_model", "") if setting_provider == provider else "")
        or preset["default_model"]
    ).strip()

    is_ollama = provider == "ollama" or "11434" in base_url
    ollama_live = False
    ollama_models: list[str] = []
    if is_ollama or not api_key:
        ollama_live, ollama_models = _probe_local_ollama(
            base_url if is_ollama else "http://127.0.0.1:11434"
        )
        if ollama_live and not api_key and not req_provider:
            provider = "ollama"
            base_url = "http://127.0.0.1:11434/v1"
            if not (request and request.model):
                model = ollama_models[0] if ollama_models else "qwen2.5:14b"
            is_ollama = True

    return {
        "provider": provider,
        "base_url": base_url,
        "model": model,
        "api_key": api_key,
        "is_ollama": is_ollama,
        "ollama_live": ollama_live,
        "ollama_models": ollama_models,
    }


def _build_openai_mcp_system_prompt(
    request: HarnessRunRequest,
    resolved_ontology: dict[str, Any] | None = None,
    parsed_slash: ParsedSlashCommand | None = None,
) -> str:
    lines = [
        "你是 OmniMedia Studio（声浪工坊）搭载 Universal OpenAI-Compatible + MCP Runtime 的全工作台直控智能体。",
        "平台全部 64+ 项原子工具均通过 UnifiedToolBridge 暴露为标准 Function-Calling 工具，支持并行 tool_calls。",
        "执行要求：",
        "1. 遇到任何创作、抓取、主题排版、时间轴剪辑、排期与系统管理指令，必须直接发起 tool_calls 真实执行。",
        "2. 若工具返回参数错误 (`INVALID_TOOL_ARGUMENTS`)，请依据 expected_schema 自纠重试。",
        f"3. 当前 PreToolUse 权限模式：`{request.permission_mode}`。",
    ]
    if parsed_slash is not None:
        if parsed_slash.command == "plan":
            lines.append("4. 当前处于 `/plan` 规划模式：仅调用只读工具并生成分步执行蓝图，禁止写操作。")
        elif parsed_slash.command == "goal":
            lines.append("4. 当前处于 `/goal` 自主战役模式：请连续编排并调用多步工具完成整套交付。")

    if request.ui_context:
        lines.append(f"\n活跃前端工作台上下文 (ui_context): {request.ui_context}")

    ont_md = str((resolved_ontology or {}).get("context_markdown") or "").strip()
    if ont_md:
        lines.append(f"\n已解析业务域实体实例 (@Entity:ID):\n{ont_md}")

    return "\n".join(lines)


class UniversalOpenAiMcpDriver(AgentHarnessDriver):
    """Vendor-neutral multi-turn tool-calling harness for OpenAI, Qwen, GLM, Kimi, Gemini, and Ollama."""

    driver_id = "universal_openai_mcp"
    display_name = "Universal OpenAI-Compatible + MCP Runtime"
    vendor = "OpenAI / Qwen / GLM / Kimi / Gemini / Ollama"
    architecture_paradigm = "Vendor-Neutral Chat Completions + Parallel MCP Tool Bridge + Local Ollama Support"
    capabilities = {
        "supports_thinking_trace": True,
        "supports_in_process_mcp": False,
        "supports_cordis_plugins": False,
        "supports_parallel_tool_calls": True,
        "supports_pre_tool_hooks": True,
        "supports_slash_commands": True,
        "supports_offline_execution": True,  # via local Ollama daemon
        "supports_subagents": False,
        "supports_argument_auto_repair": True,
        "wire_protocol": "openai_chat_completions_and_mcp_jsonrpc",
        "supported_providers": [
            "openai",
            "qwen",
            "glm",
            "kimi",
            "gemini",
            "siliconflow",
            "ollama",
        ],
    }

    def __init__(
        self,
        *,
        http_transport: httpx.BaseTransport | None = None,
        timeout: float = 60.0,
    ) -> None:
        self._http_transport = http_transport
        self._timeout = timeout

    def probe_health(self) -> dict[str, Any]:
        cfg = _resolve_openai_compat_config()
        has_key = bool(cfg["api_key"])
        ollama_ready = bool(cfg["ollama_live"])
        mock_ready = self._http_transport is not None
        ready_live = bool(has_key or ollama_ready or mock_ready)

        if ready_live:
            status = "ready"
            via = "local Ollama daemon" if (ollama_ready and not has_key) else f"{cfg['provider']} endpoint"
            reason = f"Universal OpenAI+MCP ready via {via} (model={cfg['model']})."
        else:
            status = "standby_missing_api_key"
            reason = (
                "OpenAI/Qwen/GLM/Kimi/Gemini/Ollama adapter ready; "
                "set OPENAI_API_KEY / LLM_API_KEY or start local Ollama (127.0.0.1:11434) for live calls."
            )

        return {
            "driver_id": self.driver_id,
            "available": True,
            "ready_for_live_execution": ready_live,
            "provider": cfg["provider"],
            "base_url": cfg["base_url"],
            "default_model": cfg["model"],
            "api_key_configured": has_key,
            "ollama_live": ollama_ready,
            "ollama_models": cfg["ollama_models"],
            "supported_providers": list(self.capabilities["supported_providers"]),
            "status": status,
            "reason": reason,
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
        cfg = _resolve_openai_compat_config(request)

        can_call = bool(cfg["api_key"]) or bool(cfg["ollama_live"]) or (self._http_transport is not None)
        if not can_call:
            raise RuntimeError(
                f"OpenAiMcpCredentialsMissing: No API key configured for provider '{cfg['provider']}' "
                "and local Ollama daemon (http://127.0.0.1:11434) is not reachable."
            )

        existing = get_agent_session(request.session_id) if request.session_id else None
        if existing is None:
            created = create_agent_session(
                title=request.prompt[:32] or "OpenAI+MCP 会话",
                mode="universal_openai_mcp",
                session_id=request.session_id,
            )
            eff_session_id = str(created["session_id"])
            prior_messages: list[dict[str, Any]] = []
        else:
            eff_session_id = str(existing["session_id"])
            prior_messages = list(existing.get("messages") or [])

        append_agent_message(
            session_id=eff_session_id,
            role="user",
            content=request.prompt,
            engine_mode=self.driver_id,
        )

        endpoint = cfg["base_url"]
        if not endpoint.endswith("/chat/completions"):
            endpoint = f"{endpoint}/chat/completions"

        tools_schema = eff_bridge.export_openai_function_tools(request.allowed_tools)
        sys_prompt = _build_openai_mcp_system_prompt(
            request,
            resolved_ontology=resolved_ontology,
            parsed_slash=parsed_slash,
        )

        messages: list[dict[str, Any]] = [{"role": "system", "content": sys_prompt}]
        for pm in prior_messages[-6:]:
            role = str(pm.get("role") or "")
            content = str(pm.get("content") or "")
            if role in ("user", "assistant") and content:
                messages.append({"role": role, "content": content[:2000]})
        messages.append({"role": "user", "content": request.prompt})

        headers = {"Content-Type": "application/json"}
        if cfg["api_key"]:
            headers["Authorization"] = f"Bearer {cfg['api_key']}"

        thinking_trace: list[str] = []
        plan_steps: list[dict[str, Any]] = []
        tool_calls_executed: list[dict[str, Any]] = []
        deliverables: list[dict[str, Any]] = []
        usage_totals = {
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "total_tokens": 0,
            "turns": 0,
        }
        final_response = ""
        finish_reason = "stop"
        eff_perm = normalize_permission_mode(request.permission_mode)

        client_kwargs: dict[str, Any] = {"timeout": self._timeout}
        if self._http_transport is not None:
            client_kwargs["transport"] = self._http_transport

        with httpx.Client(**client_kwargs) as client:
            for turn_idx in range(1, request.max_turns + 1):
                payload: dict[str, Any] = {
                    "model": cfg["model"],
                    "messages": messages,
                }
                if tools_schema:
                    payload["tools"] = tools_schema
                    payload["tool_choice"] = "auto"

                resp = client.post(endpoint, json=payload, headers=headers)
                if resp.status_code >= 400:
                    raise RuntimeError(
                        f"OpenAiMcpHttpError: HTTP {resp.status_code} from {endpoint}: {resp.text[:300]}"
                    )
                data = resp.json()
                usage_totals["turns"] += 1

                u = data.get("usage") if isinstance(data.get("usage"), dict) else {}
                usage_totals["prompt_tokens"] += int(u.get("prompt_tokens") or 0)
                usage_totals["completion_tokens"] += int(u.get("completion_tokens") or 0)
                usage_totals["total_tokens"] += int(u.get("total_tokens") or 0)

                choices = data.get("choices") if isinstance(data.get("choices"), list) else []
                if not choices:
                    raise RuntimeError("OpenAiMcpProtocolError: empty choices in /chat/completions response.")

                choice0 = choices[0] if isinstance(choices[0], dict) else {}
                finish_reason = str(choice0.get("finish_reason") or "stop")
                msg = choice0.get("message") if isinstance(choice0.get("message"), dict) else {}

                reasoning_text = str(msg.get("reasoning_content") or "").strip()
                if reasoning_text:
                    thinking_trace.append(reasoning_text)

                raw_content = str(msg.get("content") or "")
                if "<think>" in raw_content.lower():
                    for th in _THINK_TAG_RE.findall(raw_content):
                        if th.strip():
                            thinking_trace.append(th.strip())
                    cleaned_content = _THINK_TAG_RE.sub("", raw_content).strip()
                else:
                    cleaned_content = raw_content.strip()

                raw_tcalls = msg.get("tool_calls") if isinstance(msg.get("tool_calls"), list) else []
                if not raw_tcalls:
                    final_response = cleaned_content
                    break

                if cleaned_content:
                    thinking_trace.append(cleaned_content)
                else:
                    called_names = [
                        strip_mcp_tool_prefix(str(((tc or {}).get("function") or {}).get("name") or ""))
                        for tc in raw_tcalls
                        if isinstance(tc, dict)
                    ]
                    thinking_trace.append(
                        f"[Turn {turn_idx}] 规划并行工具调用 ({len(called_names)} 项): {', '.join(called_names)}"
                    )

                messages.append(
                    {
                        "role": "assistant",
                        "content": cleaned_content or None,
                        "tool_calls": raw_tcalls,
                    }
                )

                for tc_item in raw_tcalls:
                    if not isinstance(tc_item, dict):
                        continue
                    tc_id = str(tc_item.get("id") or f"oai_call_{len(tool_calls_executed) + 1}")
                    fn_obj = tc_item.get("function") if isinstance(tc_item.get("function"), dict) else {}
                    fn_name = strip_mcp_tool_prefix(str(fn_obj.get("name") or ""))
                    raw_fn_args = fn_obj.get("arguments", "{}")

                    bridged_res = eff_bridge.execute_bridged_tool(
                        fn_name,
                        raw_fn_args,
                        permission_mode=eff_perm,
                        session_id=eff_session_id,
                        ui_context=request.ui_context,
                        mode="universal_openai_mcp",
                    )

                    step_no = len(tool_calls_executed) + 1
                    plan_steps.append(
                        {
                            "step": step_no,
                            "turn": turn_idx,
                            "tool": fn_name,
                            "label": str(bridged_res.get("display_name") or fn_name),
                            "args": bridged_res.get("arguments") or {},
                            "repairs_applied": bridged_res.get("repairs_applied") or [],
                        }
                    )

                    step_deliv = list(bridged_res.get("deliverables") or [])
                    deliverables.extend(step_deliv)

                    trace_record = {
                        "step": step_no,
                        "turn": turn_idx,
                        "tool_call_id": tc_id,
                        "tool_name": fn_name,
                        "mcp_tool_name": bridged_res.get("mcp_tool_name", f"mcp__omnimedia__{fn_name}"),
                        "display_name": bridged_res.get("display_name", fn_name),
                        "traditional_view": bridged_res.get("traditional_view", ""),
                        "traditional_api": bridged_res.get("traditional_api", ""),
                        "ok": bool(bridged_res.get("ok")),
                        "blocked": bool(bridged_res.get("blocked")),
                        "permission_denied": bool(bridged_res.get("permission_denied")),
                        "self_correction_error": bool(bridged_res.get("self_correction_error")),
                        "mutability": bridged_res.get("mutability", ""),
                        "repairs_applied": list(bridged_res.get("repairs_applied") or []),
                        "duration_ms": bridged_res.get("duration_ms", 0.0),
                        "arguments": bridged_res.get("arguments", {}),
                        "deliverables": step_deliv,
                        "error": bridged_res.get("error", ""),
                        "explanation": bridged_res.get("explanation"),
                        "result": bridged_res.get("result"),
                    }
                    tool_calls_executed.append(trace_record)

                    obs_payload = (
                        bridged_res.get("result")
                        if (bridged_res.get("blocked") or bridged_res.get("self_correction_error"))
                        else build_result_preview(bridged_res.get("result"))
                    )
                    obs_json = json.dumps(obs_payload, ensure_ascii=False)

                    append_agent_message(
                        session_id=eff_session_id,
                        role="tool",
                        content=obs_json,
                        engine_mode=self.driver_id,
                        deliverables=step_deliv,
                        tool_call_id=tc_id,
                        tool_name=fn_name,
                    )

                    messages.append(
                        {
                            "role": "tool",
                            "tool_call_id": tc_id,
                            "name": fn_name,
                            "content": obs_json,
                        }
                    )
            else:
                finish_reason = "max_turns"

        if not final_response:
            ok_cnt = sum(1 for t in tool_calls_executed if t.get("ok"))
            blocked_cnt = sum(1 for t in tool_calls_executed if t.get("blocked"))
            if blocked_cnt and not ok_cnt:
                final_response = (
                    f"OpenAI+MCP 权限护栏报告：当前处于 `{eff_perm}` 模式，"
                    f"PreToolUse 已拦截 {blocked_cnt} 项写操作工具。"
                )
            else:
                final_response = (
                    f"Universal OpenAI+MCP 执行完成：调用 {ok_cnt} 项原子工具，产出 {len(deliverables)} 项成果。"
                )

        resolved_entities = list((resolved_ontology or {}).get("instances") or [])
        ui_effects = compute_harness_ui_effects(
            tool_calls_executed,
            deliverables=deliverables,
            ui_context=request.ui_context,
            resolved_entities=resolved_entities,
        )

        append_agent_message(
            session_id=eff_session_id,
            role="assistant",
            content=final_response,
            engine_mode=self.driver_id,
            plan=plan_steps,
            tool_traces=tool_calls_executed,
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
            provider=cfg["provider"],
            model=cfg["model"],
            permission_mode=eff_perm,
            slash_command=parsed_slash.to_dict() if parsed_slash else None,
            finish_reason=finish_reason,
            thinking_trace=thinking_trace,
            plan_steps=plan_steps,
            tool_calls=tool_calls_executed,
            resolved_entities=resolved_entities,
            ui_effects=ui_effects,
            final_response=final_response,
            usage=usage_totals,
            duration_ms=duration_ms,
            deliverables=deliverables,
            wire_artifacts={
                "endpoint": endpoint,
                "provider": cfg["provider"],
                "tool_schema_count": len(tools_schema),
                "mcp_rpc_endpoint": "/api/harness/mcp",
            },
        )
