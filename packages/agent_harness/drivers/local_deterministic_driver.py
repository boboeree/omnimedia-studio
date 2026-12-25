"""Local Deterministic Ontology Planner Driver (``local_deterministic``).

Zero-key offline Agent Harness engine wrapping ``packages.agent_runtime``'s Smart Intent Planner
and ``OmniSuperAgent`` (1+6 hierarchical orchestrator for ``/goal``), enriched with:
- Domain Ontology ``@Entity:ID`` / ``@Entity:latest`` live instance binding into ``ui_context``
- Strict ``PreToolUse`` permission mode enforcement (``read_only`` | ``workspace_write`` | ``auto_approve``)
- Read-only architectural blueprint generation for ``/plan <goal>``
"""

from __future__ import annotations

import json
import time
from typing import Any

from packages.agent_runtime import facade as ag
from packages.agent_runtime.session_service import (
    append_agent_message,
    create_agent_session,
    get_agent_session,
)
from packages.agent_runtime.skill_registry import (
    get_skill_spec,
    resolve_step_arguments,
    update_pipeline_context,
)
from packages.agent_runtime.storage import build_result_preview

from ..protocol import (
    AgentHarnessDriver,
    HarnessRunRequest,
    HarnessRunResult,
    ParsedSlashCommand,
    classify_tool_mutability,
    normalize_permission_mode,
)
from ..tool_bridge import (
    UnifiedToolBridge,
    compute_harness_ui_effects,
    get_tool_bridge,
)

_ENTITY_KEY_TO_UI_CONTEXT_FIELD: dict[str, str] = {
    "TrinityCampaign": "campaign_id",
    "EditorialArticle": "article_id",
    "OmniCutTimeline": "nle_project_id",
    "VideoProject": "video_project_id",
    "MediaAsset": "asset_id",
    "TopicDossier": "dossier_id",
    "CalendarCard": "calendar_item_id",
    "CreatorSubscription": "sub_id",
}


def hydrate_ui_context_with_entities(
    ui_context: dict[str, Any] | None,
    resolved_entities: list[dict[str, Any]] | None,
) -> dict[str, Any]:
    """Inject resolved ``@Entity:ID`` primary keys & active topic into ``ui_context``."""
    merged = dict(ui_context or {})
    for ent in resolved_entities or []:
        if not isinstance(ent, dict):
            continue
        ekey = str(ent.get("entity_key") or "")
        ctx_field = _ENTITY_KEY_TO_UI_CONTEXT_FIELD.get(ekey)
        raw_id = ent.get("instance_id")
        if ctx_field and raw_id not in (None, "") and not merged.get(ctx_field):
            try:
                merged[ctx_field] = int(raw_id)
            except (TypeError, ValueError):
                merged[ctx_field] = raw_id
        if not merged.get("active_topic") and ent.get("title"):
            merged["active_topic"] = str(ent["title"])
        if not merged.get("active_studio") and ent.get("studio_view"):
            merged["active_studio"] = str(ent["studio_view"])
    return merged


class LocalDeterministicHarnessDriver(AgentHarnessDriver):
    """Always-available zero-key offline Agent Harness driver with Ontology context & PreToolUse guardrails."""

    driver_id = "local_deterministic"
    display_name = "Local Deterministic Ontology Planner"
    vendor = "OmniMedia Studio (Built-in Offline)"
    architecture_paradigm = "Zero-Key Intent DAG + OmniSuperAgent (1+6) + Domain Ontology @Entity:ID Binding"
    capabilities = {
        "supports_thinking_trace": True,
        "supports_in_process_mcp": True,
        "supports_cordis_plugins": False,
        "supports_parallel_tool_calls": True,
        "supports_pre_tool_hooks": True,
        "supports_slash_commands": True,
        "supports_offline_execution": True,
        "supports_subagents": True,
        "wire_protocol": "in_process_python_dag_and_ontology",
        "supported_models": [
            "omnimedia-intent-dag-v4",
            "omni-super-agent-1plus6",
        ],
    }

    def probe_health(self) -> dict[str, Any]:
        tool_count = len(ag.list_registered_tools(include_schema=False))
        return {
            "driver_id": self.driver_id,
            "available": True,
            "ready_for_live_execution": True,
            "api_key_configured": True,
            "offline_capable": True,
            "registered_tools": tool_count,
            "default_model": "omnimedia-intent-dag-v4",
            "supported_models": list(self.capabilities["supported_models"]),
            "status": "ready",
            "reason": f"Zero-key deterministic DAG & 1+6 Super Agent online ({tool_count} tools ready offline).",
        }

    def _ensure_session(self, session_id: str | None, title: str, mode: str = "local_deterministic") -> str:
        existing = get_agent_session(session_id) if session_id else None
        if existing is not None:
            return str(existing["session_id"])
        created = create_agent_session(
            title=title[:32] or "本地确定性 Harness 会话",
            mode=mode,
            session_id=session_id,
        )
        return str(created["session_id"])

    def _run_plan_only_turn(
        self,
        request: HarnessRunRequest,
        eff_prompt: str,
        hydrated_ctx: dict[str, Any],
        resolved_entities: list[dict[str, Any]],
        parsed_slash: ParsedSlashCommand,
        t0: float,
    ) -> HarnessRunResult:
        """Execute ``/plan <goal>`` producing a zero-mutation multi-step tool DAG & entity impact report."""
        skill_spec = get_skill_spec(request.skill_name) if request.skill_name else None
        norm_ctx = ag.normalize_ui_context(hydrated_ctx)
        intent_plan = ag.build_smart_intent_plan(
            eff_prompt,
            skill_spec=skill_spec,
            allowed_tools=request.allowed_tools,
            max_steps=request.max_turns,
            ui_context=norm_ctx,
        )
        topic = str(intent_plan.get("topic") or ag.extract_topic_from_prompt(eff_prompt))
        raw_steps = list(intent_plan.get("steps") or [])

        eff_session_id = self._ensure_session(request.session_id, f"[Plan] {topic}", mode="plan")
        append_agent_message(
            session_id=eff_session_id,
            role="user",
            content=request.prompt,
            engine_mode="local_deterministic",
        )

        thinking_trace: list[str] = [
            f"[/plan 只读规划模式] 已激活 PreToolUse read_only 护栏，目标主题：「{topic}」。",
        ]
        if resolved_entities:
            refs_str = ", ".join(str(e.get("ref") or e.get("entity_key")) for e in resolved_entities)
            thinking_trace.append(f"[Ontology 实体解析] 已绑定实时业务实体快照：{refs_str}。")

        plan_steps: list[dict[str, Any]] = []
        target_studios: list[str] = []
        inputs = {
            "topic": topic,
            "platform": intent_plan.get("platform", "wechat_mp"),
            "url": ((intent_plan.get("video_urls") or intent_plan.get("web_urls") or [""])[0]),
        }
        ctx = dict(inputs)
        ctx.update({k: v for k, v in norm_ctx.items() if v})

        for idx, st in enumerate(raw_steps, start=1):
            tname = str(st.get("tool") or "")
            spec = ag.get_tool_spec(tname)
            resolved_args = resolve_step_arguments(tname, st.get("args") or {}, inputs, ctx)
            mut = classify_tool_mutability(tname, resolved_args, spec.traditional_api if spec else "")
            studio = spec.traditional_view if spec else ""
            if studio and studio not in target_studios:
                target_studios.append(studio)
            step_item = {
                "step": idx,
                "tool": tname,
                "mcp_tool": f"mcp__omnimedia__{tname}",
                "label": str(st.get("label") or (spec.display_name if spec else tname)),
                "reason": str(st.get("reason") or f"第 {idx} 步执行 {tname}"),
                "args": resolved_args,
                "mutability": mut,
                "traditional_view": studio,
                "traditional_api": spec.traditional_api if spec else "",
                "status": "planned_not_executed",
            }
            plan_steps.append(step_item)
            thinking_trace.append(
                f"[Step {idx}/{len(raw_steps)}] 规划 `{tname}` ({step_item['label']}) -> 工坊 `{studio}` · 权限级别 `{mut}`"
            )

        md_lines = [
            f"### 架构执行预案 (`/plan`)：《{topic}》",
            f"- **权限模式**：`read_only`（只读规划，未执行任何写库操作）",
            f"- **规划步骤**：共 **{len(plan_steps)}** 步原子工具 DAG · 涉及工坊：`{', '.join(target_studios) or 'trinity'}`",
        ]
        if resolved_entities:
            md_lines.append(
                "- **绑定实体实例**："
                + "、".join(f"`{e.get('ref', e.get('entity_key'))}`（{e.get('title', '')}）" for e in resolved_entities)
            )
        md_lines.append("\n#### 分步工具调用蓝图")
        for ps in plan_steps:
            md_lines.append(
                f"{ps['step']}. **{ps['label']}** (`{ps['tool']}` · `{ps['mutability']}`) — {ps['reason']}"
            )
        md_lines.append("\n> 确认方案后可去掉 `/plan` 前缀（或切换 `/permission auto_approve`）直接落库执行。")
        final_md = "\n".join(md_lines)

        append_agent_message(
            session_id=eff_session_id,
            role="assistant",
            content=final_md,
            engine_mode=self.driver_id,
            plan=plan_steps,
        )

        ui_effects = compute_harness_ui_effects(
            [],
            deliverables=[],
            ui_context=hydrated_ctx,
            resolved_entities=resolved_entities,
        )
        ui_effects["planned_studios"] = target_studios

        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return HarnessRunResult(
            ok=True,
            session_id=eff_session_id,
            requested_driver=request.driver_id,
            executed_driver=self.driver_id,
            provider="omnimedia_local",
            model="omnimedia-intent-dag-v4",
            permission_mode="read_only",
            slash_command=parsed_slash.to_dict(),
            finish_reason="plan_ready",
            thinking_trace=thinking_trace,
            plan_steps=plan_steps,
            tool_calls=[],
            resolved_entities=resolved_entities,
            ui_effects=ui_effects,
            final_response=final_md,
            usage={"planned_steps": len(plan_steps), "executed_tools": 0},
            duration_ms=duration_ms,
        )

    def _run_goal_mission_turn(
        self,
        request: HarnessRunRequest,
        eff_prompt: str,
        eff_bridge: UnifiedToolBridge,
        hydrated_ctx: dict[str, Any],
        resolved_entities: list[dict[str, Any]],
        parsed_slash: ParsedSlashCommand,
        t0: float,
    ) -> HarnessRunResult:
        """Execute ``/goal <mission>`` via 1+6 ``OmniSuperAgent`` (or block mutating steps in ``read_only``)."""
        eff_perm = normalize_permission_mode(request.permission_mode)
        if eff_perm == "read_only":
            # Enforce PreToolUse guardrail before Super Agent mutates database
            eff_session_id = self._ensure_session(request.session_id, f"[Goal] {eff_prompt[:24]}", mode="super_agent")
            blocked_call = eff_bridge.execute_bridged_tool(
                "write_deep_article",
                {"topic": ag.extract_topic_from_prompt(eff_prompt)},
                permission_mode="read_only",
                session_id=eff_session_id,
                ui_context=hydrated_ctx,
                mode="local_deterministic",
            )
            thinking_trace = [
                f"[/goal 战役模式] 接收到长程目标：「{eff_prompt}」。",
                "[PreToolUse 护栏拦截] 当前处于 `read_only` 模式，已阻止 OmniSuperAgent 执行写库创作工具。",
            ]
            final_md = (
                f"### PreToolUse 权限护栏拦截 (`/goal` · `read_only`)\n"
                f"- 请求目标：`{eff_prompt}`\n"
                f"- 拦截原因：{blocked_call.get('error')}\n"
                "- 解决方案：请使用 `/permission auto_approve` 切换权限后重新发起 `/goal` 战役。"
            )
            ui_effects = compute_harness_ui_effects(
                [blocked_call],
                ui_context=hydrated_ctx,
                resolved_entities=resolved_entities,
            )
            duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return HarnessRunResult(
                ok=True,
                session_id=eff_session_id,
                requested_driver=request.driver_id,
                executed_driver=self.driver_id,
                provider="omnimedia_local",
                model="omni-super-agent-1plus6",
                permission_mode=eff_perm,
                slash_command=parsed_slash.to_dict(),
                finish_reason="permission_blocked",
                thinking_trace=thinking_trace,
                plan_steps=[{"step": 1, "tool": "write_deep_article", "status": "blocked_by_pre_tool_use"}],
                tool_calls=[blocked_call],
                resolved_entities=resolved_entities,
                ui_effects=ui_effects,
                final_response=final_md,
                usage={"blocked_tools": 1, "executed_tools": 0},
                duration_ms=duration_ms,
            )

        mission_res = ag.run_super_agent_mission(
            prompt=eff_prompt,
            deliverables_profile="full_omnimedia",
            session_id=request.session_id,
            task_id=request.task_id,
        )
        delegations = list(mission_res.get("sub_agent_delegations") or [])
        thinking_trace = [
            f"[/goal 1+6 总控战役] 激活 OmniSuperAgent 编排：「{mission_res.get('mission_title', eff_prompt)}」",
        ]
        if resolved_entities:
            thinking_trace.append(
                "[Ontology 实体关联] " + ", ".join(str(e.get("ref")) for e in resolved_entities)
            )
        for d in delegations:
            thinking_trace.append(
                f"[{d.get('sub_agent_name', d.get('sub_agent_id'))}] {d.get('summary', '')}"
            )
        review = mission_res.get("chief_editor_review") or {}
        if review.get("verdict"):
            thinking_trace.append(f"[总编终审签发] {review['verdict']}")

        tool_calls = list(mission_res.get("tool_traces") or [])
        deliverables = list(mission_res.get("deliverables") or [])
        ui_effects = compute_harness_ui_effects(
            tool_calls,
            deliverables=deliverables,
            ui_context=hydrated_ctx,
            resolved_entities=resolved_entities,
        )
        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return HarnessRunResult(
            ok=True,
            session_id=str(mission_res.get("session_id") or ""),
            requested_driver=request.driver_id,
            executed_driver=self.driver_id,
            provider="omnimedia_local",
            model="omni-super-agent-1plus6",
            permission_mode=eff_perm,
            slash_command=parsed_slash.to_dict(),
            finish_reason="goal_achieved",
            thinking_trace=thinking_trace,
            plan_steps=list(mission_res.get("plan") or []),
            tool_calls=tool_calls,
            resolved_entities=resolved_entities,
            ui_effects=ui_effects,
            final_response=str(mission_res.get("reply_markdown") or ""),
            usage={
                "sub_agents_dispatched": len(delegations),
                "executed_tools": len(tool_calls),
                "deliverables_count": len(deliverables),
            },
            duration_ms=duration_ms,
            deliverables=deliverables,
            wire_artifacts={"chief_editor_review": review},
        )

    def _run_guarded_deterministic_dag(
        self,
        request: HarnessRunRequest,
        eff_prompt: str,
        eff_bridge: UnifiedToolBridge,
        hydrated_ctx: dict[str, Any],
        resolved_entities: list[dict[str, Any]],
        parsed_slash: ParsedSlashCommand | None,
        t0: float,
    ) -> HarnessRunResult:
        """Execute deterministic intent DAG step-by-step through ``UnifiedToolBridge`` (enforcing ``PreToolUse``)."""
        eff_perm = normalize_permission_mode(request.permission_mode)
        skill_spec = get_skill_spec(request.skill_name) if request.skill_name else None
        norm_ctx = ag.normalize_ui_context(hydrated_ctx)
        intent_plan = ag.build_smart_intent_plan(
            eff_prompt,
            skill_spec=skill_spec,
            allowed_tools=request.allowed_tools,
            max_steps=request.max_turns,
            ui_context=norm_ctx,
        )
        topic = str(intent_plan.get("topic") or ag.extract_topic_from_prompt(eff_prompt))
        raw_steps = list(intent_plan.get("steps") or [])

        eff_session_id = self._ensure_session(request.session_id, topic, mode="local_deterministic")
        append_agent_message(
            session_id=eff_session_id,
            role="user",
            content=request.prompt,
            engine_mode=self.driver_id,
        )

        thinking_trace: list[str] = [
            f"[Local Deterministic Planner] 解析意图主题：「{topic}」，权限模式：`{eff_perm}`，共规划 {len(raw_steps)} 步工具。",
        ]
        if resolved_entities:
            thinking_trace.append(
                "[Ontology 实体注入] 已加载实时实例："
                + ", ".join(f"{e.get('ref')} ({e.get('title', '')})" for e in resolved_entities)
            )

        inputs: dict[str, Any] = {
            "topic": topic,
            "platform": intent_plan.get("platform", "wechat_mp"),
            "url": ((intent_plan.get("video_urls") or intent_plan.get("web_urls") or [""])[0]),
        }
        ctx: dict[str, Any] = dict(inputs)
        for k, v in norm_ctx.items():
            if v:
                ctx[k] = v

        plan_steps: list[dict[str, Any]] = []
        tool_calls: list[dict[str, Any]] = []
        deliverables: list[dict[str, Any]] = []

        for idx, step_cfg in enumerate(raw_steps, start=1):
            tname = str(step_cfg["tool"])
            label = str(step_cfg.get("label") or tname)
            reason = str(step_cfg.get("reason") or f"执行第 {idx} 步工具 {tname}")
            step_args = resolve_step_arguments(tname, step_cfg.get("args") or {}, inputs, ctx)

            bridged_res = eff_bridge.execute_bridged_tool(
                tname,
                step_args,
                permission_mode=eff_perm,
                session_id=eff_session_id,
                ui_context=hydrated_ctx,
                mode="local_deterministic",
            )

            plan_steps.append(
                {
                    "step": idx,
                    "tool": tname,
                    "label": label,
                    "reason": reason,
                    "args": bridged_res.get("arguments", step_args),
                    "blocked": bool(bridged_res.get("blocked")),
                }
            )

            if bridged_res.get("ok"):
                update_pipeline_context(ctx, tname, bridged_res.get("result"))
                step_deliv = list(bridged_res.get("deliverables") or [])
                deliverables.extend(step_deliv)
                thinking_trace.append(
                    f"[Step {idx}] 执行 `{tname}` ({label}) 成功 · {bridged_res.get('duration_ms', 0)} ms"
                )
            elif bridged_res.get("blocked"):
                thinking_trace.append(
                    f"[Step {idx} · PreToolUse 拦截] `{tname}` ({label}) 在 `{eff_perm}` 模式下被阻止：{bridged_res.get('error')}"
                )
            else:
                thinking_trace.append(
                    f"[Step {idx} · 异常] `{tname}` 返回错误：{bridged_res.get('error')}"
                )

            trace_item = {
                "step": idx,
                "thought": reason,
                "label": label,
                "tool_name": tname,
                "mcp_tool_name": bridged_res.get("mcp_tool_name", f"mcp__omnimedia__{tname}"),
                "display_name": bridged_res.get("display_name", label),
                "traditional_view": bridged_res.get("traditional_view", ""),
                "traditional_api": bridged_res.get("traditional_api", ""),
                "ok": bool(bridged_res.get("ok")),
                "blocked": bool(bridged_res.get("blocked")),
                "permission_denied": bool(bridged_res.get("permission_denied")),
                "hook_event": bridged_res.get("hook_event", ""),
                "mutability": bridged_res.get("mutability", ""),
                "duration_ms": bridged_res.get("duration_ms", 0.0),
                "arguments": bridged_res.get("arguments", step_args),
                "deliverables": list(bridged_res.get("deliverables") or []),
                "error": bridged_res.get("error", ""),
                "explanation": bridged_res.get("explanation"),
                "result": bridged_res.get("result"),
            }
            tool_calls.append(trace_item)

            append_agent_message(
                session_id=eff_session_id,
                role="tool",
                content=json.dumps(
                    bridged_res.get("explanation")
                    if bridged_res.get("blocked")
                    else build_result_preview(bridged_res.get("result")),
                    ensure_ascii=False,
                ),
                engine_mode=self.driver_id,
                deliverables=trace_item["deliverables"],
                tool_call_id=f"det_step_{idx}",
                tool_name=tname,
            )

        blocked_calls = [tc for tc in tool_calls if tc.get("blocked")]
        succeeded_calls = [tc for tc in tool_calls if tc.get("ok")]

        md_lines = [f"### 本地确定性本体引擎执行报告：《{topic}》"]
        if resolved_entities:
            md_lines.append(
                "- **关联业务实体**："
                + "、".join(f"`{e.get('ref')}`（{e.get('title', '')}）" for e in resolved_entities)
            )
        if blocked_calls:
            md_lines.append(
                f"- **PreToolUse 权限护栏 (`{eff_perm}`)**：已安全拦截 **{len(blocked_calls)}** 项写操作工具："
            )
            for bc in blocked_calls:
                expl = bc.get("explanation") or {}
                md_lines.append(
                    f"  - `{bc['tool_name']}`（{bc['display_name']} · `{bc.get('traditional_api', '')}`）："
                    f"{expl.get('message') or bc.get('error')}"
                )
            md_lines.append("  - 提示：切换至 `workspace_write` 或 `auto_approve`（`/permission auto_approve`）即可放行写操作。")
        if succeeded_calls:
            md_lines.append(f"- **成功执行工具 ({len(succeeded_calls)} 项)**：")
            for sc in succeeded_calls:
                md_lines.append(
                    f"  - **{sc['display_name']}** (`{sc['tool_name']}`) · `{sc['duration_ms']} ms`"
                )
        if deliverables:
            md_lines.append(f"- **真实产出资产 ({len(deliverables)} 项)**：" + "、".join(str(d.get("label")) for d in deliverables))

        final_md = "\n".join(md_lines)
        append_agent_message(
            session_id=eff_session_id,
            role="assistant",
            content=final_md,
            engine_mode=self.driver_id,
            plan=plan_steps,
            tool_traces=tool_calls,
            deliverables=deliverables,
        )

        ui_effects = compute_harness_ui_effects(
            tool_calls,
            deliverables=deliverables,
            ui_context=hydrated_ctx,
            resolved_entities=resolved_entities,
        )
        finish_reason = "permission_blocked" if (blocked_calls and not succeeded_calls) else "stop"
        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        return HarnessRunResult(
            ok=True,
            session_id=eff_session_id,
            requested_driver=request.driver_id,
            executed_driver=self.driver_id,
            provider="omnimedia_local",
            model="omnimedia-intent-dag-v4",
            permission_mode=eff_perm,
            slash_command=parsed_slash.to_dict() if parsed_slash else None,
            finish_reason=finish_reason,
            thinking_trace=thinking_trace,
            plan_steps=plan_steps,
            tool_calls=tool_calls,
            resolved_entities=resolved_entities,
            ui_effects=ui_effects,
            final_response=final_md,
            usage={
                "planned_steps": len(plan_steps),
                "executed_tools": len(succeeded_calls),
                "blocked_tools": len(blocked_calls),
            },
            duration_ms=duration_ms,
            deliverables=deliverables,
        )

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
        resolved_entities = list((resolved_ontology or {}).get("instances") or [])
        hydrated_ctx = hydrate_ui_context_with_entities(request.ui_context, resolved_entities)

        eff_prompt = (
            parsed_slash.effective_prompt
            if (parsed_slash is not None and parsed_slash.effective_prompt)
            else request.prompt
        )

        # 1. /plan <goal> -> Read-only multi-step architecture DAG preview
        if parsed_slash is not None and parsed_slash.command == "plan":
            return self._run_plan_only_turn(
                request=request,
                eff_prompt=eff_prompt,
                hydrated_ctx=hydrated_ctx,
                resolved_entities=resolved_entities,
                parsed_slash=parsed_slash,
                t0=t0,
            )

        # 2. /goal <mission> -> OmniSuperAgent 1+6 hierarchical mission
        if parsed_slash is not None and parsed_slash.command == "goal":
            return self._run_goal_mission_turn(
                request=request,
                eff_prompt=eff_prompt,
                eff_bridge=eff_bridge,
                hydrated_ctx=hydrated_ctx,
                resolved_entities=resolved_entities,
                parsed_slash=parsed_slash,
                t0=t0,
            )

        # 3. Guarded path when permission_mode != auto_approve OR when live LLM is configured in settings
        #    (so local_deterministic never accidentally triggers a failing external HTTP LLM call!)
        eff_perm = normalize_permission_mode(request.permission_mode)
        if eff_perm != "auto_approve" or ag.is_agent_llm_configured():
            return self._run_guarded_deterministic_dag(
                request=request,
                eff_prompt=eff_prompt,
                eff_bridge=eff_bridge,
                hydrated_ctx=hydrated_ctx,
                resolved_entities=resolved_entities,
                parsed_slash=parsed_slash,
                t0=t0,
            )

        # 4. Direct zero-key packages.agent_runtime.facade.run_agent_chat execution
        chat_res = ag.run_agent_chat(
            prompt=eff_prompt,
            session_id=request.session_id,
            skill_name=request.skill_name,
            allowed_tools=request.allowed_tools,
            max_steps=request.max_turns,
            task_id=request.task_id,
            ui_context=hydrated_ctx,
        )

        plan_steps = list(chat_res.get("plan") or [])
        tool_calls = list(chat_res.get("tool_traces") or [])
        deliverables = list(chat_res.get("deliverables") or [])

        thinking_trace: list[str] = [
            f"[Local Deterministic Planner] 解析选题：「{chat_res.get('topic', '')}」，匹配 {len(plan_steps)} 步确定性工具链。",
        ]
        if resolved_entities:
            thinking_trace.append(
                "[Ontology 实体注入] "
                + ", ".join(f"{e.get('ref')} ({e.get('title', '')})" for e in resolved_entities)
            )
        for tc in tool_calls:
            thinking_trace.append(
                f"[Step {tc.get('step')}] {tc.get('thought') or tc.get('label')} -> `{tc.get('tool_name')}` ({tc.get('duration_ms', 0)} ms)"
            )

        ui_effects = dict(chat_res.get("ui_effects") or {})
        merged_effects = compute_harness_ui_effects(
            tool_calls,
            deliverables=deliverables,
            ui_context=hydrated_ctx,
            resolved_entities=resolved_entities,
        )
        for k, v in merged_effects.items():
            if k == "entity_ids":
                combined_ids = dict(v)
                combined_ids.update(ui_effects.get("entity_ids") or {})
                ui_effects["entity_ids"] = combined_ids
            elif k not in ui_effects or not ui_effects[k]:
                ui_effects[k] = v

        final_md = str(chat_res.get("reply_markdown") or "")
        if resolved_entities and "@Entity" not in final_md:
            refs_banner = "、".join(f"`{e.get('ref')}`（{e.get('title', '')}）" for e in resolved_entities)
            final_md = f"> **已关联业务域实体实例**：{refs_banner}\n\n{final_md}"

        duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return HarnessRunResult(
            ok=bool(chat_res.get("ok", True)),
            session_id=str(chat_res.get("session_id") or ""),
            requested_driver=request.driver_id,
            executed_driver=self.driver_id,
            provider="omnimedia_local",
            model="omnimedia-intent-dag-v4",
            permission_mode=eff_perm,
            slash_command=parsed_slash.to_dict() if parsed_slash else None,
            finish_reason="stop",
            thinking_trace=thinking_trace,
            plan_steps=plan_steps,
            tool_calls=tool_calls,
            resolved_entities=resolved_entities,
            ui_effects=ui_effects,
            final_response=final_md,
            usage={
                "planned_steps": len(plan_steps),
                "executed_tools": len(tool_calls),
                "deliverables_count": len(deliverables),
            },
            duration_ms=duration_ms,
            deliverables=deliverables,
        )
