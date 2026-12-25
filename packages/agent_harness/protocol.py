"""Vendor-neutral Universal Agent Harness protocol, permission modes, slash command parser, and driver ABC.

Architectural Principle:
    ``Agent = Model + Harness`` & ``Everything is a Plugin``

This module defines the unified wire contract across:
1. Anthropic Claude Agent SDK (``claude_agent_sdk`` — In-Process SDK MCP + HookMatcher)
2. DeepSeek Harness (``deepseek_harness`` / ``dsh`` — Cordis DI Plugin Patch + V4/R1 Thinking-Mode Tool Loop)
3. Universal OpenAI-Compatible + MCP Runtime (``universal_openai_mcp`` — OpenAI / Qwen / GLM / Kimi / Gemini / Ollama)
4. Local Deterministic Ontology Planner (``local_deterministic`` — Zero-key offline DAG + ``@Entity:ID`` resolver)
"""

from __future__ import annotations

import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Literal

HarnessDriverId = Literal[
    "auto",
    "claude_agent_sdk",
    "deepseek_harness",
    "universal_openai_mcp",
    "local_deterministic",
]

HarnessPermissionMode = Literal[
    "read_only",
    "workspace_write",
    "auto_approve",
]

ReasoningEffort = Literal[
    "low",
    "medium",
    "high",
    "max",
]

ToolMutability = Literal[
    "read_only",
    "workspace_write",
    "external_publish",
]

HARNESS_DRIVER_IDS: tuple[str, ...] = (
    "auto",
    "claude_agent_sdk",
    "deepseek_harness",
    "universal_openai_mcp",
    "local_deterministic",
)

CONCRETE_DRIVER_IDS: tuple[str, ...] = (
    "claude_agent_sdk",
    "deepseek_harness",
    "universal_openai_mcp",
    "local_deterministic",
)

HARNESS_PERMISSION_MODES: tuple[str, ...] = (
    "read_only",
    "workspace_write",
    "auto_approve",
)

REASONING_EFFORT_LEVELS: tuple[str, ...] = (
    "low",
    "medium",
    "high",
    "max",
)

REASONING_TOKEN_BUDGETS: dict[str, int] = {
    "low": 1024,
    "medium": 4096,
    "high": 8192,
    "max": 16384,
}

_DRIVER_ALIASES: dict[str, str] = {
    "auto": "auto",
    "smart": "auto",
    "default": "auto",
    "claude_agent_sdk": "claude_agent_sdk",
    "claude_sdk": "claude_agent_sdk",
    "claude-agent-sdk": "claude_agent_sdk",
    "claude": "claude_agent_sdk",
    "anthropic": "claude_agent_sdk",
    "deepseek_harness": "deepseek_harness",
    "deepseek-harness": "deepseek_harness",
    "deepseek": "deepseek_harness",
    "dsh": "deepseek_harness",
    "cordis": "deepseek_harness",
    "universal_openai_mcp": "universal_openai_mcp",
    "openai_mcp": "universal_openai_mcp",
    "openai": "universal_openai_mcp",
    "openai_compatible": "universal_openai_mcp",
    "ollama": "universal_openai_mcp",
    "qwen": "universal_openai_mcp",
    "glm": "universal_openai_mcp",
    "kimi": "universal_openai_mcp",
    "gemini": "universal_openai_mcp",
    "mcp": "universal_openai_mcp",
    "local_deterministic": "local_deterministic",
    "local": "local_deterministic",
    "deterministic": "local_deterministic",
    "offline": "local_deterministic",
    "smart_intent_planner": "local_deterministic",
}

_PERMISSION_ALIASES: dict[str, str] = {
    "read_only": "read_only",
    "readonly": "read_only",
    "read-only": "read_only",
    "plan": "read_only",
    "inspect": "read_only",
    "workspace_write": "workspace_write",
    "workspace-write": "workspace_write",
    "write": "workspace_write",
    "accept_edits": "workspace_write",
    "acceptedits": "workspace_write",
    "default": "workspace_write",
    "auto_approve": "auto_approve",
    "auto-approve": "auto_approve",
    "auto": "auto_approve",
    "bypass": "auto_approve",
    "bypasspermissions": "auto_approve",
    "bypass_permissions": "auto_approve",
    "full": "auto_approve",
}

_EFFORT_ALIASES: dict[str, str] = {
    "low": "low",
    "minimal": "low",
    "fast": "low",
    "medium": "medium",
    "med": "medium",
    "normal": "medium",
    "default": "medium",
    "high": "high",
    "deep": "high",
    "max": "max",
    "xhigh": "max",
    "ultra": "max",
}

# Pure read-only / inspection / validation tools that do not mutate workspace rows or files
PURE_READ_ONLY_TOOLS: frozenset[str] = frozenset(
    {
        "query_hot_trends",
        "rank_aihot_signals",
        "probe_video_url",
        "search_broll_footage",
        "audit_content_originality",
        "evaluate_article_hkr",
        "validate_five_platform_compliance",
        "list_ecosystem_connectors",
        "list_and_inspect_articles",
        "inspect_omnicut_timeline",
        "export_ecosystem_blueprints",
        "list_business_domains_and_entities",
        "query_entity_instances",
    }
)

# Multi-action tools that are read-only only when ``action`` is an inspection verb
_ACTION_READ_ONLY_VERBS: dict[str, frozenset[str]] = {
    "manage_material_library": frozenset({"", "list", "query", "get", "search", "stats", "inspect"}),
    "manage_studio_settings_and_prompts": frozenset(
        {"", "get_persona", "get_settings", "list_prompts", "get_prompt", "inspect", "list", "get"}
    ),
    "manage_creator_subscription": frozenset({"list", "get", "inspect", "status"}),
    "manage_cron_automation_rule": frozenset({"list", "get", "inspect", "status"}),
    "configure_and_probe_connector": frozenset({"probe", "probe_all", "list", "get", "status", "inspect"}),
}

# External account / live distribution tools gated in workspace_write unless auto_approve
EXTERNAL_PUBLISH_TOOLS: frozenset[str] = frozenset(
    {
        "dispatch_platform_publish_job",
    }
)


def normalize_driver_id(value: str | None, default: str = "auto") -> str:
    """Normalize a driver identifier or alias to one of ``HARNESS_DRIVER_IDS``."""
    raw = str(value or "").strip().lower()
    if not raw:
        return default
    return _DRIVER_ALIASES.get(raw, default if default in HARNESS_DRIVER_IDS else "auto")


def normalize_permission_mode(value: str | None, default: str = "auto_approve") -> str:
    """Normalize a permission mode string or Claude/dsh alias to ``HarnessPermissionMode``."""
    raw = str(value or "").strip().lower()
    if not raw:
        return default
    return _PERMISSION_ALIASES.get(raw, default if default in HARNESS_PERMISSION_MODES else "auto_approve")


def normalize_reasoning_effort(value: str | None, default: str = "medium") -> str:
    """Normalize reasoning effort level to ``low | medium | high | max``."""
    raw = str(value or "").strip().lower()
    if not raw:
        return default
    return _EFFORT_ALIASES.get(raw, default if default in REASONING_EFFORT_LEVELS else "medium")


def strip_mcp_tool_prefix(tool_name: str) -> str:
    """Convert ``mcp__omnimedia__<tool>`` or ``omnimedia__<tool>`` back to canonical ``<tool>``."""
    clean = str(tool_name or "").strip()
    for prefix in ("mcp__omnimedia__", "mcp__omnimedia_studio__", "omnimedia__", "omnimedia."):
        if clean.startswith(prefix):
            return clean[len(prefix) :]
    return clean


def classify_tool_mutability(
    tool_name: str,
    arguments: dict[str, Any] | None = None,
    traditional_api: str = "",
) -> ToolMutability:
    """Classify a tool invocation as ``read_only``, ``workspace_write``, or ``external_publish``."""
    canonical = strip_mcp_tool_prefix(tool_name)
    args = arguments if isinstance(arguments, dict) else {}

    # Delegate through ontology bound-action wrapper to inspect target tool's mutability
    if canonical == "act_on_entity_instance":
        inner_tool = str(args.get("tool_name") or "").strip()
        inner_args = args.get("arguments") if isinstance(args.get("arguments"), dict) else {}
        if inner_tool and inner_tool != "act_on_entity_instance":
            return classify_tool_mutability(inner_tool, inner_args)
        return "workspace_write"

    if canonical in EXTERNAL_PUBLISH_TOOLS:
        # Dry-run or package-only mode is workspace_write; live external dispatch is external_publish
        if args.get("dry_run") is True:
            return "workspace_write"
        return "external_publish"

    if canonical in _ACTION_READ_ONLY_VERBS:
        action = str(args.get("action") or "").strip().lower()
        # For configure_and_probe_connector, setting endpoint_url mutates SQLite settings
        if canonical == "configure_and_probe_connector" and (
            args.get("endpoint_url") or args.get("base_url") or "enabled" in args
        ):
            return "workspace_write"
        if action in _ACTION_READ_ONLY_VERBS[canonical]:
            return "read_only"
        return "workspace_write"

    if canonical in PURE_READ_ONLY_TOOLS:
        return "read_only"

    api_upper = str(traditional_api or "").strip().upper()
    if api_upper.startswith("GET "):
        return "read_only"

    return "workspace_write"


def is_tool_allowed_under_permission(
    tool_name: str,
    permission_mode: str,
    arguments: dict[str, Any] | None = None,
    traditional_api: str = "",
) -> tuple[bool, ToolMutability, str]:
    """Evaluate ``PreToolUse`` permission policy prior to executing a bridged tool.

    Returns:
        ``(allowed, mutability, reason)``
    """
    eff_mode = normalize_permission_mode(permission_mode)
    canonical = strip_mcp_tool_prefix(tool_name)
    mutability = classify_tool_mutability(canonical, arguments, traditional_api)

    if eff_mode == "auto_approve":
        return True, mutability, "Allowed under auto_approve permission mode."

    if eff_mode == "read_only":
        if mutability == "read_only":
            return True, mutability, "Read-only tool permitted in read_only mode."
        return (
            False,
            mutability,
            (
                f"PreToolUse Guardrail Blocked: Tool '{canonical}' has mutability '{mutability}' "
                f"(API: {traditional_api or 'mutating'}) and cannot execute while permission_mode='read_only'. "
                "Switch to 'workspace_write' or 'auto_approve' (or run `/permission auto_approve`) to allow mutations."
            ),
        )

    # workspace_write allows read_only + workspace_write, blocks live external_publish unless dry_run
    if mutability == "external_publish":
        if isinstance(arguments, dict) and bool(arguments.get("live_dispatch") or arguments.get("execute_live")):
            return (
                False,
                mutability,
                (
                    f"PreToolUse Guardrail Blocked: External live publish tool '{canonical}' "
                    "requires permission_mode='auto_approve'."
                ),
            )
    return True, mutability, f"Allowed under {eff_mode} permission mode."


# ---------------------------------------------------------------------------
# Slash Command Protocol (/plan, /goal, /compact, /permission, /driver)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SlashCommandSpec:
    """Formal specification for a cross-harness slash command (Claude Code & DeepSeek dsh compatible)."""

    command: str
    syntax: str
    summary: str
    description: str
    requires_argument: bool = False
    examples: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "command": f"/{self.command}",
            "name": self.command,
            "syntax": self.syntax,
            "summary": self.summary,
            "description": self.description,
            "requires_argument": self.requires_argument,
            "examples": list(self.examples),
        }


SLASH_COMMAND_SPECS: dict[str, SlashCommandSpec] = {
    "plan": SlashCommandSpec(
        command="plan",
        syntax="/plan <goal>",
        summary="只读架构规划模式（生成多步原子工具 DAG 与实体绑定预案，不执行写操作）",
        description=(
            "切换当前轮次至只读规划模式 (read_only)，解析 @Entity:ID 实体上下文并生成多步工具调用 DAG、"
            "参数映射与影响工坊预览，不实际修改数据库或媒体文件。"
        ),
        requires_argument=True,
        examples=(
            "/plan 围绕 AI 一人自媒体工作流立项一源三端战役并排入明日日历",
            "/plan 把 @EditorialArticle:1 切换为文颜青金石主题并生成小红书图卡",
        ),
    ),
    "goal": SlashCommandSpec(
        command="goal",
        syntax="/goal <mission>",
        summary="全自主多阶段战役模式（联动 1+6 总控编排或深度推理多轮闭环直至目标达成）",
        description=(
            "启动长程目标驱动战役模式 (Goal-Driven Autonomous Mission)，自动拆解跨工坊交付里程碑、"
            "提升推理深度与最大轮数，并在本地确定性引擎下直接调动 OmniSuperAgent 1+6 专职子智能体协同交付。"
        ),
        requires_argument=True,
        examples=(
            "/goal 围绕 DeepSeek V4 与 Claude Agent SDK 产出一套深度长文、对比图表与五端排期",
        ),
    ),
    "compact": SlashCommandSpec(
        command="compact",
        syntax="/compact [focus]",
        summary="会话上下文压缩检查点（提炼历史消息与已产出资产引用，降低长会话 Token 开销）",
        description=(
            "对当前会话历史消息与工具执行轨迹进行结构化摘要压缩，保留关键交付物 ID 与 @Entity:ID 实体锚点，"
            "写入检查点摘要并返回上下文瘦身统计。"
        ),
        requires_argument=False,
        examples=(
            "/compact",
            "/compact 保留已产出的文章 ID 与时间轴工程上下文",
        ),
    ),
    "permission": SlashCommandSpec(
        command="permission",
        syntax="/permission <read_only|workspace_write|auto_approve> [prompt]",
        summary="即时切换 PreToolUse 工具权限护栏档位（支持单独切换或携带后续指令执行）",
        description=(
            "更新通用 Harness 的 PreToolUse 权限拦截模式：read_only 拦截所有写库/渲染工具；"
            "workspace_write 允许本地工作台创作；auto_approve 全自动放行平台全部原子工具。"
        ),
        requires_argument=True,
        examples=(
            "/permission read_only",
            "/permission auto_approve",
            "/permission read_only 帮我写一篇深度专栏文章",
        ),
    ),
    "driver": SlashCommandSpec(
        command="driver",
        syntax="/driver <auto|claude_agent_sdk|deepseek_harness|universal_openai_mcp|local_deterministic> [prompt]",
        summary="即时切换底层 Agent Harness 驱动底座（支持单独切换或单轮指定驱动运行）",
        description=(
            "在 Claude Agent SDK、DeepSeek Harness (dsh)、Universal OpenAI+MCP 与本地确定性本体引擎之间无缝热切换。"
        ),
        requires_argument=True,
        examples=(
            "/driver deepseek_harness",
            "/driver claude_agent_sdk",
            "/driver local_deterministic 检索本地 AI 热榜趋势",
        ),
    ),
}

_SLASH_RE = re.compile(r"^\s*/([a-zA-Z_][a-zA-Z0-9_-]*)(?:\s+(.*))?$", flags=re.DOTALL)


@dataclass
class ParsedSlashCommand:
    """Normalized parse output when a prompt starts with a recognized slash command."""

    command: str
    raw_input: str
    argument: str = ""
    effective_prompt: str = ""
    override_permission_mode: str | None = None
    override_driver_id: str | None = None
    is_meta_only: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "command": f"/{self.command}",
            "name": self.command,
            "raw_input": self.raw_input,
            "argument": self.argument,
            "effective_prompt": self.effective_prompt,
            "override_permission_mode": self.override_permission_mode,
            "override_driver_id": self.override_driver_id,
            "is_meta_only": self.is_meta_only,
        }


def parse_slash_command(prompt: str) -> ParsedSlashCommand | None:
    """Parse ``/plan``, ``/goal``, ``/compact``, ``/permission``, or ``/driver`` prefixes across all drivers."""
    raw = str(prompt or "").strip()
    if not raw.startswith("/"):
        return None

    m = _SLASH_RE.match(raw)
    if not m:
        return None

    cmd_name = m.group(1).strip().lower().replace("-", "_")
    # Common aliases
    if cmd_name == "perm":
        cmd_name = "permission"
    elif cmd_name == "mission":
        cmd_name = "goal"
    elif cmd_name == "harness":
        cmd_name = "driver"

    if cmd_name not in SLASH_COMMAND_SPECS:
        return None

    rest = (m.group(2) or "").strip()

    if cmd_name == "plan":
        eff_goal = rest or "检视当前工作台上下文并规划多步创作工具执行方案"
        return ParsedSlashCommand(
            command="plan",
            raw_input=raw,
            argument=rest,
            effective_prompt=eff_goal,
            override_permission_mode="read_only",
            is_meta_only=False,
        )

    if cmd_name == "goal":
        eff_mission = rest or "围绕 AI 一人自媒体工作流完成跨模态全套内容创作与排期"
        return ParsedSlashCommand(
            command="goal",
            raw_input=raw,
            argument=rest,
            effective_prompt=eff_mission,
            is_meta_only=False,
        )

    if cmd_name == "compact":
        return ParsedSlashCommand(
            command="compact",
            raw_input=raw,
            argument=rest,
            effective_prompt=rest,
            is_meta_only=True,
        )

    if cmd_name == "permission":
        parts = rest.split(maxsplit=1) if rest else []
        mode_token = parts[0] if parts else ""
        follow_up = parts[1].strip() if len(parts) > 1 else ""
        if mode_token.lower() in _PERMISSION_ALIASES:
            norm_mode = normalize_permission_mode(mode_token)
        else:
            norm_mode = normalize_permission_mode(mode_token, default="read_only")
        return ParsedSlashCommand(
            command="permission",
            raw_input=raw,
            argument=mode_token or norm_mode,
            effective_prompt=follow_up,
            override_permission_mode=norm_mode,
            is_meta_only=(not bool(follow_up)),
        )

    if cmd_name == "driver":
        parts = rest.split(maxsplit=1) if rest else []
        drv_token = parts[0] if parts else "auto"
        follow_up = parts[1].strip() if len(parts) > 1 else ""
        norm_drv = normalize_driver_id(drv_token, default="auto")
        return ParsedSlashCommand(
            command="driver",
            raw_input=raw,
            argument=drv_token,
            effective_prompt=follow_up,
            override_driver_id=norm_drv,
            is_meta_only=(not bool(follow_up)),
        )

    return None


def list_slash_command_specs() -> list[dict[str, Any]]:
    """Return all built-in slash command specifications serialized for API & UI."""
    return [spec.to_dict() for spec in SLASH_COMMAND_SPECS.values()]


# ---------------------------------------------------------------------------
# Request / Result Envelopes & Driver ABC
# ---------------------------------------------------------------------------


@dataclass
class HarnessRunRequest:
    """Unified vendor-neutral execution request across all 4 Agent Harness drivers."""

    prompt: str
    session_id: str | None = None
    driver_id: str = "auto"
    provider: str = ""
    model: str = ""
    permission_mode: str = "auto_approve"
    reasoning_effort: str = "medium"
    max_turns: int = 6
    ui_context: dict[str, Any] = field(default_factory=dict)
    entity_refs: list[str] = field(default_factory=list)
    allowed_tools: list[str] | None = None
    allow_fallback: bool = True
    skill_name: str | None = None
    task_id: int | str | None = None
    extra_env: dict[str, str] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.prompt = str(self.prompt or "").strip()
        self.driver_id = normalize_driver_id(self.driver_id, default="auto")
        self.permission_mode = normalize_permission_mode(self.permission_mode, default="auto_approve")
        self.reasoning_effort = normalize_reasoning_effort(self.reasoning_effort, default="medium")
        self.max_turns = max(1, min(20, int(self.max_turns or 6)))
        if not isinstance(self.ui_context, dict):
            self.ui_context = {}
        if not isinstance(self.entity_refs, list):
            self.entity_refs = []
        else:
            self.entity_refs = [str(r).strip() for r in self.entity_refs if str(r).strip()]
        if self.allowed_tools is not None:
            cleaned = [strip_mcp_tool_prefix(str(t)) for t in self.allowed_tools if str(t).strip()]
            self.allowed_tools = cleaned or None

    @classmethod
    def from_dict(cls, payload: dict[str, Any] | "HarnessRunRequest") -> "HarnessRunRequest":
        if isinstance(payload, HarnessRunRequest):
            return payload
        data = dict(payload or {})
        raw_driver = (
            data.get("driver_id")
            or data.get("harness_driver")
            or data.get("driver")
            or "auto"
        )
        raw_turns = data.get("max_turns") or data.get("max_steps") or 6
        return cls(
            prompt=str(data.get("prompt") or ""),
            session_id=data.get("session_id"),
            driver_id=str(raw_driver),
            provider=str(data.get("provider") or ""),
            model=str(data.get("model") or ""),
            permission_mode=str(data.get("permission_mode") or "auto_approve"),
            reasoning_effort=str(data.get("reasoning_effort") or "medium"),
            max_turns=int(raw_turns),
            ui_context=dict(data.get("ui_context") or {}),
            entity_refs=list(data.get("entity_refs") or []),
            allowed_tools=list(data["allowed_tools"]) if isinstance(data.get("allowed_tools"), list) else None,
            allow_fallback=bool(data.get("allow_fallback", True)),
            skill_name=data.get("skill_name"),
            task_id=data.get("task_id"),
            extra_env=dict(data.get("extra_env") or {}),
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "prompt": self.prompt,
            "session_id": self.session_id,
            "driver_id": self.driver_id,
            "provider": self.provider,
            "model": self.model,
            "permission_mode": self.permission_mode,
            "reasoning_effort": self.reasoning_effort,
            "max_turns": self.max_turns,
            "ui_context": dict(self.ui_context),
            "entity_refs": list(self.entity_refs),
            "allowed_tools": list(self.allowed_tools) if self.allowed_tools is not None else None,
            "allow_fallback": self.allow_fallback,
            "skill_name": self.skill_name,
            "task_id": self.task_id,
        }


@dataclass
class HarnessRunResult:
    """Unified vendor-neutral execution response produced by any Agent Harness driver."""

    ok: bool
    session_id: str
    requested_driver: str
    executed_driver: str
    fallback_used: bool = False
    fallback_reason: str = ""
    provider: str = ""
    model: str = ""
    permission_mode: str = "auto_approve"
    slash_command: dict[str, Any] | None = None
    finish_reason: str = "stop"
    thinking_trace: list[str] = field(default_factory=list)
    plan_steps: list[dict[str, Any]] = field(default_factory=list)
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    resolved_entities: list[dict[str, Any]] = field(default_factory=list)
    ui_effects: dict[str, Any] = field(default_factory=dict)
    final_response: str = ""
    usage: dict[str, Any] = field(default_factory=dict)
    duration_ms: float = 0.0
    deliverables: list[dict[str, Any]] = field(default_factory=list)
    wire_artifacts: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        """Serialize to canonical ``HarnessRunResult`` dict plus backward-compatible Copilot keys."""
        return {
            "ok": bool(self.ok),
            "session_id": str(self.session_id or ""),
            "requested_driver": str(self.requested_driver or ""),
            "executed_driver": str(self.executed_driver or ""),
            "fallback_used": bool(self.fallback_used),
            "fallback_reason": str(self.fallback_reason or ""),
            "provider": str(self.provider or ""),
            "model": str(self.model or ""),
            "permission_mode": str(self.permission_mode or "auto_approve"),
            "slash_command": self.slash_command,
            "finish_reason": str(self.finish_reason or "stop"),
            "thinking_trace": list(self.thinking_trace),
            "plan_steps": list(self.plan_steps),
            "tool_calls": list(self.tool_calls),
            "resolved_entities": list(self.resolved_entities),
            "ui_effects": dict(self.ui_effects),
            "final_response": str(self.final_response or ""),
            "usage": dict(self.usage),
            "duration_ms": round(float(self.duration_ms or 0.0), 2),
            "deliverables": list(self.deliverables),
            "wire_artifacts": dict(self.wire_artifacts),
            # Seamless compatibility aliases for AiCopilotDrawer & /api/agent/chat consumers
            "reply_markdown": str(self.final_response or ""),
            "plan": list(self.plan_steps),
            "tool_traces": list(self.tool_calls),
            "engine_mode": str(self.executed_driver or ""),
        }


class AgentHarnessDriver(ABC):
    """Abstract Base Class for pluggable Agent Harness runtime drivers."""

    driver_id: str = ""
    display_name: str = ""
    vendor: str = ""
    architecture_paradigm: str = ""
    capabilities: dict[str, Any] = {}

    @abstractmethod
    def probe_health(self) -> dict[str, Any]:
        """Non-destructively probe SDK availability, CLI binary presence, and configured API keys."""

    @abstractmethod
    def run_turn(
        self,
        request: HarnessRunRequest,
        *,
        bridge: Any = None,
        resolved_ontology: dict[str, Any] | None = None,
        parsed_slash: ParsedSlashCommand | None = None,
    ) -> HarnessRunResult:
        """Execute a single multi-step Agent Harness turn using the unified tool bridge."""

    def describe(self) -> dict[str, Any]:
        """Return full driver descriptor combining static paradigm metadata and live health probe."""
        health = self.probe_health()
        return {
            "driver_id": self.driver_id,
            "id": self.driver_id,
            "display_name": self.display_name,
            "name": self.display_name,
            "vendor": self.vendor,
            "architecture_paradigm": self.architecture_paradigm,
            "capabilities": dict(self.capabilities),
            "health": health,
            "available": bool(health.get("available", False)),
            "ready_for_live_execution": bool(health.get("ready_for_live_execution", False)),
            "status": str(health.get("status") or "unknown"),
            "reason": str(health.get("reason") or ""),
            "default_model": str(health.get("default_model") or ""),
        }
