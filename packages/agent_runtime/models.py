"""Domain dataclasses, category taxonomy, and OpenAI / MCP schema serializers for ``packages.agent_runtime``."""

from __future__ import annotations

import inspect
from dataclasses import dataclass, field
from typing import Any, Callable

TOOL_CATEGORIES: dict[str, dict[str, str]] = {
    "signal_ingestion": {
        "key": "signal_ingestion",
        "label": "情报与热点采集",
        "icon": "📡",
        "description": "多平台热榜抓取、AIHOT 信号筛选与三刊编译、创作者订阅同步与网页去噪提取",
    },
    "media_harvesting": {
        "key": "media_harvesting",
        "label": "视频与B-Roll素材抓取",
        "icon": "📥",
        "description": "yt-dlp 1800+ 站点探测与无水印下载、多源 B-Roll 检索、FFmpeg 智能分镜切片与去重清洗",
    },
    "research_replication": {
        "key": "research_replication",
        "label": "深度调研与爆款拆解",
        "icon": "🔬",
        "description": "STORM 三视角深度调研、主题证据档案、爆款图文/视频骨架拆解、反同质化重写与原创度审计",
    },
    "editorial_visuals": {
        "key": "editorial_visuals",
        "label": "专栏写作与视觉图表",
        "icon": "✍️",
        "description": "四角色深度专栏写作、HKR 传播力评分、公众号内联 HTML、五端文案改写、小红书 3:4 套卡与数据图表渲染",
    },
    "av_nle_production": {
        "key": "av_nle_production",
        "label": "播客·多轨视频与剪映",
        "icon": "🎬",
        "description": "神经网络 TTS 配音、多轨短视频成片、多比例封面套件、阿泽×知夏双人播客、数字人画中画与剪映专业版草稿导出",
    },
    "scheduling_distribution": {
        "key": "scheduling_distribution",
        "label": "标题实验·排期与五端分发",
        "icon": "🚀",
        "description": "爆款 A/B 标题 CTR 评分实验、内容日历看板排期、五端平台广告法合规校验、多端发布包导出与全自动 Autopilot DAG",
    },
}


def compute_schema_defaults(schema: dict[str, Any], overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    """Compute default argument dictionary from a JSON Schema object definition."""
    defaults: dict[str, Any] = {}
    props = schema.get("properties") if isinstance(schema, dict) else None
    if isinstance(props, dict):
        for key, prop in props.items():
            if isinstance(prop, dict) and "default" in prop:
                defaults[key] = prop["default"]
    if isinstance(overrides, dict):
        for key, val in overrides.items():
            defaults[key] = val
    return defaults


@dataclass
class ToolSpec:
    """Metadata, JSON Schema contract, traditional studio mapping, and Python callable for a registered Tool."""

    name: str
    display_name: str
    category: str
    package_name: str
    description: str
    parameters_schema: dict[str, Any]
    traditional_api: str
    traditional_view: str
    handler: Callable[..., Any]
    default_example: dict[str, Any] = field(default_factory=dict)

    @property
    def is_async(self) -> bool:
        return inspect.iscoroutinefunction(self.handler)

    def default_arguments(self) -> dict[str, Any]:
        return compute_schema_defaults(self.parameters_schema, self.default_example)

    def to_dict(self, include_schema: bool = True) -> dict[str, Any]:
        cat_meta = TOOL_CATEGORIES.get(self.category, {})
        payload: dict[str, Any] = {
            "name": self.name,
            "display_name": self.display_name,
            "category": self.category,
            "category_label": cat_meta.get("label", self.category),
            "category_icon": cat_meta.get("icon", "🛠️"),
            "package_name": self.package_name,
            "description": self.description,
            "traditional_api": self.traditional_api,
            "traditional_view": self.traditional_view,
            "is_async": self.is_async,
            "default_arguments": self.default_arguments(),
        }
        if include_schema:
            payload["parameters_schema"] = self.parameters_schema
        return payload

    def to_openai_tool(self) -> dict[str, Any]:
        """Export standard OpenAI Chat Completions Function-Calling tool definition."""
        schema = dict(self.parameters_schema or {"type": "object", "properties": {}})
        if "type" not in schema:
            schema["type"] = "object"
        if "properties" not in schema:
            schema["properties"] = {}
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": schema,
            },
        }

    def to_mcp_tool(self) -> dict[str, Any]:
        """Export Model Context Protocol (MCP) tool descriptor."""
        schema = dict(self.parameters_schema or {"type": "object", "properties": {}})
        if "type" not in schema:
            schema["type"] = "object"
        if "properties" not in schema:
            schema["properties"] = {}
        return {
            "name": self.name,
            "title": self.display_name,
            "description": self.description,
            "inputSchema": schema,
            "annotations": {
                "category": self.category,
                "packageName": self.package_name,
                "traditionalApi": self.traditional_api,
                "traditionalView": self.traditional_view,
            },
        }


@dataclass
class SkillSpec:
    """Composable multi-tool Skill specification loaded from SKILL.md or SQLite custom_skills."""

    name: str
    display_name: str
    category: str
    description: str
    bound_tools: list[str] = field(default_factory=list)
    pipeline_steps: list[dict[str, Any]] = field(default_factory=list)
    instructions_md: str = ""
    source_type: str = "creator_builtin"  # "creator_builtin" | "khazix_industry" | "user_custom"
    file_path: str = ""
    tags: list[str] = field(default_factory=list)
    created_at: str = ""
    updated_at: str = ""

    def to_dict(self, include_instructions: bool = True) -> dict[str, Any]:
        cat_meta = TOOL_CATEGORIES.get(self.category, {})
        payload: dict[str, Any] = {
            "name": self.name,
            "display_name": self.display_name,
            "category": self.category,
            "category_label": cat_meta.get("label", self.category),
            "category_icon": cat_meta.get("icon", "🧩"),
            "description": self.description,
            "bound_tools": list(self.bound_tools),
            "tool_count": len(self.bound_tools),
            "pipeline_steps": list(self.pipeline_steps),
            "step_count": len(self.pipeline_steps),
            "executable_traditional": len(self.pipeline_steps) > 0 or len(self.bound_tools) > 0,
            "executable_agent": True,
            "source_type": self.source_type,
            "editable": self.source_type == "user_custom",
            "file_path": self.file_path,
            "tags": list(self.tags),
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }
        if include_instructions:
            payload["instructions_md"] = self.instructions_md
        else:
            preview = (self.instructions_md or "").strip()
            payload["instructions_preview"] = preview[:320] + ("…" if len(preview) > 320 else "")
        return payload

    def to_mcp_prompt(self) -> dict[str, Any]:
        """Export Skill as an MCP Prompt template for external AI clients."""
        return {
            "name": self.name,
            "title": self.display_name,
            "description": self.description,
            "arguments": [
                {
                    "name": "topic",
                    "description": "核心创作主题、关键词或待解析的视频/文章链接",
                    "required": True,
                },
                {
                    "name": "platform",
                    "description": "目标首发平台（wechat_mp / xiaohongshu / douyin / bilibili / wechat_channels）",
                    "required": False,
                },
            ],
            "boundTools": list(self.bound_tools),
            "sourceType": self.source_type,
        }
