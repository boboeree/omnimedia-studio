"""Track 1 Domain Adapters: Agent & Workflow Giants (Dify, n8n, MCP Protocol Hub, Ollama / vLLM)."""

from __future__ import annotations

from typing import Any, Callable
from urllib.parse import urlparse

import httpx

from packages.core.database import utc_now
from packages.core.llm_router import call_llm, is_llm_configured, resolve_llm_config

from .blueprints import (
    build_dify_openapi_schema,
    build_mcp_server_config,
    build_n8n_workflow_template,
)
from .storage import quick_http_socket_reachable


def _extract_topic(payload: dict[str, Any], default: str = "AI 一人自媒体矩阵差异化增长实战") -> str:
    for key in ("topic", "query", "prompt", "title", "subject"):
        val = payload.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    inputs = payload.get("inputs")
    if isinstance(inputs, dict):
        for key in ("topic", "query", "prompt"):
            val = inputs.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    return default


def _auth_headers(auth_token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    headers: dict[str, str] = {"Accept": "application/json"}
    if auth_token:
        headers["Authorization"] = (
            auth_token if auth_token.lower().startswith("bearer ") else f"Bearer {auth_token}"
        )
    if extra:
        headers.update(extra)
    return headers


def _strip_v1_base(endpoint_url: str) -> str:
    base = (endpoint_url or "").strip().rstrip("/")
    if base.endswith("/v1"):
        return base[:-3]
    return base


# ==============================================================================
# 1. Dify Workflow & Agent (`dify_workflow` — langgenius/dify)
# ==============================================================================
def probe_dify(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = _strip_v1_base(endpoint_url)
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/health", "/v1/parameters", "/console/api/ping"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"GET {path} -> HTTP {resp.status_code}"
                if path == "/v1/parameters" and resp.status_code == 401:
                    return True, "Dify API gateway reachable (HTTP 401 app token required)"
            except httpx.HTTPError:
                continue
    return False, f"Dify endpoint {base} did not respond to health checks"


def invoke_dify_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    act = (action or "default").strip().lower()
    if act in ("export_openapi", "export_openapi_schema"):
        return {
            "engine": "dify_openapi_bridge",
            "openapi_schema": build_dify_openapi_schema(
                base_url=str(payload.get("omnimedia_base_url") or "http://127.0.0.1:8000")
            ),
        }

    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    base = _strip_v1_base(endpoint_url)
    topic = _extract_topic(payload)
    inputs = dict(payload.get("inputs") or {})
    inputs.setdefault("topic", topic)
    inputs.setdefault("query", topic)
    user_id = str(payload.get("user") or "omnimedia-studio")
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})

    with httpx.Client(timeout=max(timeout_sec, 8.0), follow_redirects=True) as client:
        if act in ("chat_messages", "chat_message", "chat"):
            resp = client.post(
                f"{base}/v1/chat-messages",
                headers=headers,
                json={
                    "inputs": inputs,
                    "query": topic,
                    "response_mode": "blocking",
                    "user": user_id,
                    "conversation_id": str(payload.get("conversation_id") or ""),
                },
            )
        else:
            resp = client.post(
                f"{base}/v1/workflows/run",
                headers=headers,
                json={
                    "inputs": inputs,
                    "response_mode": "blocking",
                    "user": user_id,
                },
            )
        resp.raise_for_status()
        return {
            "engine": "dify_remote_api",
            "endpoint": base,
            "data": resp.json(),
        }


def invoke_dify_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    act = (action or "default").strip().lower()
    base_url = str(payload.get("omnimedia_base_url") or "http://127.0.0.1:8000")
    schema = build_dify_openapi_schema(base_url=base_url)

    if act in ("export_openapi", "export_openapi_schema"):
        return {
            "engine": "omnimedia_dify_openapi_exporter",
            "operation_count": len(schema.get("paths", {})),
            "openapi_schema": schema,
        }

    from packages.autopilot_engine.facade import run_storm_research, start_autopilot_sync

    topic = _extract_topic(payload)
    angle = str(payload.get("angle") or "contrarian")
    use_llm = bool(payload.get("use_llm", False))

    if payload.get("full_autopilot"):
        autopilot_res = start_autopilot_sync(
            mode="topic",
            query_or_url=topic,
            angle=angle,
            target_platform=str(payload.get("target_platform") or "wechat_mp"),
            use_llm=use_llm,
        )
        return {
            "engine": "omnimedia_autopilot_dag_fallback",
            "topic": topic,
            "workflow_status": autopilot_res.get("status", "completed"),
            "autopilot_run": autopilot_res,
            "dify_openapi_operations": list(schema.get("paths", {}).keys()),
        }

    research = run_storm_research(
        mode="topic",
        query_or_url=topic,
        angle=angle,
        use_llm=use_llm,
    )
    return {
        "engine": "omnimedia_native_workflow_fallback",
        "topic": topic,
        "dossier_id": research.get("dossier_id") or research.get("id"),
        "core_thesis": research.get("core_thesis") or research.get("core_angle") or topic,
        "outline_sections": len(research.get("outline") or []),
        "sop_steps": research.get("sop_steps") or [],
        "dify_openapi_ready": {
            "openapi_version": schema["openapi"],
            "tool_operations": len(schema.get("paths", {})),
        },
    }


# ==============================================================================
# 2. n8n Visual Node Automation (`n8n_automation` — n8n-io/n8n)
# ==============================================================================
def _origin_of(endpoint_url: str) -> str:
    parsed = urlparse((endpoint_url or "").strip())
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return (endpoint_url or "").strip().rstrip("/")


def probe_n8n(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    origin = _origin_of(endpoint_url)
    headers = _auth_headers(auth_token)
    if auth_token:
        headers["X-N8N-API-KEY"] = auth_token
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for url in (f"{origin}/healthz", f"{origin}/healthz/readiness", endpoint_url):
            try:
                resp = client.get(url, headers=headers)
                if resp.status_code < 400:
                    return True, f"GET {url} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"n8n instance at {origin} did not respond"


def invoke_n8n_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    act = (action or "default").strip().lower()
    if act in ("export_workflow", "export_workflow_template"):
        return {
            "engine": "n8n_workflow_exporter",
            "workflow": build_n8n_workflow_template(
                base_url=str(payload.get("omnimedia_base_url") or "http://127.0.0.1:8000")
            ),
        }

    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    topic = _extract_topic(payload)
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})
    if auth_token:
        headers["X-N8N-API-KEY"] = auth_token

    event_body = {
        "source": "omnimedia-studio",
        "event": str(payload.get("event") or "omnimedia.content_pipeline.trigger"),
        "topic": topic,
        "target_platforms": payload.get("target_platforms")
        or ["wechat_mp", "xiaohongshu", "douyin", "bilibili", "wechat_channels"],
        "payload": payload,
        "triggered_at": utc_now(),
    }
    with httpx.Client(timeout=max(timeout_sec, 6.0), follow_redirects=True) as client:
        resp = client.post(endpoint_url, headers=headers, json=event_body)
        resp.raise_for_status()
        try:
            body = resp.json()
        except ValueError:
            body = {"raw_text": resp.text[:500]}
        return {
            "engine": "n8n_remote_webhook",
            "webhook_url": endpoint_url,
            "http_status": resp.status_code,
            "response": body,
        }


def invoke_n8n_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    act = (action or "default").strip().lower()
    base_url = str(payload.get("omnimedia_base_url") or "http://127.0.0.1:8000")
    wf = build_n8n_workflow_template(base_url=base_url)

    if act in ("export_workflow", "export_workflow_template"):
        return {
            "engine": "omnimedia_n8n_blueprint_exporter",
            "node_count": len(wf.get("nodes", [])),
            "workflow": wf,
        }

    from packages.scheduler_hub.facade import (
        create_calendar_item,
        get_scheduler_status,
        list_automation_rules,
    )

    topic = _extract_topic(payload)
    platforms = payload.get("target_platforms") or ["wechat_mp", "douyin", "bilibili"]
    sched_status = get_scheduler_status()
    rules = list_automation_rules()

    calendar_entry: dict[str, Any] | None = None
    if payload.get("create_calendar", False) or act == "schedule_rule":
        calendar_entry = create_calendar_item(
            title=f"[自动化流水线] {topic[:42]}",
            stage="planned",
            target_platforms=platforms,
            priority="high",
            notes="Queued via n8n Auto-Hybrid native scheduler fallback",
        )

    return {
        "engine": "omnimedia_scheduler_hub_fallback",
        "topic": topic,
        "scheduler_status": sched_status,
        "active_cron_rules": len(rules),
        "calendar_entry": calendar_entry,
        "n8n_template_ready": {
            "name": wf["name"],
            "chained_nodes": [n["name"] for n in wf.get("nodes", [])],
        },
    }


# ==============================================================================
# 3. Model Context Protocol Hub (`mcp_protocol_hub` — MCP / Claude / Cursor)
# ==============================================================================
def probe_mcp(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    headers = _auth_headers(
        auth_token,
        {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
    )
    rpc_req = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        try:
            resp = client.post(endpoint_url, headers=headers, json=rpc_req)
            if resp.status_code < 400:
                return True, f"MCP JSON-RPC tools/list -> HTTP {resp.status_code}"
        except httpx.HTTPError:
            pass
        try:
            resp = client.get(endpoint_url, headers=_auth_headers(auth_token))
            if resp.status_code < 400:
                return True, f"MCP manifest GET -> HTTP {resp.status_code}"
        except httpx.HTTPError:
            pass
    return False, f"MCP endpoint {endpoint_url} did not return valid JSON-RPC/manifest response"


def invoke_mcp_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    act = (action or "default").strip().lower()
    if act in ("export_config", "export_mcp_config"):
        return build_mcp_server_config(
            base_url=str(payload.get("omnimedia_base_url") or "http://127.0.0.1:8000")
        )

    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    headers = _auth_headers(
        auth_token,
        {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
    )

    if act in ("tools_call", "tools/call", "call_tool"):
        tool_name = str(payload.get("tool_name") or payload.get("name") or "fetch_hot_trends")
        arguments = dict(payload.get("arguments") or {})
        rpc_body = {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": tool_name, "arguments": arguments},
        }
    else:
        rpc_body = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/list",
            "params": {},
        }

    with httpx.Client(timeout=max(timeout_sec, 6.0), follow_redirects=True) as client:
        resp = client.post(endpoint_url, headers=headers, json=rpc_body)
        if resp.status_code in (404, 405) and act not in ("tools_call", "tools/call", "call_tool"):
            resp = client.get(endpoint_url, headers=_auth_headers(auth_token))
        resp.raise_for_status()
        return {
            "engine": "remote_mcp_jsonrpc",
            "endpoint": endpoint_url,
            "rpc_response": resp.json(),
        }


def invoke_mcp_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    act = (action or "default").strip().lower()
    base_url = str(payload.get("omnimedia_base_url") or "http://127.0.0.1:8000")
    mcp_cfg = build_mcp_server_config(base_url=base_url)

    if act in ("export_config", "export_mcp_config"):
        return {
            "engine": "omnimedia_mcp_config_exporter",
            **mcp_cfg,
        }

    from packages.agent_runtime.facade import export_mcp_manifest, invoke_tool_direct

    if act in ("tools_call", "tools/call", "call_tool"):
        tool_name = str(payload.get("tool_name") or payload.get("name") or "fetch_hot_trends")
        arguments = dict(payload.get("arguments") or {"limit": 5})
        call_res = invoke_tool_direct(tool_name, arguments, mode="mcp_jsonrpc")
        return {
            "jsonrpc": "2.0",
            "id": 2,
            "engine": "omnimedia_embedded_mcp_bus",
            "tool_name": tool_name,
            "result": call_res,
        }

    manifest = export_mcp_manifest()
    tools = manifest.get("tools", []) if isinstance(manifest, dict) else []
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "engine": "omnimedia_embedded_mcp_bus",
        "protocolVersion": manifest.get("protocolVersion", "2025-03-26"),
        "total_tools": len(tools),
        "tools_preview": [
            {"name": t.get("name"), "description": str(t.get("description") or "")[:90]}
            for t in tools[:12]
            if isinstance(t, dict)
        ],
        "mcpServers": mcp_cfg["mcpServers"],
    }


# ==============================================================================
# 4. Ollama & vLLM Local LLM Gateway (`ollama_vllm_llm` — ollama/ollama & vLLM)
# ==============================================================================
def probe_ollama_vllm(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    root = _strip_v1_base(endpoint_url)
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for url in (f"{root}/api/tags", f"{root}/v1/models"):
            try:
                resp = client.get(url, headers=headers)
                if resp.status_code < 400:
                    data = resp.json()
                    models = data.get("models") or data.get("data") or []
                    return True, f"{url} online ({len(models)} local models)"
            except (httpx.HTTPError, ValueError):
                continue
    return False, f"Ollama/vLLM gateway {root} did not respond on /api/tags or /v1/models"


def invoke_ollama_vllm_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    act = (action or "default").strip().lower()
    root = _strip_v1_base(endpoint_url)
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})

    with httpx.Client(timeout=max(timeout_sec, 12.0), follow_redirects=True) as client:
        if act in ("list_models", "tags", "models"):
            resp = client.get(f"{root}/api/tags", headers=headers)
            if resp.status_code == 404:
                resp = client.get(f"{root}/v1/models", headers=headers)
            resp.raise_for_status()
            body = resp.json()
            raw_models = body.get("models") or body.get("data") or []
            names = [
                str(m.get("name") or m.get("id") or "")
                for m in raw_models
                if isinstance(m, dict)
            ]
            return {
                "engine": "ollama_vllm_remote",
                "endpoint": root,
                "model_count": len(names),
                "models": names,
            }

        model = str(payload.get("model") or "")
        if not model:
            try:
                tags_resp = client.get(f"{root}/api/tags", headers=headers, timeout=2.5)
                if tags_resp.status_code == 200:
                    mlist = tags_resp.json().get("models") or []
                    if mlist and isinstance(mlist[0], dict):
                        model = str(mlist[0].get("name") or "")
            except Exception:
                pass
        model = model or "qwen2.5:14b"

        prompt = _extract_topic(payload, default="请用三句话拆解一人自媒体的内容复利公式。")
        messages = payload.get("messages")
        if not isinstance(messages, list) or not messages:
            sys_prompt = str(
                payload.get("system_prompt")
                or "你是声浪工坊 OmniMedia Studio 的资深中文自媒体总编，输出精炼、反套话。"
            )
            messages = [
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": prompt},
            ]

        chat_resp = client.post(
            f"{root}/v1/chat/completions",
            headers=headers,
            json={
                "model": model,
                "messages": messages,
                "temperature": float(payload.get("temperature") or 0.5),
                "max_tokens": int(payload.get("max_tokens") or 600),
                "stream": False,
            },
        )
        if chat_resp.status_code == 404:
            chat_resp = client.post(
                f"{root}/api/chat",
                headers=headers,
                json={"model": model, "messages": messages, "stream": False},
            )
        chat_resp.raise_for_status()
        data = chat_resp.json()
        reply = ""
        if isinstance(data.get("choices"), list) and data["choices"]:
            reply = str((data["choices"][0].get("message") or {}).get("content") or "")
        elif isinstance(data.get("message"), dict):
            reply = str(data["message"].get("content") or "")
        return {
            "engine": "ollama_vllm_remote",
            "model": model,
            "content": reply,
            "raw": data,
        }


def invoke_ollama_vllm_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    act = (action or "default").strip().lower()
    cfg = resolve_llm_config()
    configured = is_llm_configured()

    if act in ("list_models", "tags", "models"):
        return {
            "engine": "omnimedia_llm_router_fallback",
            "active_provider": cfg["provider"],
            "active_model": cfg["model"],
            "cloud_or_local_configured": configured,
            "recommended_local_models": [
                "qwen2.5:14b",
                "deepseek-r1:14b",
                "glm-4:9b",
                "bge-m3:latest",
            ],
        }

    prompt = _extract_topic(payload, default="AI 一人自媒体如何构建高辨识度内容护城河")
    sys_prompt = str(
        payload.get("system_prompt")
        or "你是 OmniMedia Studio 声浪工坊总编，用简洁、具体的实战语言给出核心判断。"
    )

    llm_reply = None
    if configured:
        llm_reply = call_llm(
            prompt=prompt,
            system_prompt=sys_prompt,
            max_tokens=int(payload.get("max_tokens") or 500),
            timeout=12.0,
        )

    if isinstance(llm_reply, str) and llm_reply.strip():
        content = llm_reply.strip()
        used_model = cfg["model"]
    else:
        used_model = "omnimedia-editorial-deterministic-v3"
        content = (
            f"【核心破局判断｜{prompt[:36]}】\n"
            "1. 反共识切口：避开泛泛的工具盘点，直接算清『单篇制作耗时 vs 五端复利分发』的真实人效账本；\n"
            "2. 证据锚点：结合一手实测对比数据图表与四步最小可执行 SOP，消除公关黑话；\n"
            "3. 一源多端：先沉淀 2500 字公众号深度母稿，再切分 9:16 抖音黄金 3 秒钩子短视频与 16:9 B站分章节长视频。"
        )

    return {
        "engine": "omnimedia_llm_router_fallback",
        "model": used_model,
        "content": content,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": content},
                "finish_reason": "stop",
            }
        ],
    }


PROBE_HANDLERS: dict[str, Callable[[str, str, float], tuple[bool, str]]] = {
    "dify_workflow": probe_dify,
    "n8n_automation": probe_n8n,
    "mcp_protocol_hub": probe_mcp,
    "ollama_vllm_llm": probe_ollama_vllm,
}

REMOTE_HANDLERS: dict[str, Callable[[str, str, str, dict[str, Any], float], dict[str, Any]]] = {
    "dify_workflow": invoke_dify_remote,
    "n8n_automation": invoke_n8n_remote,
    "mcp_protocol_hub": invoke_mcp_remote,
    "ollama_vllm_llm": invoke_ollama_vllm_remote,
}

NATIVE_HANDLERS: dict[str, Callable[[str, dict[str, Any]], dict[str, Any]]] = {
    "dify_workflow": invoke_dify_native,
    "n8n_automation": invoke_n8n_native,
    "mcp_protocol_hub": invoke_mcp_native,
    "ollama_vllm_llm": invoke_ollama_vllm_native,
}
