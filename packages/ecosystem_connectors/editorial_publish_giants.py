"""Track 4 Domain Adapters: Deep Research, JianYing NLE & Matrix Publishing Giants (Stanford STORM/GPT-Researcher, pyJianYingDraft/VectCutAPI, social-auto-upload + Postiz + doocs/md)."""

from __future__ import annotations

from typing import Any, Callable

import httpx

from packages.core.database import utc_now

from .storage import quick_http_socket_reachable


def _extract_topic(payload: dict[str, Any], default: str = "AI 时代一人自媒体如何靠差异化内容构建复利") -> str:
    for key in ("topic", "query", "prompt", "title", "task", "query_or_url"):
        val = payload.get(key)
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


# ==============================================================================
# 14. Stanford STORM & GPT-Researcher (`storm_gpt_researcher`)
# ==============================================================================
def probe_storm_gptr(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/health", "/docs", "/"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"STORM/GPT-Researcher {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"STORM/GPT-Researcher at {base} did not respond"


def invoke_storm_gptr_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    base = endpoint_url.rstrip("/")
    topic = _extract_topic(payload)
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})
    req_body = {
        "task": topic,
        "report_type": str(payload.get("report_type") or "research_report"),
        "report_source": str(payload.get("report_source") or "web"),
        "tone": "Objective",
    }

    with httpx.Client(timeout=max(timeout_sec, 18.0), follow_redirects=True) as client:
        resp = client.post(f"{base}/report", headers=headers, json=req_body)
        if resp.status_code in (404, 405):
            resp = client.post(f"{base}/api/research", headers=headers, json=req_body)
        resp.raise_for_status()
        return {
            "engine": "storm_gpt_researcher_remote",
            "topic": topic,
            "data": resp.json(),
        }


def invoke_storm_gptr_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.autopilot_engine.facade import STORM_PERSONAS, run_storm_research

    act = (action or "default").strip().lower()
    if act == "list_personas":
        return {
            "engine": "omnimedia_storm_3persona_fallback",
            "persona_count": len(STORM_PERSONAS),
            "personas": STORM_PERSONAS,
        }

    topic = _extract_topic(payload)
    mode = "url" if topic.startswith(("http://", "https://")) else str(payload.get("mode") or "topic")
    research = run_storm_research(
        mode=mode,
        query_or_url=topic,
        trend_id=int(payload.get("trend_id") or 0),
        aihot_item_id=int(payload.get("aihot_item_id") or 0),
        angle=str(payload.get("angle") or "contrarian"),
        use_llm=bool(payload.get("use_llm", False)),
    )
    return {
        "engine": "omnimedia_storm_3persona_fallback",
        "personas": [p["name"] for p in STORM_PERSONAS],
        **research,
    }


# ==============================================================================
# 15. pyJianYingDraft & VectCutAPI (`pyjianying_vectcut`)
# ==============================================================================
def probe_pyjianying_vectcut(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/health", "/docs", "/"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"VectCutAPI/CapCutAPI {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"VectCutAPI at {base} did not respond"


def invoke_pyjianying_vectcut_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    base = endpoint_url.rstrip("/")
    aspect = str(payload.get("aspect_ratio") or "9:16")
    width, height = (1920, 1080) if aspect == "16:9" else (1080, 1920)
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})

    with httpx.Client(timeout=max(timeout_sec, 12.0), follow_redirects=True) as client:
        create_resp = client.post(
            f"{base}/create_draft",
            headers=headers,
            json={"width": width, "height": height, "title": _extract_topic(payload)},
        )
        create_resp.raise_for_status()
        draft_data = create_resp.json()
        draft_id = (
            draft_data.get("draft_id")
            or (draft_data.get("output") or {}).get("draft_id")
            or ""
        )
        save_data: dict[str, Any] | None = None
        if draft_id:
            try:
                save_resp = client.post(
                    f"{base}/save_draft",
                    headers=headers,
                    json={"draft_id": draft_id},
                )
                if save_resp.status_code < 400:
                    save_data = save_resp.json()
            except httpx.HTTPError:
                pass
        return {
            "engine": "vectcut_capcut_remote",
            "draft": draft_data,
            "saved": save_data,
        }


def invoke_pyjianying_vectcut_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.jianying_exporter.facade import (
        export_jianying_draft,
        inspect_jianying_zip,
        list_jianying_exports,
    )

    act = (action or "default").strip().lower()
    if act == "list_exports":
        exports = list_jianying_exports()
        return {
            "engine": "omnimedia_jianying_exporter_fallback",
            "export_count": len(exports),
            "exports": exports[:10],
        }

    if act == "inspect_draft" and payload.get("zip_path"):
        return {
            "engine": "omnimedia_jianying_exporter_fallback",
            "inspection": inspect_jianying_zip(str(payload["zip_path"])),
        }

    project_id = int(payload.get("project_id") or 0)
    title = _extract_topic(payload, default="声浪工坊多轨剪映草稿")
    aspect_ratio = str(payload.get("aspect_ratio") or "9:16")
    scenes = payload.get("scenes") if isinstance(payload.get("scenes"), list) else None
    if project_id <= 0 and not scenes:
        scenes = [
            {
                "scene_index": 1,
                "title": title[:22],
                "narration": f"黄金三秒结论：{title[:28]}，先跑通一源多端最小复利闭环。",
                "duration_sec": 3.5,
            },
            {
                "scene_index": 2,
                "title": "关键执行步骤",
                "narration": "保留完整视频轨、神经网络配音轨、背景音乐轨与独立 SRT 字幕轨，拖入剪映专业版即可二次精剪。",
                "duration_sec": 4.2,
            },
        ]

    exported = export_jianying_draft(
        project_id=project_id,
        scenes=scenes,
        title=title[:40],
        aspect_ratio=aspect_ratio,
        voice_id=str(payload.get("voice_id") or "zh-CN-YunxiNeural"),
        bgm_style=str(payload.get("bgm_style") or "tech_pulse"),
    )
    return {
        "engine": "omnimedia_jianying_exporter_fallback",
        **exported,
    }


# ==============================================================================
# 16. social-auto-upload + Postiz + doocs/md (`social_auto_upload_postiz`)
# ==============================================================================
def probe_postiz_matrix(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = {"Accept": "application/json"}
    if auth_token:
        headers["Authorization"] = auth_token
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/api/public/v1/integrations", "/health", "/"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"Postiz Matrix API {path} -> HTTP {resp.status_code}"
                if path == "/api/public/v1/integrations" and resp.status_code == 401:
                    return True, "Postiz server reachable (HTTP 401 API key required)"
            except httpx.HTTPError:
                continue
    return False, f"Postiz / social-auto-upload gateway at {base} did not respond"


def invoke_postiz_matrix_remote(
    action: str,
    endpoint_url: str,
    auth_token: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        raise ConnectionError(sock_msg)

    base = endpoint_url.rstrip("/")
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    if auth_token:
        headers["Authorization"] = auth_token

    act = (action or "default").strip().lower()
    with httpx.Client(timeout=max(timeout_sec, 10.0), follow_redirects=True) as client:
        if act in ("list_integrations", "check_cookies"):
            resp = client.get(f"{base}/api/public/v1/integrations", headers=headers)
            resp.raise_for_status()
            return {"engine": "postiz_remote_api", "integrations": resp.json()}

        topic = _extract_topic(payload)
        post_body = payload.get("postiz_body") or {
            "type": str(payload.get("type") or "draft"),
            "date": str(payload.get("scheduled_for") or utc_now()),
            "shortLink": False,
            "tags": payload.get("tags") or [],
            "posts": payload.get("posts")
            or [
                {
                    "integration": {"id": str(payload.get("integration_id") or "default")},
                    "value": [{"content": str(payload.get("content") or topic), "image": []}],
                }
            ],
        }
        resp = client.post(f"{base}/api/public/v1/posts", headers=headers, json=post_body)
        resp.raise_for_status()
        return {
            "engine": "postiz_remote_api",
            "endpoint": f"{base}/api/public/v1/posts",
            "data": resp.json(),
        }


def invoke_postiz_matrix_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.editorial_studio.facade import render_wechat_article
    from packages.publisher_hub.facade import (
        PLATFORM_ORDER,
        autofix_all_platforms,
        build_default_payloads,
        execute_five_platform_publish,
        list_publish_accounts,
        validate_all_platforms,
    )
    from packages.scheduler_hub.facade import create_calendar_item

    act = (action or "default").strip().lower()
    topic = _extract_topic(payload)
    platforms = payload.get("platforms") if isinstance(payload.get("platforms"), list) else list(PLATFORM_ORDER)

    if act == "check_cookies":
        accounts = list_publish_accounts()
        return {
            "engine": "omnimedia_social_auto_upload_cookie_vault",
            "account_count": len(accounts),
            "accounts": accounts,
        }

    markdown_body = str(
        payload.get("markdown_content")
        or payload.get("content")
        or (
            f"## 01 核心判断\n\n围绕「{topic}」，真正决定多端转化率的不是单点技巧，"
            f"而是把深度调研、排版视觉与五端合规打包串成稳定复利流水线。\n\n"
            f"## 02 四步落地清单\n\n- 建立高信噪比情报池\n- 提炼反共识数据论据\n"
            f"- 微信公众号内联 CSS 直出\n- 抖音/小红书/B站/视频号同步合规分发"
        )
    )
    wechat_rendered = render_wechat_article(
        markdown_content=markdown_body,
        title=topic[:48],
        theme_id=str(payload.get("theme") or "vermilion_editorial"),
    )

    if act == "render_wechat_html":
        return {
            "engine": "omnimedia_doocs_md_wechat_renderer",
            "title": topic[:48],
            "theme_id": wechat_rendered.get("theme_id", "vermilion_editorial"),
            "html_length": len(str(wechat_rendered.get("wechat_html") or wechat_rendered.get("html") or "")),
            **wechat_rendered,
        }

    if act == "schedule_post":
        cal_item = create_calendar_item(
            title=topic[:60],
            stage=str(payload.get("stage") or "scheduled"),
            target_platforms=platforms,
            scheduled_for=str(payload.get("scheduled_for") or ""),
            article_id=int(payload.get("article_id") or 0),
            video_project_id=int(payload.get("video_id") or 0),
            notes="Scheduled via Postiz / social-auto-upload Auto-Hybrid Matrix Hub",
        )
        return {
            "engine": "omnimedia_postiz_calendar_fallback",
            "calendar_item": cal_item,
        }

    raw_payloads = (
        payload["payloads"]
        if isinstance(payload.get("payloads"), dict)
        else build_default_payloads(
            article={
                "title": topic[:46],
                "markdown_content": markdown_body,
                "wechat_html": wechat_rendered.get("wechat_html") or wechat_rendered.get("html") or "",
            },
            video={"title": topic[:40], "short_title": topic[:14]},
        )
    )
    fixed_res = autofix_all_platforms(raw_payloads, platforms=platforms)
    fixed_payloads = fixed_res.get("payloads", raw_payloads) if isinstance(fixed_res, dict) else raw_payloads
    compliance = validate_all_platforms(fixed_payloads, platforms=platforms)

    if act in ("publish_matrix", "execute_publish") or bool(payload.get("export_bundle", False)):
        pub_res = execute_five_platform_publish(
            payloads=fixed_payloads,
            platforms=platforms,
            article_id=int(payload.get("article_id") or 0),
            video_id=int(payload.get("video_id") or 0),
            auto_fix=True,
            live_mode=False,
        )
        return {
            "engine": "omnimedia_publisher_hub_matrix_fallback",
            "doocs_md_html_chars": len(str(wechat_rendered.get("wechat_html") or wechat_rendered.get("html") or "")),
            **pub_res,
        }

    accounts = list_publish_accounts()
    return {
        "engine": "omnimedia_publisher_hub_matrix_fallback",
        "platforms": platforms,
        "compliance": compliance,
        "doocs_md_wechat_ready": True,
        "wechat_html_chars": len(str(wechat_rendered.get("wechat_html") or wechat_rendered.get("html") or "")),
        "configured_cookie_accounts": len(accounts),
    }


PROBE_HANDLERS: dict[str, Callable[[str, str, float], tuple[bool, str]]] = {
    "storm_gpt_researcher": probe_storm_gptr,
    "pyjianying_vectcut": probe_pyjianying_vectcut,
    "social_auto_upload_postiz": probe_postiz_matrix,
}

REMOTE_HANDLERS: dict[str, Callable[[str, str, str, dict[str, Any], float], dict[str, Any]]] = {
    "storm_gpt_researcher": invoke_storm_gptr_remote,
    "pyjianying_vectcut": invoke_pyjianying_vectcut_remote,
    "social_auto_upload_postiz": invoke_postiz_matrix_remote,
}

NATIVE_HANDLERS: dict[str, Callable[[str, dict[str, Any]], dict[str, Any]]] = {
    "storm_gpt_researcher": invoke_storm_gptr_native,
    "pyjianying_vectcut": invoke_pyjianying_vectcut_native,
    "social_auto_upload_postiz": invoke_postiz_matrix_native,
}
