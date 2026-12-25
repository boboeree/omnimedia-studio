"""Track 2 Domain Adapters: Audio, Video & Digital Human Giants (MoneyPrinterTurbo, ComfyUI, CosyVoice/GPT-SoVITS, MuseTalk/SadTalker)."""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any, Callable

import httpx

from packages.core.config import COVERS_DIR, RENDERS_DIR
from packages.core.media_probe import media_url_for, probe_media

from .storage import quick_http_socket_reachable


def _extract_text(payload: dict[str, Any], default: str = "AI 时代一人自媒体如何靠差异化内容持续破局") -> str:
    for key in ("text", "input", "topic", "prompt", "title", "query", "video_subject"):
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


def _build_comfyui_sdxl_graph(prompt: str, width: int = 1080, height: int = 1440, seed: int = 20261225) -> dict[str, Any]:
    """Construct a standard 6-node ComfyUI API prompt DAG compatible with POST /prompt."""
    return {
        "1": {
            "class_type": "CheckpointLoaderSimple",
            "inputs": {"ckpt_name": "sd_xl_base_1.0.safetensors"},
        },
        "2": {
            "class_type": "CLIPTextEncode",
            "inputs": {
                "text": f"editorial broadcast studio cover, high contrast typography layout, {prompt}",
                "clip": ["1", 1],
            },
        },
        "3": {
            "class_type": "CLIPTextEncode",
            "inputs": {
                "text": "blurry, watermark, low quality, distorted text, oversaturated",
                "clip": ["1", 1],
            },
        },
        "4": {
            "class_type": "EmptyLatentImage",
            "inputs": {"width": int(width), "height": int(height), "batch_size": 1},
        },
        "5": {
            "class_type": "KSampler",
            "inputs": {
                "seed": int(seed),
                "steps": 24,
                "cfg": 7.0,
                "sampler_name": "euler",
                "scheduler": "normal",
                "denoise": 1.0,
                "model": ["1", 0],
                "positive": ["2", 0],
                "negative": ["3", 0],
                "latent_image": ["4", 0],
            },
        },
        "6": {
            "class_type": "VAEDecode",
            "inputs": {"samples": ["5", 0], "vae": ["1", 2]},
        },
        "7": {
            "class_type": "SaveImage",
            "inputs": {"filename_prefix": "OmniMedia_ComfyUI", "images": ["6", 0]},
        },
    }


# ==============================================================================
# 5. MoneyPrinterTurbo (`moneyprinter_turbo` — harry0703/MoneyPrinterTurbo)
# ==============================================================================
def probe_moneyprinter(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/ping", "/api/v1/config", "/docs"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"MoneyPrinterTurbo {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"MoneyPrinterTurbo at {base} did not respond"


def invoke_moneyprinter_remote(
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
    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})

    with httpx.Client(timeout=max(timeout_sec, 10.0), follow_redirects=True) as client:
        if act == "query_task":
            task_id = str(payload.get("task_id") or "")
            resp = client.get(f"{base}/api/v1/tasks/{task_id}", headers=headers)
            resp.raise_for_status()
            return {"engine": "moneyprinter_turbo_remote", "task": resp.json()}

        subject = _extract_text(payload)
        req_body = {
            "video_subject": subject,
            "video_script": str(payload.get("video_script") or ""),
            "video_terms": payload.get("video_terms") or "",
            "video_aspect": str(payload.get("aspect_ratio") or payload.get("video_aspect") or "9:16"),
            "video_concat_mode": "random",
            "video_clip_duration": int(payload.get("clip_duration") or 4),
            "video_count": 1,
            "voice_name": str(payload.get("voice_id") or payload.get("voice_name") or "zh-CN-YunxiNeural"),
            "bgm_type": "random",
            "bgm_volume": 0.2,
            "subtitle_enabled": True,
        }
        resp = client.post(f"{base}/api/v1/videos", headers=headers, json=req_body)
        resp.raise_for_status()
        return {
            "engine": "moneyprinter_turbo_remote",
            "endpoint": f"{base}/api/v1/videos",
            "data": resp.json(),
        }


def invoke_moneyprinter_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.video_engine.facade import (
        compose_video_project,
        create_video_project,
        generate_cover,
        get_video_project,
    )

    act = (action or "default").strip().lower()
    if act == "query_task" and payload.get("project_id"):
        proj = get_video_project(int(payload["project_id"]))
        return {"engine": "omnimedia_video_engine_fallback", "project": proj}

    subject = _extract_text(payload)
    aspect_ratio = str(payload.get("aspect_ratio") or payload.get("video_aspect") or "9:16")
    voice_id = str(payload.get("voice_id") or payload.get("voice_name") or "zh-CN-YunxiNeural")
    target_platform = str(payload.get("target_platform") or ("bilibili" if aspect_ratio == "16:9" else "douyin"))

    proj = create_video_project(
        title=subject[:48],
        scenes=payload.get("scenes") if isinstance(payload.get("scenes"), list) else None,
        aspect_ratio=aspect_ratio,
        target_platform=target_platform,
        voice_id=voice_id,
        subtitle_style=str(payload.get("subtitle_style") or "douyin_pop"),
        bgm_style=str(payload.get("bgm_style") or "tech_pulse"),
        topic=subject,
    )
    project_id = int(proj.get("id") or 0)

    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    cover_out = COVERS_DIR / f"mpt_cover_{project_id}_{uuid.uuid4().hex[:6]}.png"
    cover_path = generate_cover(
        title=subject[:34],
        out_path=cover_out,
        subtitle="声浪工坊多轨 NLE 自动编排",
        badge="短视频引擎",
        aspect=aspect_ratio if aspect_ratio in ("9:16", "16:9", "3:4", "1:1") else "9:16",
    )

    rendered: dict[str, Any] | None = None
    if bool(payload.get("render_mp4", False)) or act == "render_video":
        rendered = compose_video_project(project_id)

    return {
        "engine": "omnimedia_video_engine_fallback",
        "project_id": project_id,
        "title": proj.get("title", subject),
        "aspect_ratio": aspect_ratio,
        "voice_id": voice_id,
        "scene_count": len(proj.get("scenes") or []),
        "cover_path": cover_path,
        "cover_url": media_url_for(cover_path),
        "output_video_path": (rendered or proj).get("output_video_path", ""),
        "status": (rendered or proj).get("status", "draft_ready"),
    }


# ==============================================================================
# 6. ComfyUI Node-Graph Visual Studio (`comfyui_workflow` — comfyanonymous/ComfyUI)
# ==============================================================================
def probe_comfyui(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/system_stats", "/queue", "/object_info"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"ComfyUI {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"ComfyUI at {base} did not respond on /system_stats"


def invoke_comfyui_remote(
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
    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})

    with httpx.Client(timeout=max(timeout_sec, 10.0), follow_redirects=True) as client:
        if act == "system_stats":
            resp = client.get(f"{base}/system_stats", headers=headers)
            resp.raise_for_status()
            return {"engine": "comfyui_remote", "system_stats": resp.json()}

        prompt_text = _extract_text(payload)
        width = int(payload.get("width") or 1080)
        height = int(payload.get("height") or 1440)
        graph = (
            payload["workflow"]
            if isinstance(payload.get("workflow"), dict)
            else _build_comfyui_sdxl_graph(prompt_text, width=width, height=height)
        )
        resp = client.post(
            f"{base}/prompt",
            headers=headers,
            json={
                "prompt": graph,
                "client_id": str(payload.get("client_id") or "omnimedia-studio"),
            },
        )
        resp.raise_for_status()
        return {
            "engine": "comfyui_remote",
            "endpoint": f"{base}/prompt",
            "queued": resp.json(),
            "node_count": len(graph),
        }


def invoke_comfyui_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.video_engine.facade import COVER_DIMENSIONS, generate_ai_image, generate_cover

    act = (action or "default").strip().lower()
    prompt_text = _extract_text(payload)
    aspect = str(payload.get("aspect") or payload.get("aspect_ratio") or "3:4")
    if aspect not in COVER_DIMENSIONS:
        aspect = "3:4"
    width, height = COVER_DIMENSIONS[aspect]
    graph = _build_comfyui_sdxl_graph(prompt_text, width=width, height=height)

    if act == "system_stats":
        return {
            "engine": "omnimedia_visual_studio_fallback",
            "device": "cpu_pillow_cjk_renderer",
            "supported_aspects": COVER_DIMENSIONS,
            "comfyui_graph_nodes_ready": len(graph),
        }

    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    out_file = COVERS_DIR / f"comfy_hybrid_{uuid.uuid4().hex[:8]}.png"

    generated_path = generate_ai_image(prompt=prompt_text, out_path=out_file, size="1024x1024")
    provider_used = "configured_image_api"
    if not generated_path or not Path(generated_path).is_file():
        generated_path = generate_cover(
            title=prompt_text[:34],
            out_path=out_file,
            subtitle=str(payload.get("subtitle") or "ComfyUI Hybrid · 高清视觉封面直出"),
            badge=str(payload.get("badge") or "视觉工坊"),
            aspect=aspect,
            theme=str(payload.get("theme") or "vermilion"),
        )
        provider_used = "pillow_broadcast_cover_studio"

    info = probe_media(generated_path)
    return {
        "engine": "omnimedia_visual_studio_fallback",
        "provider_used": provider_used,
        "image_path": str(generated_path),
        "image_url": media_url_for(generated_path),
        "width": info.get("width") or width,
        "height": info.get("height") or height,
        "size_bytes": info.get("size_bytes", 0),
        "comfyui_workflow_graph": graph,
    }


# ==============================================================================
# 7. CosyVoice & GPT-SoVITS (`cosyvoice_gpt_sovits` — FunAudioLLM/CosyVoice)
# ==============================================================================
def probe_cosyvoice(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/health", "/v1/audio/voices", "/speakers", "/docs"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"CosyVoice/GPT-SoVITS {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"CosyVoice/GPT-SoVITS at {base} did not respond"


def invoke_cosyvoice_remote(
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
    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})

    with httpx.Client(timeout=max(timeout_sec, 15.0), follow_redirects=True) as client:
        if act == "list_voices":
            resp = client.get(f"{base}/v1/audio/voices", headers=headers)
            if resp.status_code == 404:
                resp = client.get(f"{base}/speakers", headers=headers)
            resp.raise_for_status()
            return {"engine": "cosyvoice_gpt_sovits_remote", "voices": resp.json()}

        text = _extract_text(
            payload,
            default="欢迎来到声浪工坊，用最小闭环跑通高质量多端自媒体内容复利。",
        )
        voice = str(payload.get("voice") or payload.get("voice_id") or "zh-CN-YunxiNeural")
        speed = float(payload.get("speed") or 1.0)
        resp = client.post(
            f"{base}/v1/audio/speech",
            headers=headers,
            json={
                "model": str(payload.get("model") or "cosyvoice-v2"),
                "input": text,
                "voice": voice,
                "speed": speed,
                "response_format": "mp3",
            },
        )
        if resp.status_code == 404:
            resp = client.post(
                f"{base}/tts",
                headers=headers,
                json={"text": text, "text_lang": "zh", "speed_factor": speed},
            )
        resp.raise_for_status()

        RENDERS_DIR.mkdir(parents=True, exist_ok=True)
        ext = "wav" if "wav" in (resp.headers.get("content-type") or "") else "mp3"
        out_path = RENDERS_DIR / f"cosyvoice_remote_{uuid.uuid4().hex[:8]}.{ext}"
        out_path.write_bytes(resp.content)
        info = probe_media(out_path)
        return {
            "engine": "cosyvoice_gpt_sovits_remote",
            "audio_path": str(out_path),
            "audio_url": media_url_for(out_path),
            "duration_sec": info.get("duration_sec", 0.0),
            "size_bytes": info.get("size_bytes", len(resp.content)),
            "voice": voice,
        }


def invoke_cosyvoice_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.video_engine.facade import list_voices, synthesize_text_to_audio

    act = (action or "default").strip().lower()
    if act == "list_voices":
        voices = list_voices()
        return {
            "engine": "omnimedia_neural_tts_fallback",
            "voice_count": len(voices),
            "voices": voices,
        }

    text = _extract_text(
        payload,
        default="先说核心结论：真正拉开一人自媒体差距的，不是堆砌工具，而是信息降噪与结构化多端复用。",
    )
    voice = str(payload.get("voice") or payload.get("voice_id") or "zh-CN-YunxiNeural")
    speed = float(payload.get("speed") or 1.0)

    RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    out_path = RENDERS_DIR / f"cosyvoice_hybrid_{uuid.uuid4().hex[:8]}.mp3"
    tts_res = synthesize_text_to_audio(
        text=text[:360],
        out_path=out_path,
        voice=voice,
        speed=speed,
    )
    actual_path = str(tts_res.get("audio_path") or tts_res.get("path") or out_path)
    return {
        "engine": "omnimedia_neural_tts_fallback",
        "voice": voice,
        "audio_path": actual_path,
        "audio_url": media_url_for(actual_path),
        "duration_sec": tts_res.get("duration_sec", 0.0),
        "provider": tts_res.get("provider", "edge_tts_or_offline"),
        "text_chars": len(text[:360]),
    }


# ==============================================================================
# 8. MuseTalk & SadTalker (`musetalk_sadtalker` — TMElyralab/MuseTalk)
# ==============================================================================
def probe_musetalk(endpoint_url: str, auth_token: str, timeout_sec: float) -> tuple[bool, str]:
    ok_sock, sock_msg = quick_http_socket_reachable(endpoint_url, timeout_sec)
    if not ok_sock:
        return False, sock_msg

    base = endpoint_url.rstrip("/")
    headers = _auth_headers(auth_token)
    with httpx.Client(timeout=timeout_sec, follow_redirects=True) as client:
        for path in ("/health", "/info", "/config", "/docs"):
            try:
                resp = client.get(f"{base}{path}", headers=headers)
                if resp.status_code < 400:
                    return True, f"MuseTalk/SadTalker {path} -> HTTP {resp.status_code}"
            except httpx.HTTPError:
                continue
    return False, f"MuseTalk/SadTalker at {base} did not respond"


def invoke_musetalk_remote(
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
    headers = _auth_headers(auth_token, {"Content-Type": "application/json"})
    with httpx.Client(timeout=max(timeout_sec, 20.0), follow_redirects=True) as client:
        resp = client.post(
            f"{base}/api/v1/lipsync",
            headers=headers,
            json={
                "preset": str(payload.get("preset") or "analyst_aze"),
                "video_path": str(payload.get("video_path") or ""),
                "audio_path": str(payload.get("audio_path") or ""),
                "avatar_image_path": str(payload.get("avatar_image_path") or ""),
            },
        )
        resp.raise_for_status()
        return {
            "engine": "musetalk_sadtalker_remote",
            "endpoint": f"{base}/api/v1/lipsync",
            "data": resp.json(),
        }


def invoke_musetalk_native(action: str, payload: dict[str, Any]) -> dict[str, Any]:
    from packages.digital_human.facade import (
        apply_presenter_pip,
        generate_talking_head_clip,
        get_avatar_preset,
        list_avatar_presets,
        render_presenter_pip_badge,
    )

    act = (action or "default").strip().lower()
    if act == "list_avatars":
        presets = list_avatar_presets()
        return {
            "engine": "omnimedia_digital_human_pip_fallback",
            "preset_count": len(presets),
            "presets": presets,
        }

    preset_id = str(payload.get("preset") or "analyst_aze")
    preset_obj = get_avatar_preset(preset_id)
    video_path = str(payload.get("video_path") or "").strip()
    audio_path = str(payload.get("audio_path") or "").strip() or None
    avatar_img = str(payload.get("avatar_image_path") or "").strip() or None

    if video_path and Path(video_path).is_file():
        pip_res = apply_presenter_pip(
            video_path=video_path,
            audio_path=audio_path,
            preset=preset_id,
            position=str(payload.get("position") or "bottom_right"),
            scale=float(payload.get("scale") or 0.24),
            avatar_image_path=avatar_img,
        )
        return {
            "engine": "omnimedia_digital_human_pip_fallback",
            "mode": "video_presenter_pip",
            **pip_res,
        }

    if act == "render_talking_head" and audio_path and Path(audio_path).is_file():
        RENDERS_DIR.mkdir(parents=True, exist_ok=True)
        clip_out = RENDERS_DIR / f"avatar_head_{uuid.uuid4().hex[:8]}.mp4"
        clip_res = generate_talking_head_clip(
            audio_path=audio_path,
            out_path=clip_out,
            preset=preset_id,
            avatar_image_path=avatar_img,
        )
        return {
            "engine": "omnimedia_digital_human_pip_fallback",
            "mode": "talking_head_clip",
            **clip_res,
        }

    RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    badge_out = RENDERS_DIR / f"avatar_pip_badge_{preset_id}_{uuid.uuid4().hex[:6]}.png"
    badge_path = render_presenter_pip_badge(
        badge_out,
        preset_obj=preset_obj,
        speaking_level=int(payload.get("speaking_level") or 3),
        badge_size=int(payload.get("badge_size") or 240),
        avatar_image_path=avatar_img,
    )
    return {
        "engine": "omnimedia_digital_human_pip_fallback",
        "mode": "audio_reactive_pip_badge",
        "preset": preset_obj,
        "badge_path": badge_path,
        "badge_url": media_url_for(badge_path),
        "available_presets": [p.get("id") for p in list_avatar_presets()],
    }


PROBE_HANDLERS: dict[str, Callable[[str, str, float], tuple[bool, str]]] = {
    "moneyprinter_turbo": probe_moneyprinter,
    "comfyui_workflow": probe_comfyui,
    "cosyvoice_gpt_sovits": probe_cosyvoice,
    "musetalk_sadtalker": probe_musetalk,
}

REMOTE_HANDLERS: dict[str, Callable[[str, str, str, dict[str, Any], float], dict[str, Any]]] = {
    "moneyprinter_turbo": invoke_moneyprinter_remote,
    "comfyui_workflow": invoke_comfyui_remote,
    "cosyvoice_gpt_sovits": invoke_cosyvoice_remote,
    "musetalk_sadtalker": invoke_musetalk_remote,
}

NATIVE_HANDLERS: dict[str, Callable[[str, dict[str, Any]], dict[str, Any]]] = {
    "moneyprinter_turbo": invoke_moneyprinter_native,
    "comfyui_workflow": invoke_comfyui_native,
    "cosyvoice_gpt_sovits": invoke_cosyvoice_native,
    "musetalk_sadtalker": invoke_musetalk_native,
}
