"""Unified adapter for external Digital Human / Lip-Sync APIs (SiliconFlow, HeyGen, D-ID, local MuseTalk / SadTalker)."""

from __future__ import annotations

import base64
import logging
import os
import time
from pathlib import Path
from typing import Any

import httpx

from packages.core.database import get_setting

logger = logging.getLogger(__name__)

AVATAR_PRESETS: dict[str, dict[str, Any]] = {
    "analyst_aze": {
        "id": "analyst_aze",
        "name": "阿泽 · 深度分析师",
        "short_name": "阿泽",
        "role": "AI 架构与成本拆解",
        "voice": "zh-CN-YunxiNeural",
        "gender": "male",
        "shape": "circle",
        "accent_hex": "#E34D1C",
        "accent_rgb": [227, 77, 28],
        "bg_rgb": [25, 30, 38],
        "heygen_avatar_id": "Joshua_public_pro2_20230608",
    },
    "challenger_zhixia": {
        "id": "challenger_zhixia",
        "name": "知夏 · 犀利提问官",
        "short_name": "知夏",
        "role": "反黑话实测体验官",
        "voice": "zh-CN-XiaoxiaoNeural",
        "gender": "female",
        "shape": "circle",
        "accent_hex": "#1D8559",
        "accent_rgb": [29, 133, 89],
        "bg_rgb": [21, 35, 31],
        "heygen_avatar_id": "Anna_public_3_20240108",
    },
    "anchor_yunyang": {
        "id": "anchor_yunyang",
        "name": "云扬 · 资讯主播",
        "short_name": "云扬",
        "role": "每日早报播报台",
        "voice": "zh-CN-YunyangNeural",
        "gender": "male",
        "shape": "rounded",
        "accent_hex": "#EB8A2A",
        "accent_rgb": [235, 138, 42],
        "bg_rgb": [35, 32, 27],
        "heygen_avatar_id": "Eric_public_pro2_20230608",
    },
    "creator_xiaoyi": {
        "id": "creator_xiaoyi",
        "name": "晓伊 · 种草主理人",
        "short_name": "晓伊",
        "role": "效率工具主理人",
        "voice": "zh-CN-XiaoyiNeural",
        "gender": "female",
        "shape": "rounded",
        "accent_hex": "#D95D39",
        "accent_rgb": [217, 93, 57],
        "bg_rgb": [37, 29, 31],
        "heygen_avatar_id": "Kayla-incasualsuit-20220818",
    },
}


def list_avatar_presets() -> list[dict[str, Any]]:
    """Return all built-in presenter avatar presets."""
    return [dict(v) for v in AVATAR_PRESETS.values()]


def get_avatar_preset(preset_id: str | None) -> dict[str, Any]:
    key = (preset_id or "analyst_aze").strip()
    return dict(AVATAR_PRESETS.get(key, AVATAR_PRESETS["analyst_aze"]))


def resolve_digital_human_config() -> dict[str, str]:
    """Read digital human lip-sync provider endpoints and keys from SQLite settings or environment."""
    provider = (
        get_setting("digital_human_provider", "")
        or os.getenv("DIGITAL_HUMAN_PROVIDER", "")
        or "auto"
    ).strip().lower()
    api_url = (
        get_setting("digital_human_api_url", "")
        or get_setting("musetalk_api_url", "")
        or get_setting("sadtalker_api_url", "")
        or os.getenv("MUSETALK_API_URL", "")
        or os.getenv("SADTALKER_API_URL", "")
    ).strip().rstrip("/")
    api_key = (
        get_setting("digital_human_api_key", "")
        or get_setting("heygen_api_key", "")
        or get_setting("did_api_key", "")
        or os.getenv("HEYGEN_API_KEY", "")
        or os.getenv("DID_API_KEY", "")
    ).strip()
    siliconflow_key = (
        get_setting("siliconflow_api_key", "")
        or os.getenv("SILICONFLOW_API_KEY", "")
    ).strip()

    return {
        "provider": provider,
        "api_url": api_url,
        "api_key": api_key,
        "siliconflow_key": siliconflow_key,
    }


def check_digital_human_providers() -> dict[str, Any]:
    """Inspect configured digital human backends and report readiness alongside offline PiP availability."""
    cfg = resolve_digital_human_config()
    local_server = bool(cfg["api_url"])
    cloud_api = bool(cfg["api_key"] or (cfg["provider"] == "siliconflow" and cfg["siliconflow_key"]))
    active_mode = cfg["provider"]
    if active_mode == "auto":
        if local_server:
            active_mode = "sadtalker" if "7860" in cfg["api_url"] or "sadtalker" in cfg["api_url"].lower() else "musetalk"
        elif get_setting("heygen_api_key", "") or os.getenv("HEYGEN_API_KEY", ""):
            active_mode = "heygen"
        elif get_setting("did_api_key", "") or os.getenv("DID_API_KEY", ""):
            active_mode = "did"
        elif cfg["siliconflow_key"] and get_setting("digital_human_model", ""):
            active_mode = "siliconflow"
        else:
            active_mode = "pip_compositor"

    return {
        "active_mode": active_mode,
        "local_musetalk_or_sadtalker_configured": local_server,
        "cloud_api_configured": cloud_api,
        "offline_pip_ready": True,
        "supported_providers": ["musetalk", "sadtalker", "siliconflow", "heygen", "did", "pip_compositor"],
    }


def _call_local_musetalk_or_sadtalker(
    api_url: str,
    audio_path: Path,
    avatar_image_path: Path,
    out_path: Path,
    mode: str = "musetalk",
) -> bool:
    """Send multipart audio + reference portrait to a local MuseTalk or SadTalker HTTP inference server."""
    endpoint = api_url
    if not any(endpoint.endswith(suf) for suf in ("/infer", "/generate", "/musetalk", "/sadtalker", "/predict")):
        endpoint = f"{endpoint}/infer"

    try:
        with httpx.Client(timeout=120.0) as client:
            with audio_path.open("rb") as af, avatar_image_path.open("rb") as imf:
                files = {
                    "audio": (audio_path.name, af, "audio/mpeg"),
                    "source_image": (avatar_image_path.name, imf, "image/png"),
                }
                resp = client.post(endpoint, data={"engine": mode, "fps": "25"}, files=files)

            if resp.status_code != 200:
                return False

            ctype = resp.headers.get("content-type", "")
            if "video" in ctype or "octet-stream" in ctype:
                if len(resp.content) > 1024:
                    out_path.write_bytes(resp.content)
                    return True
                return False

            payload = resp.json()
            if isinstance(payload, dict):
                if payload.get("video_base64"):
                    raw = base64.b64decode(payload["video_base64"])
                    if len(raw) > 1024:
                        out_path.write_bytes(raw)
                        return True
                if payload.get("video_url"):
                    dl = client.get(str(payload["video_url"]))
                    if dl.status_code == 200 and len(dl.content) > 1024:
                        out_path.write_bytes(dl.content)
                        return True
    except Exception as exc:
        logger.warning("Local %s server call failed (%s): %s", mode, endpoint, exc)
    return False


def _call_siliconflow_avatar(
    api_key: str,
    audio_path: Path,
    avatar_image_path: Path,
    out_path: Path,
) -> bool:
    """Adapter for SiliconFlow video generation / talking-avatar compatible submit+status endpoints."""
    base_url = (get_setting("digital_human_api_url", "") or "https://api.siliconflow.cn/v1").rstrip("/")
    model = get_setting("digital_human_model", "") or "Wan-AI/Wan2.1-I2V-14B-720P"
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}

    try:
        img_b64 = base64.b64encode(avatar_image_path.read_bytes()).decode("ascii")
        aud_b64 = base64.b64encode(audio_path.read_bytes()).decode("ascii")
        payload = {
            "model": model,
            "image": f"data:image/png;base64,{img_b64}",
            "audio": f"data:audio/mpeg;base64,{aud_b64}",
            "prompt": "Professional studio news presenter speaking naturally to camera, steady framing",
        }
        with httpx.Client(timeout=45.0) as client:
            submit = client.post(f"{base_url}/video/submit", json=payload, headers=headers)
            if submit.status_code != 200:
                return False
            req_id = submit.json().get("requestId")
            if not req_id:
                return False
            for _ in range(18):
                time.sleep(2.5)
                st = client.post(f"{base_url}/video/status", json={"requestId": req_id}, headers=headers)
                if st.status_code != 200:
                    continue
                sdata = st.json()
                status = str(sdata.get("status") or "")
                if status.lower() in ("succeed", "succeeded", "completed"):
                    videos = (sdata.get("results") or {}).get("videos") or []
                    if videos and videos[0].get("url"):
                        dl = client.get(str(videos[0]["url"]))
                        if dl.status_code == 200 and len(dl.content) > 1024:
                            out_path.write_bytes(dl.content)
                            return True
                    return False
                if status.lower() in ("failed", "error"):
                    return False
    except Exception as exc:
        logger.warning("SiliconFlow digital human adapter error: %s", exc)
    return False


def _call_heygen_api(api_key: str, audio_path: Path, preset: dict[str, Any], out_path: Path) -> bool:
    """Adapter for HeyGen v2 talking avatar video generation."""
    headers = {"X-Api-Key": api_key}
    try:
        with httpx.Client(timeout=45.0) as client:
            up = client.post(
                "https://upload.heygen.com/v1/asset",
                headers={**headers, "Content-Type": "audio/mpeg"},
                content=audio_path.read_bytes(),
            )
            if up.status_code != 200:
                return False
            audio_asset_id = (up.json().get("data") or {}).get("id")
            if not audio_asset_id:
                return False

            gen_payload = {
                "video_inputs": [
                    {
                        "character": {
                            "type": "avatar",
                            "avatar_id": preset.get("heygen_avatar_id", "Joshua_public_pro2_20230608"),
                            "avatar_style": "circle",
                        },
                        "voice": {"type": "audio", "audio_asset_id": audio_asset_id},
                    }
                ],
                "dimension": {"width": 512, "height": 512},
            }
            gen = client.post("https://api.heygen.com/v2/video/generate", json=gen_payload, headers=headers)
            if gen.status_code != 200:
                return False
            video_id = (gen.json().get("data") or {}).get("video_id")
            if not video_id:
                return False

            for _ in range(20):
                time.sleep(3.0)
                st = client.get(
                    "https://api.heygen.com/v1/video_status.get",
                    params={"video_id": video_id},
                    headers=headers,
                )
                if st.status_code != 200:
                    continue
                data = st.json().get("data") or {}
                if data.get("status") == "completed" and data.get("video_url"):
                    dl = client.get(str(data["video_url"]))
                    if dl.status_code == 200 and len(dl.content) > 1024:
                        out_path.write_bytes(dl.content)
                        return True
                if data.get("status") == "failed":
                    return False
    except Exception as exc:
        logger.warning("HeyGen adapter error: %s", exc)
    return False


def _call_did_api(api_key: str, audio_path: Path, avatar_image_path: Path, out_path: Path) -> bool:
    """Adapter for D-ID /talks lip-sync REST API."""
    auth_val = api_key if api_key.startswith("Basic ") else f"Basic {api_key}"
    headers = {"Authorization": auth_val}
    try:
        with httpx.Client(timeout=45.0) as client:
            with avatar_image_path.open("rb") as imf:
                im_up = client.post("https://api.d-id.com/images", headers=headers, files={"image": imf})
            with audio_path.open("rb") as af:
                au_up = client.post("https://api.d-id.com/audios", headers=headers, files={"audio": af})
            if im_up.status_code >= 300 or au_up.status_code >= 300:
                return False
            source_url = im_up.json().get("url")
            audio_url = au_up.json().get("url")
            if not source_url or not audio_url:
                return False

            talk = client.post(
                "https://api.d-id.com/talks",
                headers=headers,
                json={"source_url": source_url, "script": {"type": "audio", "audio_url": audio_url}},
            )
            if talk.status_code >= 300:
                return False
            talk_id = talk.json().get("id")
            if not talk_id:
                return False

            for _ in range(20):
                time.sleep(2.5)
                st = client.get(f"https://api.d-id.com/talks/{talk_id}", headers=headers)
                if st.status_code >= 300:
                    continue
                tdata = st.json()
                if tdata.get("status") == "done" and tdata.get("result_url"):
                    dl = client.get(str(tdata["result_url"]))
                    if dl.status_code == 200 and len(dl.content) > 1024:
                        out_path.write_bytes(dl.content)
                        return True
                if tdata.get("status") in ("error", "rejected"):
                    return False
    except Exception as exc:
        logger.warning("D-ID adapter error: %s", exc)
    return False


def generate_talking_head_clip(
    audio_path: str | Path,
    out_path: str | Path,
    *,
    preset: str = "analyst_aze",
    avatar_image_path: str | Path | None = None,
    provider: str = "auto",
) -> dict[str, Any]:
    """Attempt external Digital Human lip-sync generation; signal clean fallback when unconfigured."""
    aud = Path(audio_path)
    dst = Path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    preset_obj = get_avatar_preset(preset)
    cfg = resolve_digital_human_config()

    eff_prov = (provider if provider and provider != "auto" else cfg["provider"]).strip().lower()
    if eff_prov in ("pip", "pip_fallback", "pip_compositor", "offline"):
        return {
            "ok": False,
            "fallback_to_pip": True,
            "provider": "pip_compositor",
            "reason": "Explicit offline PiP mode requested",
        }

    img_path = Path(avatar_image_path) if avatar_image_path and Path(avatar_image_path).is_file() else None

    if eff_prov in ("musetalk", "sadtalker") or (eff_prov == "auto" and cfg["api_url"]):
        if cfg["api_url"] and aud.is_file() and img_path is not None:
            mode = "sadtalker" if "sadtalker" in eff_prov or "sadtalker" in cfg["api_url"].lower() else "musetalk"
            if _call_local_musetalk_or_sadtalker(cfg["api_url"], aud, img_path, dst, mode=mode):
                return {"ok": True, "fallback_to_pip": False, "provider": mode, "video_path": str(dst)}

    if eff_prov == "heygen" or (eff_prov == "auto" and (get_setting("heygen_api_key", "") or os.getenv("HEYGEN_API_KEY", ""))):
        h_key = get_setting("heygen_api_key", "") or os.getenv("HEYGEN_API_KEY", "") or cfg["api_key"]
        if h_key and aud.is_file():
            if _call_heygen_api(h_key, aud, preset_obj, dst):
                return {"ok": True, "fallback_to_pip": False, "provider": "heygen", "video_path": str(dst)}

    if eff_prov == "did" or (eff_prov == "auto" and (get_setting("did_api_key", "") or os.getenv("DID_API_KEY", ""))):
        d_key = get_setting("did_api_key", "") or os.getenv("DID_API_KEY", "") or cfg["api_key"]
        if d_key and aud.is_file() and img_path is not None:
            if _call_did_api(d_key, aud, img_path, dst):
                return {"ok": True, "fallback_to_pip": False, "provider": "did", "video_path": str(dst)}

    if eff_prov == "siliconflow" and cfg["siliconflow_key"] and aud.is_file() and img_path is not None:
        if _call_siliconflow_avatar(cfg["siliconflow_key"], aud, img_path, dst):
            return {"ok": True, "fallback_to_pip": False, "provider": "siliconflow", "video_path": str(dst)}

    return {
        "ok": False,
        "fallback_to_pip": True,
        "provider": "pip_compositor",
        "reason": "No external lip-sync endpoint configured; using zero-config audio-reactive PiP compositor",
    }
