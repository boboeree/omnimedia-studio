"""DeepSeek Harness Driver (``deepseek-harness`` / ``dsh`` Cordis DI + V4/R1 Thinking-Mode Tool Loop).

Supports two complementary execution sub-modes aligned with DeepSeek's open-source ``deepseek-harness`` architecture:
1. **Cordis CLI / Python SDK Subprocess Mode** (``dsh --profile sdk`` with isolated ``data/dsh_home`` and generated ``cordis.patch.yml`` mounting ``@deepseek-ai/dsh-mcp-client`` -> ``mcp__omnimedia__*``) when ``deepseek_harness`` or ``dsh`` binary is installed.
2. **Native DeepSeek V4 / R1 Thinking-Mode HTTP Tool-Calling Loop** (``https://api.deepseek.com/v1/chat/completions`` or custom ``DEEPSEEK_BASE_URL``), capturing ``reasoning_content`` into ``thinking_trace``, executing parallel ``tool_calls`` through ``UnifiedToolBridge`` with JSON argument auto-repair and self-correction, and feeding back ``role: "tool"`` observations up to ``max_turns``.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

import httpx

from packages.agent_runtime.session_service import (
    append_agent_message,
    create_agent_session,
    get_agent_session,
)
from packages.agent_runtime.storage import build_result_preview
from packages.core.config import DATA_DIR
from packages.core.database import get_setting

from ..protocol import (
    AgentHarnessDriver,
    HarnessRunRequest,
    HarnessRunResult,
    ParsedSlashCommand,
    normalize_permission_mode,
    normalize_reasoning_effort,
    strip_mcp_tool_prefix,
)
from ..tool_bridge import (
    UnifiedToolBridge,
    compute_harness_ui_effects,
    get_tool_bridge,
)

DSH_HOME_DIR = DATA_DIR / "dsh_home"
_THINK_TAG_RE = re.compile(r"<think>(.*?)</think>", flags=re.DOTALL | re.IGNORECASE)


def _probe_deepseek_harness_pkg() -> tuple[bool, str]:
    """Detect optional ``deepseek_harness`` Python package or ``dsh`` CLI binary."""
    pkg_found = False
    try:
        import deepseek_harness  # type: ignore[import-not-found]  # noqa: F401

        pkg_found = True
    except Exception:
        pkg_found = False

    dsh_bin = shutil.which("dsh") or ""
    return pkg_found, dsh_bin


def _resolve_deepseek_credentials(
    request: HarnessRunRequest | None = None,
) -> dict[str, str]:
    extra = (request.extra_env if request else None) or {}
    api_key = (
        extra.get("DEEPSEEK_API_KEY", "")
        or os.getenv("DEEPSEEK_API_KEY", "")
        or get_setting("deepseek_api_key", "")
    ).strip()

    llm_provider = (get_setting("llm_provider", "") or "").strip().lower()
    if not api_key and llm_provider == "deepseek":
        api_key = (get_setting("llm_api_key", "") or "").strip()

    base_url = (
        extra.get("DEEPSEEK_BASE_URL", "")
        or os.getenv("DEEPSEEK_BASE_URL", "")
        or get_setting("deepseek_base_url", "")
    ).strip()
    if not base_url:
        if llm_provider == "deepseek" and get_setting("llm_base_url", "").strip():
            base_url = get_setting("llm_base_url", "").strip()
        else:
            base_url = "https://api.deepseek.com/v1"

    effort = normalize_reasoning_effort(request.reasoning_effort if request else "high")
    default_model = "deepseek-reasoner" if effort in ("high", "max") else "deepseek-chat"
    eff_model = (
        (request.model if request and request.model else "")
        or extra.get("DEEPSEEK_MODEL", "")
        or os.getenv("DEEPSEEK_MODEL", "")
        or get_setting("deepseek_model", "")
        or default_model
    ).strip()

    return {
        "api_key": api_key,
        "base_url": base_url.rstrip("/"),
        "model": eff_model,
    }


def _extract_inline_think(content: str) -> tuple[list[str], str]:
    """Split optional ``<think>...</think>`` tags out of content when returned by distilled R1 endpoints."""
    if not content or "<think>" not in content.lower():
        return [], content
    traces = [m.strip() for m in _THINK_TAG_RE.findall(content) if m.strip()]
    cleaned = _THINK_TAG_RE.sub("", content).strip()
    return traces, cleaned


def _build_deepseek_system_prompt(
    request: HarnessRunRequest,
    resolved_ontology: dict[str, Any] | None = None,
    parsed_slash: ParsedSlashCommand | None = None,
) -> str:
    lines = [
        "你是 OmniMedia Studio（声浪工坊）搭载 DeepSeek Harness (`dsh` Cordis Everything-is-a-Plugin + Thinking-Mode Tool Loop) 的全媒体创作智能体。",
        "你已连接平台全部 64+ 项原子工具与 6 大业务域 / 16 核心实体本体实例。",
        "核心执行契约：",
        "1. 在思考链中先推演所需调用的原子工具与实体主键参数，再发出严格符合 JSON Schema 的 tool_calls。",
        "2. 若工具返回参数校验提示 (`INVALID_TOOL_ARGUMENTS`) 或权限拦截 (`PERMISSION_MODE_BLOCKED`)，请根据返回提示立即修正参数或向用户汇报原因。",
        f"3. 当前 PreToolUse 权限模式：`{request.permission_mode}`；推理档位：`{request.reasoning_effort}`。",
    ]
    if parsed_slash is not None:
        if parsed_slash.command == "plan":
            lines.append("4. 当前处于 `/plan` 规划模式：仅调用只读查询工具，最终输出分步执行计划，不执行写操作。")
        elif parsed_slash.command == "goal":
            lines.append("4. 当前处于 `/goal` 长程目标战役模式：请多步连续调用工具直至完成整套跨工坊交付。")

    if request.ui_context:
        lines.append(f"\n前端实时工作台上下文 (ui_context): {request.ui_context}")

    ont_md = str((resolved_ontology or {}).get("context_markdown") or "").strip()
    if ont_md:
        lines.append(f"\n已解析业务域实体实例快照 (@Entity:ID):\n{ont_md}")

    return "\n".join(lines)


class DeepSeekHarnessDriver(AgentHarnessDriver):
    """Pluggable DeepSeek Harness driver supporting ``dsh`` Cordis DI & DeepSeek V4/R1 Thinking-Mode HTTP loop."""

    driver_id = "deepseek_harness"
    display_name = "DeepSeek Harness (dsh Cordis + V4/R1 Thinking Loop)"
    vendor = "DeepSeek"
    architecture_paradigm = "Cordis Everything-is-a-Plugin DI (cordis.patch.yml) + Native reasoning_content Tool Loop"
    capabilities = {
        "supports_thinking_trace": True,
        "supports_in_process_mcp": False,
        "supports_cordis_plugins": True,
        "supports_parallel_tool_calls": True,
        "supports_pre_tool_hooks": True,
        "supports_slash_commands": True,
        "supports_offline_execution": False,
        "supports_subagents": True,
        "supports_argument_auto_repair": True,
        "wire_protocol": "deepseek_cordis_mcp_and_thinking_http",
        "supported_models": [
            "deepseek-reasoner",
            "deepseek-chat",
            "deepseek-v4",
        ],
    }

    def __init__(
        self,
        *,
        http_transport: httpx.BaseTransport | None = None,
        dsh_home_dir: Path | str | None = None,
        mcp_http_url: str = "http://127.0.0.1:8788/api/harness/mcp",
        timeout: float = 60.0,
    ) -> None:
        self._http_transport = http_transport
        self._dsh_home_dir = Path(dsh_home_dir) if dsh_home_dir else DSH_HOME_DIR
        self._mcp_http_url = mcp_http_url
        self._timeout = timeout

    def probe_health(self) -> dict[str, Any]:
        pkg_found, dsh_bin = _probe_deepseek_harness_pkg()
        creds = _resolve_deepseek_credentials()
        key_present = bool(creds["api_key"])
        has_mock_transport = self._http_transport is not None

        ready_live = bool(key_present or pkg_found or bool(dsh_bin) or has_mock_transport)
        if pkg_found or dsh_bin:
            sub_mode = "dsh_cordis_subprocess"
        else:
            sub_mode = "deepseek_thinking_http_loop"

        if ready_live:
            status = "ready"
            reason = f"DeepSeek Harness ready via {sub_mode} (model={creds['model']})."
        else:
            status = "standby_missing_api_key"
            reason = (
                "Cordis patch generator & Thinking-Mode HTTP loop ready; "
                "set DEEPSEEK_API_KEY (or install `dsh` CLI) to activate live DeepSeek execution."
            )

        return {
            "driver_id": self.driver_id,
            "available": True,
            "ready_for_live_execution": ready_live,
            "deepseek_harness_pkg_installed": pkg_found,
            "dsh_binary_path": dsh_bin,
            "api_key_configured": key_present,
            "execution_sub_mode": sub_mode,
            "base_url": creds["base_url"],
            "default_model": creds["model"],
            "dsh_home_dir": str(self._dsh_home_dir),
            "supported_models": list(self.capabilities["supported_models"]),
            "status": status,
            "reason": reason,
        }

    def prepare_dsh_workspace(
        self,
        request: HarnessRunRequest | None = None,
        *,
        bridge: UnifiedToolBridge | None = None,
    ) -> dict[str, Any]:
        """Generate isolated ``data/dsh_home/cordis.patch.yml`` mounting OmniMedia's MCP tool server."""
        req = request or HarnessRunRequest(prompt="prepare cordis workspace")
        eff_bridge = bridge or get_tool_bridge()
        creds = _resolve_deepseek_credentials(req)

        bundle = eff_bridge.export_deepseek_cordis_bundle(
            mcp_http_url=self._mcp_http_url,
            permission_mode=req.permission_mode,
            reasoning_effort=req.reasoning_effort,
            model=creds["model"],
            allowed_tools=req.allowed_tools,
        )

        self._dsh_home_dir.mkdir(parents=True, exist_ok=True)
        patch_path = self._dsh_home_dir / "cordis.patch.yml"
        patch_path.write_text(bundle["cordis_patch_yaml"], encoding="utf-8")

        return {
            **bundle,
            "dsh_home_dir": str(self._dsh_home_dir),
            "cordis_patch_path": str(patch_path),
        }

    def _try_dsh_cli_subprocess(
        self,
        dsh_bin: str,
        prompt: str,
        patch_path: Path,
        creds: dict[str, str],
    ) -> dict[str, Any] | None:
        """Execute ``dsh --profile sdk`` subprocess when binary + API key are present."""
        if not dsh_bin or not creds["api_key"] or self._http_transport is not None:
            return None
        env = dict(os.environ)
        env["DSH_HOME"] = str(self._dsh_home_dir)
        env["DEEPSEEK_API_KEY"] = creds["api_key"]
        if creds["base_url"]:
            env["DEEPSEEK_BASE_URL"] = creds["base_url"]

        cmd = [
            dsh_bin,
            "--profile",
            "sdk",
            "--patch",
            str(patch_path),
            "--output-format",
            "json",
            prompt,
        ]
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=self._timeout,
                env=env,
                check=False,
            )
            if proc.returncode != 0 or not proc.stdout.strip():
                return None
            parsed = json.loads(proc.stdout.strip().splitlines()[-1])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            return None
        return None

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
        creds = _resolve_deepseek_credentials(request)
        pkg_found, dsh_bin = _probe_deepseek_harness_pkg()

        dsh_workspace = self.prepare_dsh_workspace(request, bridge=eff_bridge)
        patch_path = Path(dsh_workspace["cordis_patch_path"])

        if not creds["api_key"] and self._http_transport is None:
            raise RuntimeError(
                "DeepSeekCredentialsMissing: DEEPSEEK_API_KEY is not configured in environment or settings."
            )

        # Ensure persistent session
        existing = get_agent_session(request.session_id) if request.session_id else None
        if existing is None:
            created = create_agent_session(
                title=request.prompt[:32] or "DeepSeek Harness 会话",
                mode="deepseek_harness",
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

        # Sub-mode 1: Optional dsh CLI subprocess if installed and no injected HTTP transport
        cli_out = self._try_dsh_cli_subprocess(dsh_bin, request.prompt, patch_path, creds)
        if cli_out is not None:
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            final_txt = str(cli_out.get("final_response") or cli_out.get("output") or "")
            t_trace = list(cli_out.get("thinking_trace") or [])
            t_calls = list(cli_out.get("tool_calls") or [])
            resolved_entities = list((resolved_ontology or {}).get("instances") or [])
            ui_effects = compute_harness_ui_effects(
                t_calls,
                ui_context=request.ui_context,
                resolved_entities=resolved_entities,
            )
            append_agent_message(
                session_id=eff_session_id,
                role="assistant",
                content=final_txt,
                engine_mode=self.driver_id,
                tool_traces=t_calls,
            )
            return HarnessRunResult(
                ok=True,
                session_id=eff_session_id,
                requested_driver=request.driver_id,
                executed_driver=self.driver_id,
                provider="deepseek",
                model=creds["model"],
                permission_mode=request.permission_mode,
                slash_command=parsed_slash.to_dict() if parsed_slash else None,
                finish_reason="stop",
                thinking_trace=t_trace,
                plan_steps=[],
                tool_calls=t_calls,
                resolved_entities=resolved_entities,
                ui_effects=ui_effects,
                final_response=final_txt,
                usage=dict(cli_out.get("usage") or {}),
                duration_ms=duration_ms,
                wire_artifacts={
                    "sub_mode": "dsh_cordis_subprocess",
                    "cordis_patch_path": str(patch_path),
                    "cordis_patch_yaml": dsh_workspace["cordis_patch_yaml"],
                },
            )

        # Sub-mode 2: Native DeepSeek V4 / R1 Thinking-Mode HTTP Tool-Calling Loop
        endpoint = creds["base_url"]
        if not endpoint.endswith("/chat/completions"):
            endpoint = f"{endpoint}/chat/completions"

        strict_tools = dsh_workspace["strict_tools"]
        sys_prompt = _build_deepseek_system_prompt(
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
        if creds["api_key"]:
            headers["Authorization"] = f"Bearer {creds['api_key']}"

        thinking_trace: list[str] = []
        plan_steps: list[dict[str, Any]] = []
        tool_calls_executed: list[dict[str, Any]] = []
        deliverables: list[dict[str, Any]] = []
        usage_totals = {
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "reasoning_tokens": 0,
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
                    "model": creds["model"],
                    "messages": messages,
                }
                if strict_tools:
                    payload["tools"] = strict_tools
                    payload["tool_choice"] = "auto"

                resp = client.post(endpoint, json=payload, headers=headers)
                if resp.status_code >= 400:
                    raise RuntimeError(
                        f"DeepSeekHttpError: HTTP {resp.status_code} from {endpoint}: {resp.text[:300]}"
                    )
                data = resp.json()
                usage_totals["turns"] += 1

                u = data.get("usage") if isinstance(data.get("usage"), dict) else {}
                usage_totals["prompt_tokens"] += int(u.get("prompt_tokens") or 0)
                usage_totals["completion_tokens"] += int(u.get("completion_tokens") or 0)
                usage_totals["total_tokens"] += int(u.get("total_tokens") or 0)
                comp_details = u.get("completion_tokens_details") if isinstance(u.get("completion_tokens_details"), dict) else {}
                usage_totals["reasoning_tokens"] += int(
                    comp_details.get("reasoning_tokens") or u.get("reasoning_tokens") or 0
                )

                choices = data.get("choices") if isinstance(data.get("choices"), list) else []
                if not choices:
                    raise RuntimeError("DeepSeekProtocolError: empty choices in /chat/completions response.")

                choice0 = choices[0] if isinstance(choices[0], dict) else {}
                finish_reason = str(choice0.get("finish_reason") or "stop")
                msg = choice0.get("message") if isinstance(choice0.get("message"), dict) else {}

                reasoning_text = str(msg.get("reasoning_content") or "").strip()
                if reasoning_text:
                    thinking_trace.append(reasoning_text)

                raw_content = str(msg.get("content") or "")
                inline_thinks, cleaned_content = _extract_inline_think(raw_content)
                for ith in inline_thinks:
                    thinking_trace.append(ith)

                raw_tcalls = msg.get("tool_calls") if isinstance(msg.get("tool_calls"), list) else []
                if not raw_tcalls:
                    final_response = cleaned_content.strip()
                    break

                # Append assistant message preserving reasoning_content for DeepSeek V4/R1 multi-turn tool continuity
                assistant_turn_msg: dict[str, Any] = {
                    "role": "assistant",
                    "content": cleaned_content or "",
                    "tool_calls": raw_tcalls,
                }
                if reasoning_text:
                    assistant_turn_msg["reasoning_content"] = reasoning_text
                messages.append(assistant_turn_msg)

                for tc_item in raw_tcalls:
                    if not isinstance(tc_item, dict):
                        continue
                    tc_id = str(tc_item.get("id") or f"dsh_call_{len(tool_calls_executed) + 1}")
                    fn_obj = tc_item.get("function") if isinstance(tc_item.get("function"), dict) else {}
                    fn_name = strip_mcp_tool_prefix(str(fn_obj.get("name") or ""))
                    raw_fn_args = fn_obj.get("arguments", "{}")

                    bridged_res = eff_bridge.execute_bridged_tool(
                        fn_name,
                        raw_fn_args,
                        permission_mode=eff_perm,
                        session_id=eff_session_id,
                        ui_context=request.ui_context,
                        mode="deepseek_harness",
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
            blocked_cnt = sum(1 for t in tool_calls_executed if t.get("blocked"))
            ok_cnt = sum(1 for t in tool_calls_executed if t.get("ok"))
            if blocked_cnt and not ok_cnt:
                final_response = (
                    f"DeepSeek Harness 护栏报告：当前处于 `{eff_perm}` 权限模式，"
                    f"已通过 PreToolUse 拦截 {blocked_cnt} 项写操作工具调用。"
                )
            else:
                final_response = (
                    f"DeepSeek Harness 执行完毕：共完成 {ok_cnt} 项原子工具调用，产出 {len(deliverables)} 项交付资产。"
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
            provider="deepseek",
            model=creds["model"],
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
                "sub_mode": "deepseek_thinking_http_loop",
                "dsh_home_dir": str(self._dsh_home_dir),
                "cordis_patch_path": str(patch_path),
                "cordis_patch_yaml": dsh_workspace["cordis_patch_yaml"],
                "strict_tool_count": len(strict_tools),
                "deepseek_harness_pkg_installed": pkg_found,
                "dsh_binary_path": dsh_bin,
            },
        )
