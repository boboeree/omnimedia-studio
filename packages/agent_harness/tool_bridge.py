"""UnifiedToolBridge — Write Once, Run on Any Agent Harness.

Bridges OmniMedia Studio's live ``packages.agent_runtime`` atomic tool registry (64+ tools)
and ``packages.domain_ontology`` entity resources into 4 standard wire protocols:
1. Anthropic Claude Agent SDK In-Process MCP Server (``@tool`` + ``create_sdk_mcp_server``)
2. DeepSeek Harness (``dsh``) Cordis Plugin Patch (``cordis.patch.yml``) & V4 ``strict: true`` Function Schema
3. OpenAI / LiteLLM / Qwen / GLM / Kimi / Ollama Function-Calling JSON Schema
4. Model Context Protocol (MCP ``2024-11-05``) JSON-RPC 2.0 Dispatcher (``initialize``, ``tools/list``, ``tools/call``, ``resources/list``)
"""

from __future__ import annotations

import ast
import importlib.metadata
import inspect
import json
import re
from typing import Any, Callable

import yaml

from packages.agent_runtime import facade as ag

from .protocol import (
    classify_tool_mutability,
    is_tool_allowed_under_permission,
    list_slash_command_specs,
    normalize_permission_mode,
    normalize_reasoning_effort,
    strip_mcp_tool_prefix,
)

MCP_PROTOCOL_VERSION = "2024-11-05"
OMNIMEDIA_MCP_SERVER_NAME = "omnimedia"
OMNIMEDIA_MCP_SERVER_VERSION = "4.2.0"

_FENCE_RE = re.compile(r"^\s*```(?:json|javascript|js|python)?\s*\n?(.*?)\n?\s*```\s*$", flags=re.DOTALL | re.IGNORECASE)
_TRAILING_COMMA_RE = re.compile(r",\s*([}\]])")


def _probe_claude_sdk() -> tuple[bool, str, Any]:
    """Return ``(installed, version, module_or_none)`` for ``claude_agent_sdk``."""
    try:
        import claude_agent_sdk  # type: ignore[import-not-found]

        try:
            ver = importlib.metadata.version("claude-agent-sdk")
        except importlib.metadata.PackageNotFoundError:
            ver = str(getattr(claude_agent_sdk, "__version__", "installed"))
        return True, ver, claude_agent_sdk
    except Exception:
        return False, "", None


def repair_and_coerce_tool_arguments(
    raw_args: Any,
    parameters_schema: dict[str, Any] | None = None,
) -> tuple[bool, dict[str, Any], list[str], str]:
    """Auto-repair LLM-emitted tool arguments against JSON Schema.

    Performs:
    - Markdown code fence stripping (```` ```json ... ``` ````)
    - Trailing comma removal before ``}`` / ``]``
    - Safe JSON / Python literal dict parsing
    - Schema-driven type coercion (``"42"`` -> ``42``, ``"true"`` -> ``True``, ``"3.5"`` -> ``3.5``, JSON array/object strings)
    - Required & enum validation with structured self-correction feedback on failure.

    Returns:
        ``(is_valid, repaired_dict, repairs_applied, error_hint)``
    """
    repairs: list[str] = []
    schema = parameters_schema if isinstance(parameters_schema, dict) else {"type": "object", "properties": {}}
    properties = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}
    required_fields = [str(r) for r in (schema.get("required") or []) if isinstance(r, str)]

    parsed_dict: dict[str, Any] | None = None

    if raw_args is None or raw_args == "":
        parsed_dict = {}
    elif isinstance(raw_args, dict):
        parsed_dict = dict(raw_args)
    elif isinstance(raw_args, str):
        candidate = raw_args.strip()
        if not candidate:
            parsed_dict = {}
        else:
            fence_match = _FENCE_RE.match(candidate)
            if fence_match:
                candidate = fence_match.group(1).strip()
                repairs.append("strip_markdown_fence")
            elif "```" in candidate:
                inner_fences = re.findall(r"```(?:json)?\s*(.*?)```", candidate, flags=re.DOTALL | re.IGNORECASE)
                if inner_fences:
                    candidate = inner_fences[0].strip()
                    repairs.append("extract_fenced_json")

            # Attempt 1: direct JSON parse
            try:
                loaded = json.loads(candidate)
                if isinstance(loaded, dict):
                    parsed_dict = loaded
            except json.JSONDecodeError:
                pass

            # Attempt 2: strip trailing commas
            if parsed_dict is None:
                decomma = _TRAILING_COMMA_RE.sub(r"\1", candidate)
                if decomma != candidate:
                    try:
                        loaded = json.loads(decomma)
                        if isinstance(loaded, dict):
                            parsed_dict = loaded
                            repairs.append("remove_trailing_commas")
                    except json.JSONDecodeError:
                        pass

            # Attempt 3: extract outermost {...} object if wrapped in prose
            if parsed_dict is None:
                start = candidate.find("{")
                end = candidate.rfind("}")
                if start != -1 and end > start:
                    sub = _TRAILING_COMMA_RE.sub(r"\1", candidate[start : end + 1])
                    try:
                        loaded = json.loads(sub)
                        if isinstance(loaded, dict):
                            parsed_dict = loaded
                            repairs.append("extract_embedded_json_object")
                    except json.JSONDecodeError:
                        pass

            # Attempt 4: safe Python literal dict (single-quoted dict from weak models)
            if parsed_dict is None and candidate.startswith("{") and candidate.endswith("}"):
                try:
                    lit = ast.literal_eval(candidate)
                    if isinstance(lit, dict):
                        parsed_dict = {str(k): v for k, v in lit.items()}
                        repairs.append("ast_literal_dict_repair")
                except (ValueError, SyntaxError):
                    pass

            if parsed_dict is None:
                return (
                    False,
                    {},
                    repairs,
                    (
                        f"Malformed JSON arguments: could not parse {raw_args!r} into a JSON object. "
                        f"Expected JSON object matching properties: {list(properties.keys())}."
                    ),
                )
    else:
        return (
            False,
            {},
            repairs,
            f"Unsupported tool arguments type {type(raw_args).__name__}; expected JSON object.",
        )

    # Coerce field types according to JSON Schema
    coerced: dict[str, Any] = {}
    validation_errors: list[str] = []

    for key, val in parsed_dict.items():
        prop_spec = properties.get(key) if isinstance(properties.get(key), dict) else None
        if prop_spec is None or val is None:
            coerced[key] = val
            continue

        target_type = prop_spec.get("type")
        if isinstance(target_type, list):
            non_null = [t for t in target_type if t != "null"]
            target_type = non_null[0] if non_null else "string"

        new_val = val
        if target_type == "integer" and not isinstance(val, bool):
            if isinstance(val, str):
                s_val = val.strip()
                if re.fullmatch(r"[+-]?\d+", s_val):
                    new_val = int(s_val)
                    repairs.append(f"coerce_int:{key}")
                elif re.fullmatch(r"[+-]?\d+\.0+", s_val):
                    new_val = int(float(s_val))
                    repairs.append(f"coerce_int:{key}")
                else:
                    validation_errors.append(f"Parameter '{key}' expects integer, got {val!r}.")
            elif isinstance(val, float) and val.is_integer():
                new_val = int(val)
                repairs.append(f"coerce_int:{key}")
        elif target_type == "number" and not isinstance(val, bool):
            if isinstance(val, str):
                s_val = val.strip()
                try:
                    new_val = float(s_val)
                    repairs.append(f"coerce_float:{key}")
                except ValueError:
                    validation_errors.append(f"Parameter '{key}' expects number, got {val!r}.")
        elif target_type == "boolean":
            if isinstance(val, str):
                low = val.strip().lower()
                if low in ("true", "1", "yes", "y", "on"):
                    new_val = True
                    repairs.append(f"coerce_bool:{key}")
                elif low in ("false", "0", "no", "n", "off"):
                    new_val = False
                    repairs.append(f"coerce_bool:{key}")
                else:
                    validation_errors.append(f"Parameter '{key}' expects boolean, got {val!r}.")
            elif isinstance(val, int) and val in (0, 1):
                new_val = bool(val)
                repairs.append(f"coerce_bool:{key}")
        elif target_type == "array":
            if isinstance(val, str):
                s_val = val.strip()
                if s_val.startswith("["):
                    try:
                        arr = json.loads(_TRAILING_COMMA_RE.sub(r"\1", s_val))
                        if isinstance(arr, list):
                            new_val = arr
                            repairs.append(f"coerce_json_array:{key}")
                    except json.JSONDecodeError:
                        validation_errors.append(f"Parameter '{key}' expects JSON array, got malformed {val!r}.")
                elif s_val:
                    new_val = [item.strip() for item in s_val.split(",") if item.strip()]
                    repairs.append(f"coerce_csv_array:{key}")
                else:
                    new_val = []
                    repairs.append(f"coerce_empty_array:{key}")
        elif target_type == "object":
            if isinstance(val, str):
                s_val = val.strip()
                if s_val.startswith("{"):
                    try:
                        obj = json.loads(_TRAILING_COMMA_RE.sub(r"\1", s_val))
                        if isinstance(obj, dict):
                            new_val = obj
                            repairs.append(f"coerce_json_object:{key}")
                    except json.JSONDecodeError:
                        validation_errors.append(f"Parameter '{key}' expects JSON object, got malformed {val!r}.")
        elif target_type == "string" and not isinstance(val, str):
            if isinstance(val, (int, float, bool)):
                new_val = str(val)
                repairs.append(f"coerce_str:{key}")

        # Validate enum constraint if declared in schema
        allowed_enum = prop_spec.get("enum")
        if isinstance(allowed_enum, list) and allowed_enum and new_val not in allowed_enum:
            # Case-insensitive string enum auto-repair
            matched_enum = None
            if isinstance(new_val, str):
                for candidate_enum in allowed_enum:
                    if isinstance(candidate_enum, str) and candidate_enum.lower() == new_val.strip().lower():
                        matched_enum = candidate_enum
                        break
            if matched_enum is not None:
                new_val = matched_enum
                repairs.append(f"coerce_enum_case:{key}")
            else:
                validation_errors.append(
                    f"Parameter '{key}' value {new_val!r} is not in allowed enum {allowed_enum}."
                )

        coerced[key] = new_val

    for req_key in required_fields:
        if req_key not in coerced or coerced[req_key] is None or coerced[req_key] == "":
            prop_spec = properties.get(req_key) if isinstance(properties.get(req_key), dict) else {}
            if "default" in prop_spec:
                coerced[req_key] = prop_spec["default"]
                repairs.append(f"fill_default:{req_key}")
            else:
                validation_errors.append(f"Missing required parameter '{req_key}'.")

    if validation_errors:
        return (
            False,
            coerced,
            repairs,
            " ".join(validation_errors) + " Please correct the arguments and retry the tool call.",
        )

    return True, coerced, repairs, ""


def bind_context_to_tool_arguments(
    tool_name: str,
    arguments: dict[str, Any],
    parameters_schema: dict[str, Any] | None,
    ui_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Auto-inject active workspace / ontology entity IDs into omitted tool parameters when accepted by schema."""
    if not ui_context or not isinstance(ui_context, dict):
        return arguments
    props = (parameters_schema or {}).get("properties")
    if not isinstance(props, dict):
        return arguments

    norm = ag.normalize_ui_context(ui_context)
    merged = dict(arguments)

    context_param_candidates: tuple[tuple[str, tuple[str, ...]], ...] = (
        ("article_id", ("article_id",)),
        ("campaign_id", ("campaign_id",)),
        ("nle_project_id", ("project_id", "nle_project_id")),
        ("video_project_id", ("video_project_id", "video_id")),
        ("asset_id", ("asset_id",)),
        ("dossier_id", ("dossier_id",)),
        ("calendar_item_id", ("item_id", "entry_id", "calendar_item_id")),
        ("rule_id", ("rule_id",)),
        ("sub_id", ("subscription_id", "sub_id")),
    )

    for ctx_key, param_aliases in context_param_candidates:
        ctx_val = norm.get(ctx_key)
        if not ctx_val:
            continue
        for p_alias in param_aliases:
            if p_alias not in props:
                continue
            # Avoid injecting video_project_id into omnicut project_id tools
            if p_alias == "project_id" and ctx_key == "nle_project_id" and "omnicut" not in tool_name:
                continue
            cur = merged.get(p_alias)
            if cur in (None, "", 0, "0"):
                merged[p_alias] = ctx_val

    if norm.get("active_topic"):
        for topic_param in ("topic",):
            if topic_param in props and not str(merged.get(topic_param) or "").strip():
                merged[topic_param] = norm["active_topic"]

    return merged


def compute_harness_ui_effects(
    tool_calls: list[dict[str, Any]],
    deliverables: list[dict[str, Any]] | None = None,
    ui_context: dict[str, Any] | None = None,
    resolved_entities: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Compute mutated studios, recommended studio target, and live entity IDs across any Harness driver."""
    norm_ctx = ag.normalize_ui_context(ui_context)
    mutated_studios: list[str] = []
    entity_ids: dict[str, int] = {}

    for id_k in (
        "campaign_id",
        "article_id",
        "nle_project_id",
        "video_project_id",
        "asset_id",
        "dossier_id",
        "calendar_item_id",
        "rule_id",
        "sub_id",
    ):
        val = norm_ctx.get(id_k)
        if isinstance(val, int) and val > 0:
            entity_ids[id_k] = val

    for ent in resolved_entities or []:
        if not isinstance(ent, dict):
            continue
        ekey = str(ent.get("entity_key") or "")
        raw_iid = ent.get("instance_id")
        try:
            iid = int(raw_iid)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            iid = 0
        if iid <= 0:
            continue
        mapping = {
            "TrinityCampaign": "campaign_id",
            "EditorialArticle": "article_id",
            "OmniCutTimeline": "nle_project_id",
            "VideoProject": "video_project_id",
            "MediaAsset": "asset_id",
            "TopicDossier": "dossier_id",
            "CalendarCard": "calendar_item_id",
            "CreatorSubscription": "sub_id",
        }
        if ekey in mapping and mapping[ekey] not in entity_ids:
            entity_ids[mapping[ekey]] = iid

    def _add_studio(view_name: Any) -> None:
        v = str(view_name or "").strip().lower()
        alias_map = {
            "nle": "omnicut",
            "scheduler": "calendar",
            "publishers": "publisher",
            "crawlers": "radar",
            "subscriptions": "radar",
            "system": "settings",
            "media_v3": "harvester",
        }
        v = alias_map.get(v, v)
        if v and v not in mutated_studios:
            mutated_studios.append(v)

    def _record_int(k: str, v: Any) -> None:
        try:
            iv = int(v)
            if iv > 0:
                entity_ids[k] = iv
        except (TypeError, ValueError):
            pass

    for tc in tool_calls:
        if not isinstance(tc, dict) or not tc.get("ok") or tc.get("blocked"):
            continue
        tname = strip_mcp_tool_prefix(str(tc.get("tool_name") or ""))
        spec = ag.get_tool_spec(tname)
        tview = tc.get("traditional_view") or (spec.traditional_view if spec else "")
        mut = tc.get("mutability") or classify_tool_mutability(
            tname,
            tc.get("arguments") if isinstance(tc.get("arguments"), dict) else None,
            spec.traditional_api if spec else "",
        )
        if mut != "read_only":
            _add_studio(tview)

        args = tc.get("arguments") if isinstance(tc.get("arguments"), dict) else {}
        res = tc.get("result") if isinstance(tc.get("result"), dict) else {}
        _record_int("article_id", res.get("article_id") or args.get("article_id"))
        _record_int("campaign_id", res.get("campaign_id") or args.get("campaign_id"))
        _record_int("dossier_id", res.get("dossier_id") or args.get("dossier_id"))
        _record_int("video_project_id", res.get("video_project_id") or args.get("video_project_id"))
        _record_int("asset_id", res.get("asset_id") or res.get("media_asset_id"))
        if tname in ("write_deep_article", "rewrite_viral_clone") and res.get("id"):
            _record_int("article_id", res.get("id"))
        if "omnicut" in tname:
            _record_int("nle_project_id", res.get("project_id") or res.get("id") or args.get("project_id"))
        if tname in ("schedule_content_calendar", "move_calendar_card_stage"):
            item_d = res.get("item") if isinstance(res.get("item"), dict) else {}
            _record_int("calendar_item_id", res.get("item_id") or item_d.get("id") or res.get("id"))

    for d in deliverables or []:
        if not isinstance(d, dict):
            continue
        _add_studio(d.get("view"))
        _record_int("article_id", d.get("article_id"))
        _record_int("campaign_id", d.get("campaign_id"))
        _record_int("nle_project_id", d.get("nle_project_id"))
        _record_int("video_project_id", d.get("video_project_id"))
        _record_int("calendar_item_id", d.get("calendar_id"))

    active_studio = str(norm_ctx.get("active_studio") or "")
    if active_studio and active_studio in mutated_studios:
        recommended_studio = active_studio
    elif mutated_studios:
        recommended_studio = mutated_studios[-1]
    else:
        recommended_studio = active_studio or "trinity"

    return {
        "mutated_studios": mutated_studios,
        "recommended_studio": recommended_studio,
        "entity_ids": entity_ids,
        "refresh_required": len(mutated_studios) > 0,
    }


def _make_deepseek_strict_parameters(schema: dict[str, Any] | None) -> dict[str, Any]:
    """Normalize a JSON Schema object for DeepSeek V4 ``strict: true`` function-calling."""
    raw = dict(schema or {"type": "object", "properties": {}})
    props_in = raw.get("properties") if isinstance(raw.get("properties"), dict) else {}
    strict_props: dict[str, Any] = {}
    for k, v in props_in.items():
        if not isinstance(v, dict):
            strict_props[k] = {"type": "string"}
            continue
        p = dict(v)
        if "type" not in p:
            p["type"] = "string"
        if p.get("type") == "object" and "additionalProperties" not in p:
            p["additionalProperties"] = False
            if "properties" not in p:
                p["properties"] = {}
        if p.get("type") == "array" and "items" not in p:
            p["items"] = {"type": "string"}
        strict_props[k] = p

    existing_req = [str(r) for r in (raw.get("required") or []) if str(r) in strict_props]
    return {
        "type": "object",
        "properties": strict_props,
        "required": existing_req,
        "additionalProperties": False,
    }


class UnifiedToolBridge:
    """Single source-of-truth tool & resource bridge across Claude SDK, DeepSeek dsh, OpenAI, and MCP."""

    def list_tools(
        self,
        allowed_tools: list[str] | None = None,
        include_schema: bool = True,
    ) -> list[dict[str, Any]]:
        """Read live tools from ``packages.agent_runtime.facade.list_registered_tools``."""
        all_tools = ag.list_registered_tools(include_schema=include_schema)
        if allowed_tools:
            allowed_set = {strip_mcp_tool_prefix(str(t)) for t in allowed_tools if str(t).strip()}
            filtered = [t for t in all_tools if str(t.get("name")) in allowed_set]
            if filtered:
                all_tools = filtered

        enriched: list[dict[str, Any]] = []
        for item in all_tools:
            t_copy = dict(item)
            tname = str(t_copy.get("name") or "")
            tapi = str(t_copy.get("traditional_api") or "")
            t_copy["mcp_name"] = f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__{tname}"
            t_copy["mutability"] = classify_tool_mutability(tname, None, tapi)
            enriched.append(t_copy)
        return enriched

    def execute_bridged_tool(
        self,
        name: str,
        args: Any = None,
        permission_mode: str = "auto_approve",
        hooks: dict[str, list[Callable[..., Any]]] | None = None,
        *,
        session_id: str | None = None,
        ui_context: dict[str, Any] | None = None,
        mode: str = "harness",
    ) -> dict[str, Any]:
        """Hook-guarded unified tool executor with JSON argument auto-repair and ``PreToolUse`` permission policy."""
        canonical_name = strip_mcp_tool_prefix(name)
        mcp_name = f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__{canonical_name}"
        eff_perm = normalize_permission_mode(permission_mode)

        spec = ag.get_tool_spec(canonical_name)
        if spec is None:
            available_sample = [str(t["name"]) for t in ag.list_registered_tools(include_schema=False)[:12]]
            return {
                "ok": False,
                "blocked": False,
                "invalid_tool": True,
                "self_correction_error": True,
                "tool_name": canonical_name,
                "mcp_tool_name": mcp_name,
                "permission_mode": eff_perm,
                "duration_ms": 0.0,
                "arguments": args if isinstance(args, dict) else {},
                "repairs_applied": [],
                "deliverables": [],
                "error": f"Unknown tool '{canonical_name}'. Sample registered tools: {available_sample}",
                "result": {
                    "ok": False,
                    "error_code": "UNKNOWN_TOOL",
                    "tool_name": canonical_name,
                    "self_correction_hint": f"Tool '{canonical_name}' is not registered. Choose a valid tool from tools/list.",
                },
            }

        # Step 1: Repair & coerce raw arguments against JSON Schema
        is_valid, repaired_args, repairs_applied, err_hint = repair_and_coerce_tool_arguments(
            args,
            spec.parameters_schema,
        )
        if not is_valid:
            return {
                "ok": False,
                "blocked": False,
                "invalid_arguments": True,
                "self_correction_error": True,
                "tool_name": canonical_name,
                "mcp_tool_name": mcp_name,
                "display_name": spec.display_name,
                "traditional_api": spec.traditional_api,
                "traditional_view": spec.traditional_view,
                "permission_mode": eff_perm,
                "duration_ms": 0.0,
                "arguments": repaired_args,
                "raw_arguments": args,
                "repairs_applied": repairs_applied,
                "deliverables": [],
                "error": err_hint,
                "result": {
                    "ok": False,
                    "error_code": "INVALID_TOOL_ARGUMENTS",
                    "tool_name": canonical_name,
                    "self_correction_hint": err_hint,
                    "expected_schema": spec.parameters_schema,
                },
            }

        # Step 2: Bind UI / Ontology entity context IDs where omitted
        repaired_args = bind_context_to_tool_arguments(
            canonical_name,
            repaired_args,
            spec.parameters_schema,
            ui_context,
        )

        # Step 3: Built-in PreToolUse Permission Guardrail
        allowed, mutability, perm_reason = is_tool_allowed_under_permission(
            canonical_name,
            eff_perm,
            repaired_args,
            spec.traditional_api,
        )
        if not allowed:
            explanation = {
                "ok": False,
                "code": "PERMISSION_MODE_BLOCKED",
                "hook_event": "PreToolUse",
                "permission_mode": eff_perm,
                "tool_name": canonical_name,
                "display_name": spec.display_name,
                "tool_mutability": mutability,
                "traditional_api": spec.traditional_api,
                "traditional_view": spec.traditional_view,
                "message": (
                    f"PreToolUse 权限护栏拦截：当前处于 `{eff_perm}` 模式，"
                    f"禁止执行写操作工具 `{canonical_name}`（{spec.display_name} · {spec.traditional_api}）。"
                ),
                "reason": perm_reason,
                "remediation": "请将 permission_mode 切换为 `workspace_write` 或 `auto_approve`（或输入 `/permission auto_approve`）后重试。",
            }
            return {
                "ok": False,
                "blocked": True,
                "permission_denied": True,
                "hook_event": "PreToolUse",
                "permission_mode": eff_perm,
                "mutability": mutability,
                "tool_name": canonical_name,
                "mcp_tool_name": mcp_name,
                "display_name": spec.display_name,
                "traditional_api": spec.traditional_api,
                "traditional_view": spec.traditional_view,
                "duration_ms": 0.0,
                "arguments": repaired_args,
                "repairs_applied": repairs_applied,
                "deliverables": [],
                "error": perm_reason,
                "explanation": explanation,
                "result": explanation,
            }

        # Step 4: Custom PreToolUse hook callbacks
        pre_hooks = (hooks or {}).get("PreToolUse") or []
        for hook_fn in pre_hooks:
            hook_ctx = {
                "hook_event_name": "PreToolUse",
                "tool_name": canonical_name,
                "mcp_tool_name": mcp_name,
                "tool_input": repaired_args,
                "permission_mode": eff_perm,
                "mutability": mutability,
            }
            hook_out = hook_fn(hook_ctx)
            if inspect.isawaitable(hook_out):
                # Support sync execution of async hook callbacks if passed
                import asyncio

                try:
                    asyncio.get_running_loop()
                    # Run in worker thread if inside an event loop
                    import concurrent.futures

                    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                        hook_out = pool.submit(asyncio.run, hook_out).result(timeout=15)
                except RuntimeError:
                    hook_out = asyncio.run(hook_out)

            if isinstance(hook_out, dict):
                if hook_out.get("allow") is False or hook_out.get("decision") == "deny":
                    deny_reason = str(hook_out.get("reason") or f"Blocked by custom PreToolUse hook on {canonical_name}")
                    return {
                        "ok": False,
                        "blocked": True,
                        "permission_denied": True,
                        "hook_event": "PreToolUse",
                        "permission_mode": eff_perm,
                        "mutability": mutability,
                        "tool_name": canonical_name,
                        "mcp_tool_name": mcp_name,
                        "display_name": spec.display_name,
                        "traditional_api": spec.traditional_api,
                        "traditional_view": spec.traditional_view,
                        "duration_ms": 0.0,
                        "arguments": repaired_args,
                        "repairs_applied": repairs_applied,
                        "deliverables": [],
                        "error": deny_reason,
                        "explanation": {"code": "CUSTOM_HOOK_BLOCKED", "reason": deny_reason},
                        "result": {"ok": False, "code": "CUSTOM_HOOK_BLOCKED", "reason": deny_reason},
                    }
                if isinstance(hook_out.get("modified_arguments"), dict):
                    repaired_args = dict(hook_out["modified_arguments"])
                    repairs_applied.append("pre_tool_hook_modified_args")

        # Step 5: Execute real platform tool via packages.agent_runtime.facade.invoke_tool_direct
        exec_res = ag.invoke_tool_direct(
            canonical_name,
            arguments=repaired_args,
            mode=mode,
            session_id=session_id,
        )
        out = dict(exec_res)
        out["blocked"] = False
        out["permission_denied"] = False
        out["permission_mode"] = eff_perm
        out["mutability"] = mutability
        out["mcp_tool_name"] = mcp_name
        out["repairs_applied"] = repairs_applied

        # Step 6: Custom PostToolUse hook callbacks
        post_hooks = (hooks or {}).get("PostToolUse") or []
        for post_fn in post_hooks:
            try:
                post_fn(
                    {
                        "hook_event_name": "PostToolUse",
                        "tool_name": canonical_name,
                        "tool_input": repaired_args,
                        "tool_response": out,
                    }
                )
            except Exception:
                pass

        return out

    # -----------------------------------------------------------------------
    # Wire Format (a): Claude Agent SDK In-Process MCP Server
    # -----------------------------------------------------------------------

    def export_claude_sdk_mcp_bundle(
        self,
        *,
        allowed_tools: list[str] | None = None,
        permission_mode: str = "auto_approve",
        reasoning_effort: str = "medium",
        model: str = "claude-sonnet-4-5",
        max_turns: int = 8,
        hooks: dict[str, list[Callable[..., Any]]] | None = None,
        session_id: str | None = None,
        ui_context: dict[str, Any] | None = None,
        record_sink: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Build a live ``claude_agent_sdk`` in-process MCP server (``@tool`` + ``create_sdk_mcp_server``) & serializable config."""
        sdk_installed, sdk_version, sdk_mod = _probe_claude_sdk()
        tools = self.list_tools(allowed_tools=allowed_tools, include_schema=True)
        tool_names = [str(t["name"]) for t in tools]
        mcp_allowed_tools = [f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__{t}" for t in tool_names]

        eff_perm = normalize_permission_mode(permission_mode)
        claude_perm_map = {
            "read_only": "plan",
            "workspace_write": "acceptEdits",
            "auto_approve": "bypassPermissions",
        }
        claude_perm = claude_perm_map.get(eff_perm, "bypassPermissions")
        eff_effort = normalize_reasoning_effort(reasoning_effort)

        sdk_tools: list[Any] = []
        mcp_server_obj: Any = None

        if sdk_installed and sdk_mod is not None:
            sdk_tool_decorator = sdk_mod.tool
            create_sdk_mcp_server = sdk_mod.create_sdk_mcp_server

            for t_meta in tools:
                t_name = str(t_meta["name"])
                t_desc = str(t_meta.get("description") or t_meta.get("display_name") or t_name)
                t_schema = dict(t_meta.get("parameters_schema") or {"type": "object", "properties": {}})

                def _make_handler(bound_tool_name: str) -> Any:
                    async def _sdk_tool_handler(tool_args: dict[str, Any]) -> dict[str, Any]:
                        import asyncio

                        res = await asyncio.to_thread(
                            self.execute_bridged_tool,
                            bound_tool_name,
                            tool_args,
                            eff_perm,
                            hooks,
                            session_id=session_id,
                            ui_context=ui_context,
                            mode="claude_agent_sdk",
                        )
                        if record_sink is not None:
                            record_sink.append(res)
                        payload_text = json.dumps(res.get("result", res), ensure_ascii=False)
                        return {
                            "content": [{"type": "text", "text": payload_text}],
                            "is_error": not bool(res.get("ok")),
                        }

                    return _sdk_tool_handler

                wrapped = sdk_tool_decorator(t_name, t_desc, t_schema)(_make_handler(t_name))
                sdk_tools.append(wrapped)

            mcp_server_obj = create_sdk_mcp_server(
                name=OMNIMEDIA_MCP_SERVER_NAME,
                version=OMNIMEDIA_MCP_SERVER_VERSION,
                tools=sdk_tools,
            )

        serializable_options = {
            "model": model or "claude-sonnet-4-5",
            "permission_mode": claude_perm,
            "harness_permission_mode": eff_perm,
            "effort": eff_effort,
            "max_turns": int(max_turns or 8),
            "mcp_servers": {
                OMNIMEDIA_MCP_SERVER_NAME: {
                    "type": "sdk",
                    "name": OMNIMEDIA_MCP_SERVER_NAME,
                    "version": OMNIMEDIA_MCP_SERVER_VERSION,
                    "tool_count": len(tool_names),
                    "http_mcp_fallback_url": "http://127.0.0.1:8788/api/harness/mcp",
                }
            },
            "allowed_tools": mcp_allowed_tools,
            "hooks": ["PreToolUse", "PostToolUse"],
        }

        python_snippet = (
            "from claude_agent_sdk import ClaudeAgentOptions, query\n"
            "from packages.agent_harness.facade import get_tool_bridge\n\n"
            "bridge = get_tool_bridge()\n"
            f"bundle = bridge.export_claude_sdk_mcp_bundle(permission_mode={eff_perm!r}, reasoning_effort={eff_effort!r})\n"
            "options = ClaudeAgentOptions(\n"
            f"    model={serializable_options['model']!r},\n"
            "    mcp_servers={'omnimedia': bundle['mcp_server']},\n"
            "    allowed_tools=bundle['allowed_tools'],\n"
            f"    permission_mode={claude_perm!r},\n"
            f"    effort={eff_effort!r},\n"
            f"    max_turns={int(max_turns or 8)},\n"
            ")\n"
            "async for message in query(prompt='检索本地 AI 热榜并立项一源三端战役', options=options):\n"
            "    print(message)\n"
        )

        return {
            "sdk_installed": sdk_installed,
            "sdk_version": sdk_version,
            "server_name": OMNIMEDIA_MCP_SERVER_NAME,
            "server_version": OMNIMEDIA_MCP_SERVER_VERSION,
            "tool_count": len(tool_names),
            "tool_names": tool_names,
            "allowed_tools": mcp_allowed_tools,
            "sdk_tools": sdk_tools,
            "mcp_server": mcp_server_obj,
            "serializable_options": serializable_options,
            "python_snippet": python_snippet,
        }

    # -----------------------------------------------------------------------
    # Wire Format (b): DeepSeek Harness (dsh) Cordis Plugin Patch & Strict Tools
    # -----------------------------------------------------------------------

    def export_deepseek_strict_tools(
        self,
        allowed_tools: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        """Export DeepSeek V4 / R1 ``strict: true`` function-calling ``tools`` array."""
        tools = self.list_tools(allowed_tools=allowed_tools, include_schema=True)
        strict_tools: list[dict[str, Any]] = []
        for t_meta in tools:
            strict_tools.append(
                {
                    "type": "function",
                    "function": {
                        "name": str(t_meta["name"]),
                        "description": str(t_meta.get("description") or t_meta.get("display_name") or ""),
                        "strict": True,
                        "parameters": _make_deepseek_strict_parameters(t_meta.get("parameters_schema")),
                    },
                }
            )
        return strict_tools

    def export_deepseek_cordis_bundle(
        self,
        *,
        mcp_http_url: str = "http://127.0.0.1:8788/api/harness/mcp",
        permission_mode: str = "auto_approve",
        reasoning_effort: str = "high",
        model: str = "deepseek-reasoner",
        allowed_tools: list[str] | None = None,
    ) -> dict[str, Any]:
        """Generate DeepSeek Harness (``dsh``) Cordis DI ``cordis.patch.yml`` + V4 strict tool schema."""
        tools = self.list_tools(allowed_tools=allowed_tools, include_schema=True)
        tool_names = [str(t["name"]) for t in tools]
        mcp_patterns = [f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__{t}" for t in tool_names]
        eff_perm = normalize_permission_mode(permission_mode)
        eff_effort = normalize_reasoning_effort(reasoning_effort)

        cordis_config: dict[str, Any] = {
            "$schema": "https://deepseek-ai.github.io/deepseek-harness/schemas/cordis.patch.v1.json",
            "profile": "sdk",
            "metadata": {
                "app": "omnimedia-studio",
                "version": OMNIMEDIA_MCP_SERVER_VERSION,
                "architecture": "Everything-is-a-Plugin (Cordis DI)",
            },
            "plugins": {
                "@deepseek-ai/dsh-model-deepseek": {
                    "provider": "deepseek",
                    "model": model or "deepseek-reasoner",
                    "thinking": {
                        "enabled": True,
                        "effort": eff_effort,
                        "capture_reasoning_content": True,
                    },
                    "strict_function_calling": True,
                },
                "@deepseek-ai/dsh-mcp-client": {
                    "servers": {
                        OMNIMEDIA_MCP_SERVER_NAME: {
                            "transport": "streamable_http",
                            "url": mcp_http_url,
                            "protocolVersion": MCP_PROTOCOL_VERSION,
                            "toolPrefix": f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__",
                            "exposeResources": True,
                        }
                    }
                },
                "@deepseek-ai/dsh-permission-guard": {
                    "mode": eff_perm,
                    "preToolUseHook": True,
                    "allow": (
                        [f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__*"]
                        if eff_perm == "auto_approve"
                        else [
                            f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__{t['name']}"
                            for t in tools
                            if t.get("mutability") == "read_only"
                        ]
                    ),
                },
                "@deepseek-ai/dsh-slash-commands": {
                    "commands": ["/plan", "/goal", "/compact", "/permission", "/driver"],
                },
            },
        }

        cordis_yaml = yaml.safe_dump(
            cordis_config,
            allow_unicode=True,
            sort_keys=False,
            default_flow_style=False,
        )

        dsh_cli_snippet = (
            "# 1. Write Cordis plugin patch into isolated DeepSeek Harness home\n"
            "mkdir -p ./data/dsh_home\n"
            "curl -s http://127.0.0.1:8788/api/harness/export/cordis-patch | jq -r '.cordis_patch_yaml' > ./data/dsh_home/cordis.patch.yml\n\n"
            "# 2. Launch DeepSeek Harness (dsh) mounting all OmniMedia MCP tools & Ontology entities\n"
            "DSH_HOME=./data/dsh_home dsh --profile sdk --patch ./data/dsh_home/cordis.patch.yml"
        )

        python_sdk_snippet = (
            "from deepseek_harness import DeepSeekHarness\n\n"
            "async with DeepSeekHarness(\n"
            "    home_dir='./data/dsh_home',\n"
            "    patch_file='./data/dsh_home/cordis.patch.yml',\n"
            "    profile='sdk',\n"
            ") as harness:\n"
            "    turn = await harness.run('围绕 AI Agent 底座架构生成对比图表并排入明日日历')\n"
            "    print(turn.thinking_trace, turn.final_response)\n"
        )

        return {
            "server_name": OMNIMEDIA_MCP_SERVER_NAME,
            "mcp_http_url": mcp_http_url,
            "permission_mode": eff_perm,
            "reasoning_effort": eff_effort,
            "model": model or "deepseek-reasoner",
            "tool_count": len(tool_names),
            "mounted_tool_namespace": f"mcp__{OMNIMEDIA_MCP_SERVER_NAME}__*",
            "mounted_tools": mcp_patterns,
            "cordis_config": cordis_config,
            "cordis_patch_yaml": cordis_yaml,
            "dsh_cli_snippet": dsh_cli_snippet,
            "python_sdk_snippet": python_sdk_snippet,
            "strict_tools": self.export_deepseek_strict_tools(allowed_tools=allowed_tools),
        }

    # -----------------------------------------------------------------------
    # Wire Format (c): OpenAI / LiteLLM / Ollama Function-Calling Schema
    # -----------------------------------------------------------------------

    def export_openai_function_tools(
        self,
        allowed_tools: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        """Export standard OpenAI / LiteLLM / Ollama Chat Completions ``tools`` array."""
        if allowed_tools:
            cleaned = [strip_mcp_tool_prefix(str(t)) for t in allowed_tools if str(t).strip()]
            exported = ag.export_openai_tools(cleaned)
            if exported:
                return exported
        return ag.export_openai_tools()

    # -----------------------------------------------------------------------
    # Wire Format (d): Standard MCP (2024-11-05) JSON-RPC 2.0 Dispatcher
    # -----------------------------------------------------------------------

    def list_mcp_resources(self) -> list[dict[str, Any]]:
        """Expose Domain Ontology entities (6 Domains · 16 Entities) & Studio architecture as MCP resources."""
        resources: list[dict[str, Any]] = [
            {
                "uri": "omnimedia://harness/architecture",
                "name": "OmniMedia Universal Agent Harness Architecture",
                "description": "4-driver Universal Agent Harness status, tool bridge counts, and permission policy.",
                "mimeType": "application/json",
            }
        ]
        try:
            from packages.domain_ontology import facade as ontology  # type: ignore[import-not-found]

            entities: list[dict[str, Any]] = []
            if hasattr(ontology, "list_entity_models"):
                entities = list(ontology.list_entity_models())
            elif hasattr(ontology, "list_entities"):
                entities = list(ontology.list_entities())
            elif hasattr(ontology, "get_ontology_overview"):
                ov = ontology.get_ontology_overview()
                entities = list(ov.get("entities") or [])

            for ent in entities:
                if not isinstance(ent, dict):
                    continue
                ekey = str(ent.get("entity_key") or ent.get("key") or "")
                if not ekey:
                    continue
                dname = str(ent.get("display_name") or ekey)
                desc = str(ent.get("description") or f"Live Domain Ontology entity {ekey}")
                resources.append(
                    {
                        "uri": f"omnimedia://ontology/entities/{ekey}",
                        "name": f"Entity · {dname} (@{ekey})",
                        "description": desc,
                        "mimeType": "application/json",
                        "annotations": {
                            "entityKey": ekey,
                            "domainKey": str(ent.get("domain_key") or ""),
                            "tableName": str(ent.get("table_name") or ""),
                            "studioView": str(ent.get("studio_view") or ""),
                            "instanceCount": int(ent.get("instance_count") or 0),
                        },
                    }
                )
        except Exception:
            pass
        return resources

    def read_mcp_resource(self, uri: str) -> dict[str, Any]:
        """Read a single MCP resource URI (Domain Ontology entity instances or harness metadata)."""
        clean_uri = str(uri or "").strip()
        if clean_uri.startswith("omnimedia://ontology/entities/"):
            ekey = clean_uri.split("omnimedia://ontology/entities/", 1)[1].strip("/")
            try:
                from packages.domain_ontology import facade as ontology  # type: ignore[import-not-found]

                schema_obj: Any = {}
                if hasattr(ontology, "get_entity_model"):
                    schema_obj = ontology.get_entity_model(ekey)
                elif hasattr(ontology, "get_entity"):
                    schema_obj = ontology.get_entity(ekey)
                instances: Any = []
                if hasattr(ontology, "list_entity_instances"):
                    instances = ontology.list_entity_instances(ekey, limit=15)
                payload = {"entity_key": ekey, "schema": schema_obj, "instances": instances}
                return {
                    "contents": [
                        {
                            "uri": clean_uri,
                            "mimeType": "application/json",
                            "text": json.dumps(payload, ensure_ascii=False),
                        }
                    ]
                }
            except Exception as exc:
                return {
                    "contents": [
                        {
                            "uri": clean_uri,
                            "mimeType": "application/json",
                            "text": json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False),
                        }
                    ]
                }

        summary = {
            "server": OMNIMEDIA_MCP_SERVER_NAME,
            "version": OMNIMEDIA_MCP_SERVER_VERSION,
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "toolCount": len(self.list_tools(include_schema=False)),
            "slashCommands": list_slash_command_specs(),
        }
        return {
            "contents": [
                {
                    "uri": clean_uri or "omnimedia://harness/architecture",
                    "mimeType": "application/json",
                    "text": json.dumps(summary, ensure_ascii=False),
                }
            ]
        }

    def handle_mcp_jsonrpc(
        self,
        rpc_request: dict[str, Any],
        *,
        permission_mode: str = "auto_approve",
        session_id: str | None = None,
        ui_context: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Standard MCP (``2024-11-05``) JSON-RPC 2.0 protocol dispatcher.

        Supports:
        - ``initialize``
        - ``notifications/initialized``
        - ``ping``
        - ``tools/list``
        - ``tools/call``
        - ``resources/list``
        - ``resources/read``
        - ``prompts/list``
        """
        if not isinstance(rpc_request, dict):
            return {
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": -32600, "message": "Invalid Request: expected JSON-RPC 2.0 object."},
            }

        req_id = rpc_request.get("id")
        method = str(rpc_request.get("method") or "").strip()
        params = rpc_request.get("params") if isinstance(rpc_request.get("params"), dict) else {}

        eff_perm = normalize_permission_mode(
            str(params.get("_permission_mode") or rpc_request.get("permission_mode") or permission_mode)
        )

        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {
                        "tools": {"listChanged": True},
                        "resources": {"subscribe": False, "listChanged": True},
                        "prompts": {"listChanged": True},
                    },
                    "serverInfo": {
                        "name": "omnimedia-studio-universal-harness",
                        "title": "OmniMedia Studio · Universal Agent Harness & Domain Ontology MCP Server",
                        "version": OMNIMEDIA_MCP_SERVER_VERSION,
                    },
                    "instructions": (
                        "OmniMedia Studio MCP Server exposing all 64+ studio capability tools and "
                        "6-Domain / 16-Entity live Ontology instances."
                    ),
                },
            }

        if method in ("notifications/initialized", "initialized"):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"acknowledged": True},
            }

        if method == "ping":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {},
            }

        if method == "tools/list":
            manifest = ag.export_mcp_manifest()
            mcp_tools: list[dict[str, Any]] = []
            for t in manifest.get("tools", []):
                t_copy = dict(t)
                t_name = str(t_copy.get("name") or "")
                ann = dict(t_copy.get("annotations") or {})
                mut = classify_tool_mutability(t_name, None, str(ann.get("traditionalApi") or ""))
                ann["mutability"] = mut
                ann["readOnlyHint"] = mut == "read_only"
                ann["destructiveHint"] = False
                t_copy["annotations"] = ann
                mcp_tools.append(t_copy)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "tools": mcp_tools,
                },
            }

        if method == "tools/call":
            tool_name = str(params.get("name") or "").strip()
            if not tool_name:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32602, "message": "Invalid params: 'name' is required for tools/call."},
                }
            tool_args = params.get("arguments") if "arguments" in params else {}
            call_res = self.execute_bridged_tool(
                tool_name,
                tool_args,
                permission_mode=eff_perm,
                session_id=session_id or params.get("_session_id"),
                ui_context=ui_context or (params.get("_ui_context") if isinstance(params.get("_ui_context"), dict) else None),
                mode="mcp_rpc",
            )
            text_payload = json.dumps(call_res.get("result", call_res), ensure_ascii=False)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [
                        {
                            "type": "text",
                            "text": text_payload,
                        }
                    ],
                    "structuredContent": call_res,
                    "isError": not bool(call_res.get("ok")),
                },
            }

        if method == "resources/list":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "resources": self.list_mcp_resources(),
                },
            }

        if method == "resources/read":
            uri = str(params.get("uri") or "")
            if not uri:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32602, "message": "Invalid params: 'uri' is required for resources/read."},
                }
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": self.read_mcp_resource(uri),
            }

        if method == "prompts/list":
            manifest = ag.export_mcp_manifest()
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "prompts": list(manifest.get("prompts") or []),
                },
            }

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {
                "code": -32601,
                "message": f"Method not found: {method!r}. Supported: initialize, tools/list, tools/call, resources/list, resources/read, prompts/list.",
            },
        }


_BRIDGE_SINGLETON = UnifiedToolBridge()


def get_tool_bridge() -> UnifiedToolBridge:
    """Return the shared ``UnifiedToolBridge`` singleton."""
    return _BRIDGE_SINGLETON
