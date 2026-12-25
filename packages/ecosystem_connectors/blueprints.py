"""Exportable bidirectional integration blueprints for n8n, Dify OpenAPI 3.1, MCP Clients, and Docker Compose."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from packages.core.config import BASE_DIR


def build_dify_openapi_schema(base_url: str = "http://127.0.0.1:8000") -> dict[str, Any]:
    """Generate a Dify-compatible OpenAPI 3.1.0 Custom Tool Schema wrapping OmniMedia Studio endpoints."""
    server_url = (base_url or "http://127.0.0.1:8000").rstrip("/")
    return {
        "openapi": "3.1.0",
        "info": {
            "title": "OmniMedia Studio 声浪工坊 — 全栈自媒体一体化工具包",
            "version": "3.0.0",
            "description": (
                "面向 Dify Agent / Workflow 的自定义 OpenAPI 3.1 工具集："
                "封装全网热榜雷达、AIHOT 情报筛选、深度微信公众号成文、多轨短视频合成、"
                "一源三端精品流水线、16大开源巨无霸接入点与五端合规矩阵发布。"
            ),
        },
        "servers": [
            {
                "url": server_url,
                "description": "OmniMedia Studio Local / Self-Hosted API Gateway",
            }
        ],
        "paths": {
            "/api/crawlers/trends": {
                "get": {
                    "operationId": "fetch_omnimedia_hot_trends",
                    "summary": "获取多平台实时热榜选题",
                    "description": "检索微博、知乎、B站、抖音、小红书、36氪、GitHub 等多源实时热榜趋势。",
                    "parameters": [
                        {
                            "name": "platform",
                            "in": "query",
                            "required": False,
                            "description": "可选平台标识，如 bilibili / weibo / zhihu / github / hn",
                            "schema": {"type": "string"},
                        },
                        {
                            "name": "limit",
                            "in": "query",
                            "required": False,
                            "description": "返回热榜条数上限（默认 15）",
                            "schema": {"type": "integer", "default": 15},
                        },
                    ],
                    "responses": {
                        "200": {
                            "description": "热榜趋势列表",
                            "content": {"application/json": {"schema": {"type": "object"}}},
                        }
                    },
                }
            },
            "/api/aihot/items": {
                "get": {
                    "operationId": "fetch_aihot_curated_signals",
                    "summary": "获取 AIHOT 高分精选行业情报",
                    "description": "拉取经过多维打分与去重聚类后的 AI 行业一手高价值信号。",
                    "parameters": [
                        {
                            "name": "selected_only",
                            "in": "query",
                            "required": False,
                            "schema": {"type": "boolean", "default": True},
                        },
                        {
                            "name": "limit",
                            "in": "query",
                            "required": False,
                            "schema": {"type": "integer", "default": 10},
                        },
                    ],
                    "responses": {
                        "200": {
                            "description": "精选情报列表",
                            "content": {"application/json": {"schema": {"type": "object"}}},
                        }
                    },
                }
            },
            "/api/editorial/articles/generate": {
                "post": {
                    "operationId": "generate_wechat_deep_article",
                    "summary": "四角色协同生成深度公众号专栏文章",
                    "description": "驱动主编×调研员×主笔×审校四角色生成带内联 CSS 排版与 HKR 传播力评分的深度图文。",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "required": ["topic"],
                                    "properties": {
                                        "topic": {
                                            "type": "string",
                                            "description": "核心创作选题或拆解命题",
                                        },
                                        "theme": {
                                            "type": "string",
                                            "default": "vermilion_editorial",
                                            "description": "公众号排版主题标识",
                                        },
                                        "target_words": {
                                            "type": "integer",
                                            "default": 2200,
                                            "description": "目标字数",
                                        },
                                    },
                                }
                            }
                        },
                    },
                    "responses": {
                        "200": {
                            "description": "生成的专栏文章与微信公众号内联 HTML",
                            "content": {"application/json": {"schema": {"type": "object"}}},
                        }
                    },
                }
            },
            "/api/video/projects": {
                "post": {
                    "operationId": "create_multitrack_video_project",
                    "summary": "创建多轨短视频/长视频分镜工程",
                    "description": "创建支持 9:16 抖音竖屏或 16:9 B站横屏的多轨分镜配音字幕工程。",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "required": ["title"],
                                    "properties": {
                                        "title": {"type": "string", "description": "视频标题"},
                                        "topic": {"type": "string", "description": "视频核心主题"},
                                        "aspect_ratio": {
                                            "type": "string",
                                            "default": "9:16",
                                            "enum": ["9:16", "16:9", "3:4", "1:1"],
                                        },
                                        "target_platform": {
                                            "type": "string",
                                            "default": "douyin",
                                        },
                                        "voice_id": {
                                            "type": "string",
                                            "default": "zh-CN-YunxiNeural",
                                        },
                                    },
                                }
                            }
                        },
                    },
                    "responses": {
                        "200": {
                            "description": "创建的视频工程记录",
                            "content": {"application/json": {"schema": {"type": "object"}}},
                        }
                    },
                }
            },
            "/api/publish/execute": {
                "post": {
                    "operationId": "execute_five_platform_matrix_publish",
                    "summary": "执行五端广告法合规校验与矩阵发布包导出",
                    "description": "面向微信公众号、小红书、抖音、B站、微信视频号执行合规修复与离线/在线分发。",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "article_id": {"type": "integer", "default": 0},
                                        "video_id": {"type": "integer", "default": 0},
                                        "platforms": {
                                            "type": "array",
                                            "items": {"type": "string"},
                                            "default": [
                                                "wechat_mp",
                                                "xiaohongshu",
                                                "douyin",
                                                "bilibili",
                                                "wechat_channels",
                                            ],
                                        },
                                        "auto_fix": {"type": "boolean", "default": True},
                                    },
                                }
                            }
                        },
                    },
                    "responses": {
                        "200": {
                            "description": "五端合规审计报告与发布包路径",
                            "content": {"application/json": {"schema": {"type": "object"}}},
                        }
                    },
                }
            },
            "/api/agent/super-mission": {
                "post": {
                    "operationId": "dispatch_omni_super_agent_mission",
                    "summary": "调用超级总控自媒体 Agent（6大专职子智能体协同）",
                    "description": "向总控主编 Agent 下达高层自媒体战役指令，自动协调情报猎手、素材捕手、反同质化总编、图文主编、播客剪映制片人与矩阵运营官。",
                    "requestBody": {
                        "required": True,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "required": ["prompt"],
                                    "properties": {
                                        "prompt": {"type": "string", "description": "创作任务自然语言指令"},
                                        "deliverables_profile": {
                                            "type": "string",
                                            "default": "full_omnimedia",
                                        },
                                        "prefer_external_connectors": {
                                            "type": "boolean",
                                            "default": True,
                                        },
                                    },
                                }
                            }
                        },
                    },
                    "responses": {
                        "200": {
                            "description": "超级总控 Agent 协同交付结果",
                            "content": {"application/json": {"schema": {"type": "object"}}},
                        }
                    },
                }
            },
            "/api/connectors/{connector_id}/invoke": {
                "post": {
                    "operationId": "invoke_flagship_giant_connector",
                    "summary": "调用 16 大开源巨无霸混合接入点",
                    "description": "按 connector_id 调用任一集成巨无霸组件（支持 Auto-Hybrid 远程优先+本地原生无缝回退）。",
                    "parameters": [
                        {
                            "name": "connector_id",
                            "in": "path",
                            "required": True,
                            "schema": {"type": "string"},
                            "description": "组件 ID，如 comfyui_workflow / cosyvoice_gpt_sovits / storm_gpt_researcher",
                        }
                    ],
                    "requestBody": {
                        "required": False,
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "action": {"type": "string", "default": "default"},
                                        "payload": {"type": "object"},
                                    },
                                }
                            }
                        },
                    },
                    "responses": {
                        "200": {
                            "description": "混合路由执行结果",
                            "content": {"application/json": {"schema": {"type": "object"}}},
                        }
                    },
                }
            },
        },
    }


def build_n8n_workflow_template(base_url: str = "http://127.0.0.1:8000") -> dict[str, Any]:
    """Generate a ready-to-import n8n Workflow JSON chaining Trend -> Article -> Video -> Publish nodes."""
    server_url = (base_url or "http://127.0.0.1:8000").rstrip("/")
    return {
        "name": "OmniMedia Studio · 热点→公众号深度图文→短视频→五端矩阵自动流水线",
        "nodes": [
            {
                "parameters": {
                    "httpMethod": "POST",
                    "path": "omnimedia-pipeline",
                    "responseMode": "lastNode",
                    "options": {},
                },
                "id": "node-webhook-trigger",
                "name": "0. Webhook / 定时触发入口",
                "type": "n8n-nodes-base.webhook",
                "typeVersion": 2,
                "position": [220, 320],
            },
            {
                "parameters": {
                    "method": "GET",
                    "url": f"{server_url}/api/crawlers/trends",
                    "sendQuery": True,
                    "queryParameters": {
                        "parameters": [
                            {"name": "limit", "value": "5"},
                        ]
                    },
                    "options": {"timeout": 15000},
                },
                "id": "node-trend-radar",
                "name": "1. 采集全网高热选题 (Trend)",
                "type": "n8n-nodes-base.httpRequest",
                "typeVersion": 4.2,
                "position": [480, 320],
            },
            {
                "parameters": {
                    "method": "POST",
                    "url": f"{server_url}/api/editorial/articles/generate",
                    "sendBody": True,
                    "specifyBody": "json",
                    "jsonBody": (
                        '={\n'
                        '  "topic": "{{ $json.items && $json.items[0] ? $json.items[0].title : \'AI一人自媒体矩阵增效实战\' }}",\n'
                        '  "theme": "vermilion_editorial",\n'
                        '  "use_llm": true\n'
                        '}'
                    ),
                    "options": {"timeout": 45000},
                },
                "id": "node-editorial-article",
                "name": "2. 生成微信公众号深度图文 (Article)",
                "type": "n8n-nodes-base.httpRequest",
                "typeVersion": 4.2,
                "position": [760, 320],
            },
            {
                "parameters": {
                    "method": "POST",
                    "url": f"{server_url}/api/video/projects",
                    "sendBody": True,
                    "specifyBody": "json",
                    "jsonBody": (
                        '={\n'
                        '  "title": "{{ $json.title || \'AI自媒体高效破局指南\' }}",\n'
                        '  "topic": "{{ $json.topic || $json.title || \'AI自媒体高效破局指南\' }}",\n'
                        '  "article_id": {{ $json.id || 0 }},\n'
                        '  "aspect_ratio": "9:16",\n'
                        '  "target_platform": "douyin",\n'
                        '  "voice_id": "zh-CN-YunxiNeural"\n'
                        '}'
                    ),
                    "options": {"timeout": 45000},
                },
                "id": "node-short-video",
                "name": "3. 构建多轨短视频工程 (Video)",
                "type": "n8n-nodes-base.httpRequest",
                "typeVersion": 4.2,
                "position": [1040, 320],
            },
            {
                "parameters": {
                    "method": "POST",
                    "url": f"{server_url}/api/publish/execute",
                    "sendBody": True,
                    "specifyBody": "json",
                    "jsonBody": (
                        '={\n'
                        '  "article_id": {{ $node["2. 生成微信公众号深度图文 (Article)"].json.id || 0 }},\n'
                        '  "video_id": {{ $json.id || 0 }},\n'
                        '  "platforms": ["wechat_mp", "xiaohongshu", "douyin", "bilibili", "wechat_channels"],\n'
                        '  "auto_fix": true,\n'
                        '  "live_mode": false\n'
                        '}'
                    ),
                    "options": {"timeout": 30000},
                },
                "id": "node-matrix-publish",
                "name": "4. 五端合规修复与矩阵分发打包 (Publish)",
                "type": "n8n-nodes-base.httpRequest",
                "typeVersion": 4.2,
                "position": [1320, 320],
            },
        ],
        "connections": {
            "0. Webhook / 定时触发入口": {
                "main": [[{"node": "1. 采集全网高热选题 (Trend)", "type": "main", "index": 0}]]
            },
            "1. 采集全网高热选题 (Trend)": {
                "main": [[{"node": "2. 生成微信公众号深度图文 (Article)", "type": "main", "index": 0}]]
            },
            "2. 生成微信公众号深度图文 (Article)": {
                "main": [[{"node": "3. 构建多轨短视频工程 (Video)", "type": "main", "index": 0}]]
            },
            "3. 构建多轨短视频工程 (Video)": {
                "main": [[{"node": "4. 五端合规修复与矩阵分发打包 (Publish)", "type": "main", "index": 0}]]
            },
        },
        "active": False,
        "settings": {
            "executionOrder": "v1",
            "timezone": "Asia/Shanghai",
        },
        "meta": {
            "templateCredsSetupCompleted": True,
            "generator": "OmniMedia Studio Ecosystem Connectors Hub v3.0",
        },
        "tags": [
            {"name": "OmniMedia-Studio"},
            {"name": "Self-Media-Matrix"},
            {"name": "Auto-Hybrid"},
        ],
    }


def build_mcp_server_config(base_url: str = "http://127.0.0.1:8000") -> dict[str, Any]:
    """Generate ready-to-import MCP client configurations for Claude Desktop, Cursor, and AnythingLLM."""
    server_url = (base_url or "http://127.0.0.1:8000").rstrip("/")

    tool_names: list[str] = []
    tool_count = 0
    try:
        from packages.agent_runtime.facade import export_mcp_manifest

        manifest = export_mcp_manifest()
        tools = manifest.get("tools", []) if isinstance(manifest, dict) else []
        tool_count = len(tools)
        tool_names = [str(t.get("name")) for t in tools[:16] if isinstance(t, dict) and t.get("name")]
    except Exception:
        tool_names = [
            "fetch_hot_trends",
            "run_storm_deep_research",
            "generate_deep_article",
            "render_short_video",
            "export_jianying_draft_zip",
            "execute_five_platform_publish",
        ]
        tool_count = len(tool_names)

    return {
        "protocolVersion": "2025-03-26",
        "serverInfo": {
            "name": "omnimedia-studio-mcp",
            "version": "3.0.0",
            "title": "OmniMedia Studio 声浪工坊 MCP 工具总线",
        },
        "mcpServers": {
            "omnimedia-studio": {
                "transport": "streamable-http",
                "url": f"{server_url}/api/agent/mcp-manifest",
                "invokeUrl": f"{server_url}/api/agent/tools/invoke",
                "headers": {
                    "X-OmniMedia-Client": "claude-cursor-anythingllm",
                },
                "description": "挂载声浪工坊全栈自媒体热点采集、STORM深研、公众号排版、播客短视频、剪映草稿与五端发布工具",
            }
        },
        "exposed_tools_count": tool_count,
        "sample_exposed_tools": tool_names,
        "jsonrpc_examples": {
            "tools_list": {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/list",
                "params": {},
            },
            "tools_call": {
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": tool_names[0] if tool_names else "fetch_hot_trends",
                    "arguments": {"limit": 5},
                },
            },
        },
    }


_FALLBACK_DOCKER_COMPOSE_YAML = """name: omnimedia-giants-sidecar
services:
  n8n:
    image: n8nio/n8n:latest
    ports: ["5678:5678"]
  rsshub:
    image: diygod/rsshub:chromium-bundled
    ports: ["1200:1200"]
  crawl4ai:
    image: unclecode/crawl4ai:latest
    ports: ["11235:11235"]
  ollama:
    image: ollama/ollama:latest
    ports: ["11434:11434"]
"""


def load_docker_compose_giants_yaml() -> str:
    """Load the project's ``docker-compose.giants.yml`` sidecar stack manifest."""
    compose_path = Path(BASE_DIR) / "docker-compose.giants.yml"
    if compose_path.is_file():
        return compose_path.read_text(encoding="utf-8")
    return _FALLBACK_DOCKER_COMPOSE_YAML


def export_integration_blueprints(base_url: str = "http://127.0.0.1:8000") -> dict[str, Any]:
    """Return all 4 ready-to-download external giant integration blueprints."""
    n8n_json = build_n8n_workflow_template(base_url=base_url)
    dify_schema = build_dify_openapi_schema(base_url=base_url)
    mcp_cfg = build_mcp_server_config(base_url=base_url)
    compose_yaml = load_docker_compose_giants_yaml()

    return {
        "ok": True,
        "base_url": (base_url or "http://127.0.0.1:8000").rstrip("/"),
        "n8n_workflow_json": n8n_json,
        "dify_openapi_schema": dify_schema,
        "mcp_server_config": mcp_cfg,
        "docker_compose_giants_yaml": compose_yaml,
        "files": {
            "n8n_workflow_json": {
                "filename": "omnimedia_n8n_workflow.json",
                "mime_type": "application/json",
                "node_count": len(n8n_json.get("nodes", [])),
            },
            "dify_openapi_schema": {
                "filename": "omnimedia_dify_openapi.json",
                "mime_type": "application/json",
                "operation_count": len(dify_schema.get("paths", {})),
            },
            "mcp_server_config": {
                "filename": "omnimedia_mcp_config.json",
                "mime_type": "application/json",
                "exposed_tools_count": mcp_cfg.get("exposed_tools_count", 0),
            },
            "docker_compose_giants_yaml": {
                "filename": "docker-compose.giants.yml",
                "mime_type": "text/yaml",
                "size_bytes": len(compose_yaml.encode("utf-8")),
            },
        },
    }
