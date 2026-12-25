"""Universal Agent Harness Router, SQLite configuration persistence, ``auto`` priority selector, and seamless fallback."""

from __future__ import annotations

import json
import sqlite3
import time
from typing import Any

from packages.agent_runtime.session_service import (
    append_agent_message,
    create_agent_session,
    get_agent_session,
)
from packages.core.database import get_conn, utc_now

from .drivers import (
    ClaudeAgentSdkDriver,
    DeepSeekHarnessDriver,
    LocalDeterministicHarnessDriver,
    UniversalOpenAiMcpDriver,
)
from .protocol import (
    CONCRETE_DRIVER_IDS,
    HARNESS_DRIVER_IDS,
    HARNESS_PERMISSION_MODES,
    REASONING_EFFORT_LEVELS,
    AgentHarnessDriver,
    HarnessRunRequest,
    HarnessRunResult,
    ParsedSlashCommand,
    list_slash_command_specs,
    normalize_driver_id,
    normalize_permission_mode,
    normalize_reasoning_effort,
    parse_slash_command,
)
from .tool_bridge import (
    MCP_PROTOCOL_VERSION,
    OMNIMEDIA_MCP_SERVER_NAME,
    OMNIMEDIA_MCP_SERVER_VERSION,
    UnifiedToolBridge,
    get_tool_bridge,
)

SETTING_HARNESS_DRIVER = "agent_harness_driver"
SETTING_HARNESS_PERMISSION = "agent_harness_permission_mode"
SETTING_HARNESS_EFFORT = "agent_harness_reasoning_effort"
SETTING_HARNESS_PROVIDER = "agent_harness_provider"
SETTING_HARNESS_MODEL = "agent_harness_model"

PERMISSION_MODE_CATALOG: list[dict[str, Any]] = [
    {
        "mode": "read_only",
        "label": "只读检视与规划 (read_only)",
        "claude_sdk_equivalent": "plan",
        "deepseek_dsh_equivalent": "readonly",
        "description": "PreToolUse Hook 强制拦截所有数据库写入、主题修改、视频渲染与外部发布工具，仅放行查询、探针与架构规划。",
    },
    {
        "mode": "workspace_write",
        "label": "本地工作台读写 (workspace_write)",
        "claude_sdk_equivalent": "acceptEdits",
        "deepseek_dsh_equivalent": "workspace_write",
        "description": "允许全部本地 SQLite 创作、排版、剪辑、图表与排期写入，拦截真实外部平台账号直发推送。",
    },
    {
        "mode": "auto_approve",
        "label": "全自动直控放行 (auto_approve)",
        "claude_sdk_equivalent": "bypassPermissions",
        "deepseek_dsh_equivalent": "auto_approve",
        "description": "全量放行平台 64+ 项原子工具与 1+6 超级总控战役执行，实现人工 ↔ AI 1:1 零阻碍协同。",
    },
]

HARNESS_COMPARISON_MATRIX: list[dict[str, Any]] = [
    {
        "dimension": "核心设计哲学",
        "claude_agent_sdk": "Official SDK + In-Process MCP Server + HookMatcher 护栏",
        "deepseek_harness": "Cordis 万物皆插件 DI (`cordis.patch.yml`) + V4/R1 原生思考工具环",
        "universal_openai_mcp": "厂商中立 Chat Completions + 并行 Function-Calling + MCP JSON-RPC",
        "local_deterministic": "零密钥确定性意图 DAG + 1+6 总控编排 + 业务本体 `@Entity:ID` 直绑",
    },
    {
        "dimension": "工具桥接协议 (UnifiedToolBridge)",
        "claude_agent_sdk": "`@tool` + `create_sdk_mcp_server('omnimedia')` -> `mcp__omnimedia__*`",
        "deepseek_harness": "`@deepseek-ai/dsh-mcp-client` 挂载 + `strict: true` JSON Schema",
        "universal_openai_mcp": "OpenAI `tools` JSON Schema + `/api/harness/mcp` (`2024-11-05`)",
        "local_deterministic": "进程内 Python `invoke_tool_direct` + JSON Schema 参数强校验自修复",
    },
    {
        "dimension": "思考链机制 (Thinking Trace)",
        "claude_agent_sdk": "`ThinkingBlock` + `effort` (`low`..`max`) 预算映射",
        "deepseek_harness": "多轮保留 `reasoning_content` / `<think>` 思考链 + 工具参数自纠",
        "universal_openai_mcp": "兼容 `reasoning_content` / `<think>` 与多步并行规划轨迹",
        "local_deterministic": "本体解析 → 意图拆解 → 逐步工具耗时与产出可审计思考链",
    },
    {
        "dimension": "权限护栏钩子 (PreToolUse)",
        "claude_agent_sdk": "`ClaudeAgentOptions.hooks['PreToolUse']` + `UnifiedToolBridge` 双重拦截",
        "deepseek_harness": "`@deepseek-ai/dsh-permission-guard` + `UnifiedToolBridge` 拦截",
        "universal_openai_mcp": "`UnifiedToolBridge.execute_bridged_tool` PreToolUse 强拦截",
        "local_deterministic": "`UnifiedToolBridge.execute_bridged_tool` PreToolUse 强拦截",
    },
    {
        "dimension": "无云端 Key 离线可用性",
        "claude_agent_sdk": "需 `ANTHROPIC_API_KEY`（缺失时自动无损回退 `local_deterministic`）",
        "deepseek_harness": "需 `DEEPSEEK_API_KEY`（缺失时自动无损回退 `local_deterministic`）",
        "universal_openai_mcp": "支持本地 **Ollama (`127.0.0.1:11434`)** 零云端 Key 离线推理",
        "local_deterministic": "**100% 零外部依赖离线直跑**（全量落库、渲染图表与剪辑工程）",
    },
]


def _read_settings_map(keys: tuple[str, ...]) -> dict[str, str]:
    out: dict[str, str] = {}
    try:
        with get_conn() as conn:
            placeholders = ",".join("?" for _ in keys)
            rows = conn.execute(
                f"SELECT key, value FROM settings WHERE key IN ({placeholders})",
                keys,
            ).fetchall()
            for r in rows:
                if r["value"] is not None:
                    out[str(r["key"])] = str(r["value"])
    except sqlite3.OperationalError:
        pass
    return out


def _write_settings_map(updates: dict[str, str]) -> None:
    now = utc_now()
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT DEFAULT '',
                updated_at TEXT DEFAULT ''
            )
            """
        )
        for k, v in updates.items():
            conn.execute(
                """
                INSERT INTO settings (key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (str(k), str(v), now),
            )
        conn.commit()


def get_persisted_harness_config() -> dict[str, str]:
    """Read active default Universal Agent Harness configuration from SQLite ``settings``."""
    stored = _read_settings_map(
        (
            SETTING_HARNESS_DRIVER,
            SETTING_HARNESS_PERMISSION,
            SETTING_HARNESS_EFFORT,
            SETTING_HARNESS_PROVIDER,
            SETTING_HARNESS_MODEL,
        )
    )
    return {
        "driver_id": normalize_driver_id(stored.get(SETTING_HARNESS_DRIVER), default="auto"),
        "permission_mode": normalize_permission_mode(stored.get(SETTING_HARNESS_PERMISSION), default="auto_approve"),
        "reasoning_effort": normalize_reasoning_effort(stored.get(SETTING_HARNESS_EFFORT), default="medium"),
        "provider": str(stored.get(SETTING_HARNESS_PROVIDER) or "").strip(),
        "model": str(stored.get(SETTING_HARNESS_MODEL) or "").strip(),
    }


def save_persisted_harness_config(
    *,
    driver_id: str | None = None,
    permission_mode: str | None = None,
    reasoning_effort: str | None = None,
    provider: str | None = None,
    model: str | None = None,
) -> dict[str, str]:
    """Persist default Universal Agent Harness driver, permission mode, and reasoning effort in SQLite ``settings``."""
    updates: dict[str, str] = {}
    if driver_id is not None:
        updates[SETTING_HARNESS_DRIVER] = normalize_driver_id(driver_id, default="auto")
    if permission_mode is not None:
        updates[SETTING_HARNESS_PERMISSION] = normalize_permission_mode(permission_mode, default="auto_approve")
    if reasoning_effort is not None:
        updates[SETTING_HARNESS_EFFORT] = normalize_reasoning_effort(reasoning_effort, default="medium")
    if provider is not None:
        updates[SETTING_HARNESS_PROVIDER] = str(provider).strip()
    if model is not None:
        updates[SETTING_HARNESS_MODEL] = str(model).strip()

    if updates:
        _write_settings_map(updates)
    return get_persisted_harness_config()


def resolve_ontology_context_lazy(
    prompt_text: str = "",
    entity_refs: list[str] | None = None,
    active_view: str = "",
) -> dict[str, Any]:
    """Lazily resolve ``@Entity:ID`` / ``@Entity:latest`` mentions via ``packages.domain_ontology.facade``."""
    try:
        from packages.domain_ontology.facade import resolve_entity_mentions  # type: ignore[import-not-found]

        resolved = resolve_entity_mentions(
            prompt_text=prompt_text,
            explicit_refs=entity_refs,
            active_view=active_view,
        )
        if isinstance(resolved, dict):
            return {
                "mentions": list(resolved.get("mentions") or []),
                "instances": list(resolved.get("instances") or []),
                "context_markdown": str(resolved.get("context_markdown") or ""),
            }
    except Exception:
        pass
    return {"mentions": [], "instances": [], "context_markdown": ""}


class UniversalHarnessRouter:
    """Central orchestrator routing turns across Claude SDK, DeepSeek dsh, OpenAI+MCP, and Local Deterministic."""

    def __init__(
        self,
        *,
        bridge: UnifiedToolBridge | None = None,
        drivers: dict[str, AgentHarnessDriver] | None = None,
    ) -> None:
        self.bridge: UnifiedToolBridge = bridge or get_tool_bridge()
        if drivers is not None:
            self._drivers: dict[str, AgentHarnessDriver] = dict(drivers)
        else:
            self._drivers = {
                "claude_agent_sdk": ClaudeAgentSdkDriver(),
                "deepseek_harness": DeepSeekHarnessDriver(),
                "universal_openai_mcp": UniversalOpenAiMcpDriver(),
                "local_deterministic": LocalDeterministicHarnessDriver(),
            }

    def get_driver(self, driver_id: str) -> AgentHarnessDriver:
        norm = normalize_driver_id(driver_id, default="local_deterministic")
        if norm == "auto":
            norm = self.select_auto_driver_id()
        return self._drivers.get(norm) or self._drivers["local_deterministic"]

    def register_driver(self, driver: AgentHarnessDriver) -> None:
        self._drivers[driver.driver_id] = driver

    def list_drivers(self) -> list[dict[str, Any]]:
        persisted = get_persisted_harness_config()
        auto_selected = self.select_auto_driver_id()
        items: list[dict[str, Any]] = []
        for drv_id in CONCRETE_DRIVER_IDS:
            drv = self._drivers.get(drv_id)
            if drv is None:
                continue
            desc = drv.describe()
            desc["is_configured_default"] = persisted["driver_id"] == drv_id
            desc["is_auto_selected"] = auto_selected == drv_id
            items.append(desc)
        return items

    def select_auto_driver_id(self) -> str:
        """Select optimal live driver in ``auto`` mode: Claude SDK -> DeepSeek dsh -> OpenAI/Ollama -> Local."""
        priority = (
            "claude_agent_sdk",
            "deepseek_harness",
            "universal_openai_mcp",
        )
        for candidate_id in priority:
            drv = self._drivers.get(candidate_id)
            if drv is None:
                continue
            health = drv.probe_health()
            if health.get("ready_for_live_execution"):
                return candidate_id
        return "local_deterministic"

    def _collect_fallback_wire_artifacts(
        self,
        failed_driver_id: str,
        request: HarnessRunRequest,
        resolved_ontology: dict[str, Any],
        parsed_slash: ParsedSlashCommand | None,
    ) -> dict[str, Any]:
        """Preserve full SDK wire artifacts even when falling back offline due to missing cloud credentials."""
        artifacts: dict[str, Any] = {"attempted_driver": failed_driver_id}
        drv = self._drivers.get(failed_driver_id)
        try:
            if failed_driver_id == "claude_agent_sdk" and isinstance(drv, ClaudeAgentSdkDriver):
                opts = drv.build_sdk_options(
                    request,
                    bridge=self.bridge,
                    resolved_ontology=resolved_ontology,
                    parsed_slash=parsed_slash,
                )
                artifacts["claude_agent_options"] = getattr(opts, "serializable_config", {})
            elif failed_driver_id == "deepseek_harness" and isinstance(drv, DeepSeekHarnessDriver):
                ws = drv.prepare_dsh_workspace(request, bridge=self.bridge)
                artifacts["dsh_home_dir"] = ws["dsh_home_dir"]
                artifacts["cordis_patch_path"] = ws["cordis_patch_path"]
                artifacts["cordis_patch_yaml"] = ws["cordis_patch_yaml"]
                artifacts["strict_tool_count"] = len(ws["strict_tools"])
            elif failed_driver_id == "universal_openai_mcp":
                artifacts["openai_tool_count"] = len(self.bridge.export_openai_function_tools(request.allowed_tools))
                artifacts["mcp_rpc_endpoint"] = "/api/harness/mcp"
        except Exception as exc:
            artifacts["artifact_capture_note"] = str(exc)
        return artifacts

    def _handle_compact_slash_command(
        self,
        request: HarnessRunRequest,
        parsed_slash: ParsedSlashCommand,
        resolved_ontology: dict[str, Any],
        t0: float,
    ) -> HarnessRunResult:
        """Execute ``/compact [focus]`` compressing active session messages into a checkpoint summary."""
        existing = get_agent_session(request.session_id) if request.session_id else None
        if existing is None:
            created = create_agent_session(
                title="已压缩上下文会话",
                mode="compact",
                session_id=request.session_id,
            )
            eff_session_id = str(created["session_id"])
            prior_msgs: list[dict[str, Any]] = []
            tool_runs: list[dict[str, Any]] = []
        else:
            eff_session_id = str(existing["session_id"])
            prior_msgs = list(existing.get("messages") or [])
            tool_runs = list(existing.get("tool_runs") or [])

        orig_chars = sum(len(str(m.get("content") or "")) for m in prior_msgs)
        used_tools = sorted({str(tr.get("tool_name") or "") for tr in tool_runs if tr.get("tool_name")})
        resolved_entities = list(resolved_ontology.get("instances") or [])

        focus_note = f"（聚焦：{parsed_slash.argument}）" if parsed_slash.argument else ""
        checkpoint_lines = [
            f"### 会话上下文压缩检查点 (`/compact`){focus_note}",
            f"- **会话 ID**：`{eff_session_id}`",
            f"- **历史消息统计**：已归档 **{len(prior_msgs)}** 条对话消息（原始字符 `{orig_chars}`）与 **{len(tool_runs)}** 次工具调用轨迹",
        ]
        if used_tools:
            checkpoint_lines.append(f"- **已调用原子工具**：{', '.join(f'`{t}`' for t in used_tools[:12])}")
        if resolved_entities:
            checkpoint_lines.append(
                "- **保留实体锚点**：" + "、".join(f"`{e.get('ref')}`" for e in resolved_entities)
            )
        checkpoint_md = "\n".join(checkpoint_lines)

        append_agent_message(
            session_id=eff_session_id,
            role="assistant",
            content=checkpoint_md,
            engine_mode="harness_compact",
        )

        compacted_chars = len(checkpoint_md)
        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return HarnessRunResult(
            ok=True,
            session_id=eff_session_id,
            requested_driver=request.driver_id,
            executed_driver=self.select_auto_driver_id() if request.driver_id == "auto" else request.driver_id,
            provider="harness_control",
            model="context-compactor-v4",
            permission_mode=request.permission_mode,
            slash_command=parsed_slash.to_dict(),
            finish_reason="compacted",
            thinking_trace=[
                f"[/compact] 扫描会话 `{eff_session_id}` 历史消息 {len(prior_msgs)} 条、工具日志 {len(tool_runs)} 条。",
                f"[/compact] 生成结构化上下文检查点（{orig_chars} chars -> {compacted_chars} chars）。",
            ],
            plan_steps=[],
            tool_calls=[],
            resolved_entities=resolved_entities,
            ui_effects={"mutated_studios": [], "recommended_studio": "agent", "entity_ids": {}, "refresh_required": False},
            final_response=checkpoint_md,
            usage={
                "prior_messages": len(prior_msgs),
                "prior_tool_runs": len(tool_runs),
                "original_chars": orig_chars,
                "compacted_chars": compacted_chars,
            },
            duration_ms=duration_ms,
        )

    def run(self, request: HarnessRunRequest | dict[str, Any]) -> HarnessRunResult:
        """Execute a complete Universal Agent Harness turn with slash parsing, Ontology resolution, and auto-fallback."""
        t0 = time.perf_counter()
        persisted = get_persisted_harness_config()

        if isinstance(request, dict):
            raw_dict = dict(request)
            if not raw_dict.get("driver_id") and not raw_dict.get("harness_driver"):
                raw_dict["driver_id"] = persisted["driver_id"]
            if not raw_dict.get("permission_mode"):
                raw_dict["permission_mode"] = persisted["permission_mode"]
            if not raw_dict.get("reasoning_effort"):
                raw_dict["reasoning_effort"] = persisted["reasoning_effort"]
            if not raw_dict.get("provider") and persisted["provider"]:
                raw_dict["provider"] = persisted["provider"]
            if not raw_dict.get("model") and persisted["model"]:
                raw_dict["model"] = persisted["model"]
            req = HarnessRunRequest.from_dict(raw_dict)
        else:
            req = request

        if not req.prompt:
            raise ValueError("HarnessRunRequest.prompt 不能为空")

        requested_driver = req.driver_id

        # Step 1: Parse slash commands uniformly across ALL drivers
        parsed_slash = parse_slash_command(req.prompt)
        if parsed_slash is not None:
            if parsed_slash.override_permission_mode:
                req.permission_mode = normalize_permission_mode(parsed_slash.override_permission_mode)
            if parsed_slash.override_driver_id:
                req.driver_id = normalize_driver_id(parsed_slash.override_driver_id)
                requested_driver = req.driver_id

            # Meta-only /permission <mode> switch
            if parsed_slash.command == "permission" and parsed_slash.is_meta_only:
                saved = save_persisted_harness_config(permission_mode=req.permission_mode)
                sess_id = str(req.session_id or create_agent_session(title="权限护栏配置", mode="harness")["session_id"])
                msg = (
                    f"已将通用 Agent Harness `PreToolUse` 权限护栏切换为 **`{saved['permission_mode']}`**。"
                )
                return HarnessRunResult(
                    ok=True,
                    session_id=sess_id,
                    requested_driver=requested_driver,
                    executed_driver=self.select_auto_driver_id() if requested_driver == "auto" else requested_driver,
                    provider="harness_control",
                    model="permission-guard",
                    permission_mode=saved["permission_mode"],
                    slash_command=parsed_slash.to_dict(),
                    finish_reason="config_updated",
                    thinking_trace=[f"[/permission] 更新全局与会话 PreToolUse 权限模式 -> `{saved['permission_mode']}`"],
                    final_response=msg,
                    duration_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                )

            # Meta-only /driver <driver_id> switch
            if parsed_slash.command == "driver" and parsed_slash.is_meta_only:
                saved = save_persisted_harness_config(driver_id=req.driver_id)
                eff_exec = self.select_auto_driver_id() if saved["driver_id"] == "auto" else saved["driver_id"]
                sess_id = str(req.session_id or create_agent_session(title="驱动底座切换", mode="harness")["session_id"])
                msg = (
                    f"已将默认通用 Agent Harness 驱动切换为 **`{saved['driver_id']}`**（当前生效执行驱动：`{eff_exec}`）。"
                )
                return HarnessRunResult(
                    ok=True,
                    session_id=sess_id,
                    requested_driver=saved["driver_id"],
                    executed_driver=eff_exec,
                    provider="harness_control",
                    model="harness-router",
                    permission_mode=req.permission_mode,
                    slash_command=parsed_slash.to_dict(),
                    finish_reason="config_updated",
                    thinking_trace=[f"[/driver] 切换默认 Harness 驱动 -> `{saved['driver_id']}` (active: `{eff_exec}`)"],
                    final_response=msg,
                    duration_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                )

            # Rewrite prompt to stripped effective_prompt for /permission <mode> <prompt>, /driver <drv> <prompt>, /goal, /plan
            if parsed_slash.effective_prompt:
                req.prompt = parsed_slash.effective_prompt

            if parsed_slash.command == "goal":
                req.max_turns = max(req.max_turns, 10)
                if req.reasoning_effort in ("low", "medium"):
                    req.reasoning_effort = "high"

        # Step 2: Resolve Domain Ontology @Entity:ID & @Entity:latest mentions
        active_view = str((req.ui_context or {}).get("active_studio") or (req.ui_context or {}).get("view") or "")
        resolved_ontology = resolve_ontology_context_lazy(
            prompt_text=req.prompt,
            entity_refs=req.entity_refs,
            active_view=active_view,
        )

        # Handle /compact after resolving ontology context
        if parsed_slash is not None and parsed_slash.command == "compact":
            return self._handle_compact_slash_command(req, parsed_slash, resolved_ontology, t0)

        # Step 3: Select target concrete driver
        if req.driver_id == "auto":
            target_driver_id = self.select_auto_driver_id()
        else:
            target_driver_id = req.driver_id

        target_driver = self._drivers.get(target_driver_id) or self._drivers["local_deterministic"]

        # Step 4: Execute target driver with seamless fallback to local_deterministic when allow_fallback=True
        try:
            result = target_driver.run_turn(
                req,
                bridge=self.bridge,
                resolved_ontology=resolved_ontology,
                parsed_slash=parsed_slash,
            )
            result.requested_driver = requested_driver
            return result
        except Exception as exc:
            err_reason = f"{type(exc).__name__}: {exc}"
            fallback_artifacts = self._collect_fallback_wire_artifacts(
                target_driver_id,
                req,
                resolved_ontology,
                parsed_slash,
            )

            if not req.allow_fallback or target_driver_id == "local_deterministic":
                sess_id = str(req.session_id or "")
                return HarnessRunResult(
                    ok=False,
                    session_id=sess_id,
                    requested_driver=requested_driver,
                    executed_driver=target_driver_id,
                    fallback_used=False,
                    fallback_reason=err_reason,
                    provider=req.provider or target_driver.vendor,
                    model=req.model,
                    permission_mode=req.permission_mode,
                    slash_command=parsed_slash.to_dict() if parsed_slash else None,
                    finish_reason="driver_error",
                    thinking_trace=[f"[{target_driver_id} Error] {err_reason}"],
                    resolved_entities=list(resolved_ontology.get("instances") or []),
                    final_response=f"驱动 `{target_driver_id}` 执行失败（`allow_fallback=False`）：{err_reason}",
                    duration_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                    wire_artifacts=fallback_artifacts,
                )

            local_drv = self._drivers["local_deterministic"]
            fb_result = local_drv.run_turn(
                req,
                bridge=self.bridge,
                resolved_ontology=resolved_ontology,
                parsed_slash=parsed_slash,
            )
            fb_result.requested_driver = requested_driver
            fb_result.executed_driver = "local_deterministic"
            fb_result.fallback_used = True
            fb_result.fallback_reason = err_reason
            fb_result.thinking_trace.insert(
                0,
                f"[Harness Auto-Fallback] 请求驱动 `{target_driver_id}` 暂不可直连 ({err_reason})，已无缝切换至 `local_deterministic` 保障任务零中断交付。",
            )
            merged_artifacts = dict(fallback_artifacts)
            merged_artifacts.update(fb_result.wire_artifacts or {})
            fb_result.wire_artifacts = merged_artifacts
            fb_result.duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return fb_result

    def get_architecture_overview(self) -> dict[str, Any]:
        """Build complete Universal Agent Harness architecture overview, driver health, tool counts & SDK matrix."""
        persisted = get_persisted_harness_config()
        auto_selected = self.select_auto_driver_id()
        active_effective = (
            auto_selected if persisted["driver_id"] == "auto" else persisted["driver_id"]
        )

        drivers_list = self.list_drivers()
        drivers_by_id = {d["driver_id"]: d for d in drivers_list}

        bridged_tools = self.bridge.list_tools(include_schema=False)
        read_only_cnt = sum(1 for t in bridged_tools if t.get("mutability") == "read_only")
        write_cnt = sum(1 for t in bridged_tools if t.get("mutability") == "workspace_write")
        ext_pub_cnt = sum(1 for t in bridged_tools if t.get("mutability") == "external_publish")

        ontology_meta: dict[str, Any] = {
            "connected": False,
            "domain_count": 0,
            "entity_count": 0,
            "total_live_instances": 0,
        }
        try:
            from packages.domain_ontology.facade import get_ontology_overview  # type: ignore[import-not-found]

            ov = get_ontology_overview()
            ontology_meta = {
                "connected": True,
                "domain_count": int(ov.get("domain_count") or 6),
                "entity_count": int(ov.get("entity_count") or 16),
                "total_live_instances": int(ov.get("total_live_instances") or 0),
                "mention_syntax": str(ov.get("mention_syntax") or "@EntityKey:InstanceID"),
            }
        except Exception:
            pass

        return {
            "ok": True,
            "architecture_title": "OmniMedia Universal Agent Harness Layer (Model + Harness = Agent)",
            "design_principles": [
                "Model + Harness = Agent: 模型推理与工具/记忆/权限底座彻底解耦",
                "Everything is a Plugin: 兼容 Claude Agent SDK 进程内 MCP 与 DeepSeek Harness (dsh) Cordis 插件注入",
                "Write Once, Run on Any Harness: 64+ 原子能力一次注册，自动导出 4 种标准协议格式",
                "Zero-Breakage Offline Guarantee: 云端凭证缺失或网络波动时自动无损降级至本地确定性本体引擎",
            ],
            "config": persisted,
            "configured_driver": persisted["driver_id"],
            "active_driver": persisted["driver_id"],
            "effective_driver": active_effective,
            "resolved_default_driver": auto_selected,
            "auto_selected_driver": auto_selected,
            "permission_mode": persisted["permission_mode"],
            "reasoning_effort": persisted["reasoning_effort"],
            "total_tools": len(bridged_tools),
            "supported_driver_ids": list(HARNESS_DRIVER_IDS),
            "drivers": drivers_list,
            "drivers_by_id": drivers_by_id,
            "tool_bridge": {
                "server_name": OMNIMEDIA_MCP_SERVER_NAME,
                "server_version": OMNIMEDIA_MCP_SERVER_VERSION,
                "mcp_protocol_version": MCP_PROTOCOL_VERSION,
                "mcp_jsonrpc_endpoint": "/api/harness/mcp",
                "cordis_export_endpoint": "/api/harness/export/cordis-patch",
                "claude_sdk_export_endpoint": "/api/harness/export/claude-sdk-config",
                "total_tools": len(bridged_tools),
                "read_only_tools": read_only_cnt,
                "workspace_write_tools": write_cnt,
                "external_publish_tools": ext_pub_cnt,
                "wire_formats": [
                    "claude_agent_sdk_in_process_mcp",
                    "deepseek_dsh_cordis_patch_and_strict_schema",
                    "openai_litellm_ollama_function_calling",
                    "mcp_2024_11_05_jsonrpc_2_0",
                ],
            },
            "ontology_integration": ontology_meta,
            "permission_modes": PERMISSION_MODE_CATALOG,
            "supported_permission_modes": list(HARNESS_PERMISSION_MODES),
            "reasoning_effort_levels": list(REASONING_EFFORT_LEVELS),
            "slash_commands": list_slash_command_specs(),
            "comparison_matrix": HARNESS_COMPARISON_MATRIX,
        }


_ROUTER_SINGLETON = UniversalHarnessRouter()


def get_harness_router() -> UniversalHarnessRouter:
    """Return the global ``UniversalHarnessRouter`` singleton."""
    return _ROUTER_SINGLETON
