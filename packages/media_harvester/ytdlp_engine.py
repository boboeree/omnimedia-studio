"""Native `yt_dlp.YoutubeDL` Python SDK harvesting engine with domestic fallback and FFmpeg post-processing."""

from __future__ import annotations

import math
import re
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Any, Callable

import httpx
import yt_dlp
from PIL import Image, ImageDraw
from yt_dlp.utils import download_range_func

from packages.core.config import resolve_cjk_font
from packages.core.media_probe import compute_dhash, extract_frame, hamming_distance, probe_media

from .domestic_resolvers import (
    DOMESTIC_SUPPORTED_PLATFORMS,
    download_domestic_media,
    probe_domestic_media,
)
from .storage_repo import (
    ASSETS_DIR,
    COVERS_DIR,
    HARVEST_TMP_DIR,
    create_harvest_job,
    normalize_tags,
    register_harvested_material,
    resolve_cookies_file,
    update_harvest_job,
)
from .url_router import DESKTOP_UA, MOBILE_UA, PLATFORM_CATALOG, parse_and_route_url

QUALITY_PRESETS: dict[str, dict[str, Any]] = {
    "1080p": {
        "key": "1080p",
        "label": "1080P 全高清 (H.264/AAC)",
        "max_height": 1080,
        "mode": "video",
        "ytdlp_format": (
            "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/"
            "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best"
        ),
    },
    "720p": {
        "key": "720p",
        "label": "720P 高清标准 (H.264/AAC)",
        "max_height": 720,
        "mode": "video",
        "ytdlp_format": (
            "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/"
            "bestvideo[height<=720]+bestaudio/best[height<=720]/best"
        ),
    },
    "480p": {
        "key": "480p",
        "label": "480P 轻量速采 (H.264/AAC)",
        "max_height": 480,
        "mode": "video",
        "ytdlp_format": (
            "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/"
            "bestvideo[height<=480]+bestaudio/best[height<=480]/best"
        ),
    },
    "audio_mp3": {
        "key": "audio_mp3",
        "label": "纯音频 MP3 (192kbps)",
        "max_height": 0,
        "mode": "audio",
        "ytdlp_format": "bestaudio/best",
    },
}

_DIAGNOSTICS_CACHE: dict[str, Any] | None = None


class _SilentYtdlpLogger:
    """Suppress noisy yt-dlp console prints so probes/fallbacks stay clean."""

    def debug(self, msg: str) -> None:
        return None

    def info(self, msg: str) -> None:
        return None

    def warning(self, msg: str) -> None:
        return None

    def error(self, msg: str) -> None:
        return None


def _query_binary_version(binary: str) -> str:
    try:
        out = subprocess.check_output(
            [binary, "-version"],
            text=True,
            timeout=5,
            stderr=subprocess.STDOUT,
        )
        first = (out.splitlines() or [""])[0].strip()
        return first
    except (OSError, subprocess.SubprocessError):
        return ""


def get_ytdlp_diagnostics() -> dict[str, Any]:
    """Return `yt_dlp` Python SDK version, built-in extractor count, FFmpeg/FFprobe diagnostics, and platform matrix."""
    global _DIAGNOSTICS_CACHE
    if _DIAGNOSTICS_CACHE is not None:
        return dict(_DIAGNOSTICS_CACHE)

    extractor_classes = list(yt_dlp.extractor.gen_extractor_classes())
    extractor_count = len(extractor_classes)
    sample_extractors = sorted(
        {
            str(getattr(cls, "IE_NAME", cls.__name__))
            for cls in extractor_classes[:80]
            if getattr(cls, "IE_NAME", None)
        }
    )[:25]

    ffmpeg_ver = _query_binary_version("ffmpeg")
    ffprobe_ver = _query_binary_version("ffprobe")

    platform_matrix = [
        {
            "platform": key,
            "label": spec["label"],
            "domains": spec["domains"],
            "is_domestic": spec["is_domestic"],
            "watermark_free": spec["watermark_free"],
            "engine": spec["engine"],
            "cookie_supported": True,
        }
        for key, spec in PLATFORM_CATALOG.items()
    ]

    _DIAGNOSTICS_CACHE = {
        "sdk": "yt_dlp.YoutubeDL",
        "yt_dlp_version": str(yt_dlp.version.__version__),
        "extractor_count": extractor_count,
        "domestic_resolver_count": len(DOMESTIC_SUPPORTED_PLATFORMS),
        "total_supported_extractors": extractor_count + len(DOMESTIC_SUPPORTED_PLATFORMS),
        "sample_extractors": sample_extractors,
        "ffmpeg_available": bool(ffmpeg_ver),
        "ffmpeg_version": ffmpeg_ver,
        "ffprobe_available": bool(ffprobe_ver),
        "ffprobe_version": ffprobe_ver,
        "quality_presets": list(QUALITY_PRESETS.keys()),
        "quality_preset_details": QUALITY_PRESETS,
        "supported_platforms": platform_matrix,
        "supported_platform_count": len(platform_matrix),
    }
    return dict(_DIAGNOSTICS_CACHE)


def _headers_for_platform(platform: str) -> dict[str, str]:
    if platform in ("wikimedia", "archive_org"):
        return {
            "User-Agent": "OmniMediaStudio/3.0 (https://omnimedia.local; media-harvester) Python-httpx",
            "Accept": "*/*",
        }
    spec = PLATFORM_CATALOG.get(platform, {})
    ua = MOBILE_UA if spec.get("prefer_mobile_ua") else DESKTOP_UA
    headers = {"User-Agent": ua}
    if platform == "bilibili":
        headers["Referer"] = "https://www.bilibili.com/"
    elif platform == "douyin":
        headers["Referer"] = "https://www.douyin.com/"
    elif platform == "xiaohongshu":
        headers["Referer"] = "https://www.xiaohongshu.com/"
    elif platform == "weibo":
        headers["Referer"] = "https://weibo.com/"
    return headers


def _estimate_format_size(fmt: dict[str, Any], duration_sec: float) -> int:
    exact = fmt.get("filesize") or fmt.get("filesize_approx")
    if exact and int(exact) > 0:
        return int(exact)
    tbr = float(fmt.get("tbr") or fmt.get("vbr") or fmt.get("abr") or 0.0)
    if tbr > 0 and duration_sec > 0:
        return int((tbr * 1000.0 / 8.0) * duration_sec)
    return 0


def _normalize_ytdlp_formats(
    raw_formats: list[dict[str, Any]],
    duration_sec: float,
) -> list[dict[str, Any]]:
    """Bucket raw `yt_dlp` format dicts into `1080p`, `720p`, `480p`, and `audio_only` tiers."""
    video_fmts: list[dict[str, Any]] = []
    audio_fmts: list[dict[str, Any]] = []

    for f in raw_formats or []:
        if not isinstance(f, dict):
            continue
        vcodec = str(f.get("vcodec") or "none")
        acodec = str(f.get("acodec") or "none")
        height = int(f.get("height") or 0)
        if vcodec != "none" and (height > 0 or f.get("ext") in ("mp4", "webm", "mov", "mkv", "ogv")):
            video_fmts.append(f)
        elif vcodec == "none" and acodec != "none":
            audio_fmts.append(f)

    def _pick_tier(max_h: int, min_h: int = 0) -> dict[str, Any] | None:
        if not video_fmts:
            return None
        within = [f for f in video_fmts if min_h <= int(f.get("height") or max_h) <= max_h]
        pool = within if within else video_fmts
        pool_sorted = sorted(
            pool,
            key=lambda x: (
                1 if str(x.get("vcodec") or "").startswith(("avc", "h264")) else 0,
                int(x.get("height") or 0) if int(x.get("height") or 0) <= max_h else -int(x.get("height") or 0),
                float(x.get("tbr") or 0.0),
            ),
            reverse=True,
        )
        return pool_sorted[0] if pool_sorted else None

    tiers: list[dict[str, Any]] = []
    for tier_key, cap_h in (("1080p", 1080), ("720p", 720), ("480p", 480)):
        chosen = _pick_tier(cap_h)
        if chosen:
            est = _estimate_format_size(chosen, duration_sec)
            vc = str(chosen.get("vcodec") or "h264")
            ac = str(chosen.get("acodec") or "aac")
            tiers.append(
                {
                    "tier": tier_key,
                    "available": True,
                    "format_id": str(chosen.get("format_id") or tier_key),
                    "ext": str(chosen.get("ext") or "mp4"),
                    "width": int(chosen.get("width") or 0),
                    "height": int(chosen.get("height") or 0),
                    "fps": round(float(chosen.get("fps") or 0.0), 2),
                    "codec": f"{vc}/{ac}" if ac != "none" else vc,
                    "vcodec": vc,
                    "acodec": ac,
                    "filesize": est,
                    "estimated_bytes": est,
                    "filesize_bytes": est,
                }
            )

    best_audio = None
    if audio_fmts:
        best_audio = sorted(audio_fmts, key=lambda x: float(x.get("abr") or x.get("tbr") or 0.0), reverse=True)[0]
    elif video_fmts:
        best_audio = video_fmts[0]

    if best_audio is not None:
        a_est = _estimate_format_size(best_audio, duration_sec)
        ac = str(best_audio.get("acodec") or "mp3")
        tiers.append(
            {
                "tier": "audio_only",
                "available": True,
                "format_id": str(best_audio.get("format_id") or "audio_only"),
                "ext": "mp3",
                "width": 0,
                "height": 0,
                "fps": 0.0,
                "codec": f"MP3/{ac}",
                "vcodec": "none",
                "acodec": ac,
                "filesize": a_est,
                "estimated_bytes": a_est,
                "filesize_bytes": a_est,
            }
        )
    return tiers


def _probe_direct_media_fallback(route: dict[str, Any], timeout_sec: float = 15.0) -> dict[str, Any]:
    """Probe a direct `.mp4`/`.webm`/`.ogv`/`.m3u8` URL via HTTP HEAD + ffprobe."""
    url = str(route.get("url") or "")
    platform = str(route.get("platform") or "generic")
    headers = _headers_for_platform(platform)
    size_bytes = 0
    try:
        with httpx.Client(timeout=min(10.0, timeout_sec), follow_redirects=True, headers=headers) as client:
            with client.stream("GET", url) as resp:
                resp.raise_for_status()
                cl = resp.headers.get("content-length")
                if cl and cl.isdigit():
                    size_bytes = int(cl)
    except Exception:
        pass

    duration_sec = 0.0
    width = 1280
    height = 720
    vcodec = "h264"
    acodec = "aac"
    try:
        header_blob = "".join(f"{k}: {v}\r\n" for k, v in headers.items())
        raw = subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-headers",
                header_blob,
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                url,
            ],
            text=True,
            timeout=min(15, int(timeout_sec)),
            stderr=subprocess.DEVNULL,
        )
        import json as _json

        pdata = _json.loads(raw)
        fmt = pdata.get("format") or {}
        if fmt.get("duration"):
            duration_sec = round(float(fmt["duration"]), 2)
        for st in pdata.get("streams") or []:
            if st.get("codec_type") == "video":
                width = int(st.get("width") or width)
                height = int(st.get("height") or height)
                vcodec = str(st.get("codec_name") or vcodec)
            elif st.get("codec_type") == "audio":
                acodec = str(st.get("codec_name") or acodec)
    except Exception:
        pass

    raw_title = str(route.get("share_title_hint") or route.get("item_id") or Path(url.split("?", 1)[0]).stem or "直链媒体素材")
    tiers = [
        {
            "tier": k,
            "available": True,
            "format_id": f"direct_{k}",
            "ext": "mp3" if k == "audio_only" else "mp4",
            "width": 0 if k == "audio_only" else width,
            "height": 0 if k == "audio_only" else height,
            "fps": 25.0 if k != "audio_only" else 0.0,
            "codec": "MP3" if k == "audio_only" else f"{vcodec.upper()}/{acodec.upper()}",
            "vcodec": "none" if k == "audio_only" else vcodec,
            "acodec": acodec,
            "filesize": size_bytes,
            "estimated_bytes": size_bytes,
            "filesize_bytes": size_bytes,
        }
        for k in ("1080p", "720p", "480p", "audio_only")
    ]
    return {
        "ok": True,
        "engine": "direct_stream_probe",
        "platform": platform,
        "url": url,
        "item_id": str(route.get("item_id") or ""),
        "title": raw_title[:160],
        "uploader": platform,
        "duration_sec": duration_sec,
        "view_count": 0,
        "like_count": 0,
        "thumbnail": "",
        "description": raw_title,
        "subtitle_langs": [],
        "formats": tiers,
        "format_map": {t["tier"]: t for t in tiers},
        "available_qualities": [t["tier"] for t in tiers],
    }


def probe_media_url(
    raw_input: str,
    cookies_path: str | Path | None = None,
    timeout_sec: int | float = 25,
) -> dict[str, Any]:
    """Probe remote media metadata & quality tiers via `yt_dlp.YoutubeDL`, with domestic anti-bot fallback."""
    route = parse_and_route_url(
        raw_input,
        resolve_redirects=True,
        timeout_sec=min(10.0, float(timeout_sec)),
    )
    if not route.get("valid") or not route.get("url"):
        raise ValueError(f"无法从输入中识别有效的媒体链接或平台口令: {raw_input!r}")

    platform = str(route["platform"])
    target_url = str(route["url"])
    resolved_cookie = resolve_cookies_file(platform, cookies_path)

    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": max(5, int(timeout_sec)),
        "skip_download": True,
        "extract_flat": False,
        "geo_bypass": True,
        "nocheckcertificate": True,
        "http_headers": _headers_for_platform(platform),
        "logger": _SilentYtdlpLogger(),
    }
    if resolved_cookie:
        ydl_opts["cookiefile"] = resolved_cookie

    ytdlp_err: Exception | None = None
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(target_url, download=False)
        if isinstance(info, dict) and info.get("entries"):
            entries = [e for e in info["entries"] if isinstance(e, dict)]
            if entries:
                info = entries[0]

        if isinstance(info, dict):
            duration_sec = round(float(info.get("duration") or 0.0), 2)
            raw_formats = info.get("formats") or ([info] if info.get("url") else [])
            tiers = _normalize_ytdlp_formats(raw_formats, duration_sec)
            subs = dict(info.get("subtitles") or {})
            auto_caps = dict(info.get("automatic_captions") or {})
            sub_langs = sorted({*subs.keys(), *auto_caps.keys()})[:20]

            return {
                "ok": True,
                "engine": "yt_dlp",
                "extractor": str(info.get("extractor_key") or info.get("extractor") or "yt_dlp"),
                "platform": platform,
                "url": str(info.get("webpage_url") or target_url),
                "item_id": str(route.get("item_id") or info.get("id") or ""),
                "title": str(info.get("title") or route.get("share_title_hint") or "未命名视频")[:160],
                "uploader": str(info.get("uploader") or info.get("channel") or info.get("creator") or ""),
                "duration_sec": duration_sec,
                "view_count": int(info.get("view_count") or 0),
                "like_count": int(info.get("like_count") or 0),
                "thumbnail": str(info.get("thumbnail") or ""),
                "description": str(info.get("description") or "")[:500],
                "subtitle_langs": sub_langs,
                "formats": tiers,
                "format_map": {t["tier"]: t for t in tiers},
                "available_qualities": [t["tier"] for t in tiers if t.get("available")],
            }
    except Exception as exc:
        ytdlp_err = exc

    # Automatic fallback 1: Domestic watermark-free anti-bot resolvers
    if platform in DOMESTIC_SUPPORTED_PLATFORMS:
        try:
            dom_info = probe_domestic_media(
                route,
                cookies_path=resolved_cookie,
                timeout_sec=float(timeout_sec),
            )
            dom_info["ytdlp_fallback_reason"] = str(ytdlp_err or "")[:200]
            return dom_info
        except Exception as dom_exc:
            raise RuntimeError(
                f"探测失败 [{platform}] — yt-dlp: {ytdlp_err}; 国内解析器: {dom_exc}"
            ) from dom_exc

    # Automatic fallback 2: Direct media stream probe
    if route.get("is_direct_media") or platform in ("wikimedia", "archive_org"):
        return _probe_direct_media_fallback(route, timeout_sec=float(timeout_sec))

    raise RuntimeError(f"媒体元数据探测失败 [{platform}]: {ytdlp_err}")


def clamp_delogo_box(
    x: int | float,
    y: int | float,
    w: int | float,
    h: int | float,
    frame_w: int,
    frame_h: int,
) -> tuple[int, int, int, int] | None:
    """Strictly clamp a `delogo` rectangle inside FFmpeg bounds: `x>=2, y>=2, x+w<=W-4, y+h<=H-4`."""
    if frame_w < 24 or frame_h < 24:
        return None
    px = int(round(x * frame_w)) if isinstance(x, float) and 0.0 < x < 1.0 else int(x)
    py = int(round(y * frame_h)) if isinstance(y, float) and 0.0 < y < 1.0 else int(y)
    pw = int(round(w * frame_w)) if isinstance(w, float) and 0.0 < w <= 1.0 else int(w)
    ph = int(round(h * frame_h)) if isinstance(h, float) and 0.0 < h <= 1.0 else int(h)

    xi = max(2, min(px, frame_w - 8))
    yi = max(2, min(py, frame_h - 8))
    wi = max(4, min(pw, frame_w - 4 - xi))
    hi = max(4, min(ph, frame_h - 4 - yi))

    if xi < 2 or yi < 2 or wi < 4 or hi < 4:
        return None
    if (xi + wi) > (frame_w - 4) or (yi + hi) > (frame_h - 4):
        return None
    return (xi, yi, wi, hi)


def default_delogo_boxes(frame_w: int, frame_h: int) -> list[tuple[int, int, int, int]]:
    """Return safe top-right & bottom-right corner watermark boxes clamped strictly within `[2, W-4]`."""
    raw_candidates = [
        (0.78, 0.03, 0.19, 0.08),
        (0.76, 0.88, 0.21, 0.08),
    ]
    out: list[tuple[int, int, int, int]] = []
    for rx, ry, rw, rh in raw_candidates:
        box = clamp_delogo_box(rx, ry, rw, rh, frame_w, frame_h)
        if box is not None:
            out.append(box)
    return out


def _format_srt_timestamp(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hrs = ms_total // 3_600_000
    rem = ms_total % 3_600_000
    mins = rem // 60_000
    rem %= 60_000
    secs = rem // 1000
    ms = rem % 1000
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def write_cues_to_srt(cues: list[dict[str, Any]], out_srt: Path) -> str:
    """Serialize `[{start, end, text}]` subtitle cues into a valid UTF-8 `.srt` file."""
    blocks: list[str] = []
    idx = 1
    for cue in cues:
        txt = str(cue.get("text") or cue.get("content") or "").strip()
        if not txt:
            continue
        st = max(0.0, float(cue.get("start") or cue.get("from") or 0.0))
        ed = max(st + 0.3, float(cue.get("end") or cue.get("to") or (st + 2.0)))
        blocks.append(f"{idx}\n{_format_srt_timestamp(st)} --> {_format_srt_timestamp(ed)}\n{txt}\n")
        idx += 1
    if not blocks:
        return ""
    out_srt.parent.mkdir(parents=True, exist_ok=True)
    out_srt.write_text("\n".join(blocks), encoding="utf-8")
    return str(out_srt)


def _render_audio_cover_jpg(title: str, platform: str, out_jpg: Path) -> str:
    """Render a clean studio audio waveform cover `.jpg` when harvesting in `audio` mode."""
    out_jpg.parent.mkdir(parents=True, exist_ok=True)
    w, h = 1280, 720
    img = Image.new("RGB", (w, h), (15, 20, 32))
    draw = ImageDraw.Draw(img)

    for i in range(48):
        x = 120 + i * 22
        amp = int(70 + 110 * abs(math.sin(i * 0.42)))
        y0 = h // 2 - amp
        y1 = h // 2 + amp
        color = (56, 189, 248) if i % 3 else (129, 140, 248)
        draw.rounded_rectangle((x, y0, x + 12, y1), radius=5, fill=color)

    try:
        from PIL import ImageFont

        font_path = resolve_cjk_font(prefer_serif=False)
        font_lg = ImageFont.truetype(font_path, 40)
        font_sm = ImageFont.truetype(font_path, 24)
        draw.text((120, 88), f"AUDIO HARVEST · {platform.upper()}", fill=(148, 163, 184), font=font_sm)
        draw.text((120, 585), (title or "音频素材")[:36], fill=(241, 245, 249), font=font_lg)
    except Exception:
        pass

    img.save(out_jpg, "JPEG", quality=90)
    return str(out_jpg)


def _download_via_ytdlp_sdk(
    url: str,
    *,
    platform: str,
    work_dir: Path,
    quality: str,
    effective_mode: str,
    start_s: float,
    dur_s: float | None,
    extract_subtitles: bool,
    cookies_file: str | None,
    progress_cb: Callable[[dict[str, Any]], None] | None,
) -> dict[str, Any]:
    """Execute download using native `yt_dlp.YoutubeDL` Python SDK."""
    preset = QUALITY_PRESETS.get(quality, QUALITY_PRESETS["720p"])
    fmt_selector = "bestaudio/best" if effective_mode == "audio" else str(preset["ytdlp_format"])

    def _hook(d: dict[str, Any]) -> None:
        if not progress_cb:
            return
        st = d.get("status")
        if st == "downloading":
            dl = float(d.get("downloaded_bytes") or 0.0)
            tot = float(d.get("total_bytes") or d.get("total_bytes_estimate") or 0.0)
            pct = min(72.0, 15.0 + (dl / tot) * 55.0) if tot > 0 else 40.0
            progress_cb({"stage": "downloading", "progress": round(pct, 1), "downloaded_bytes": int(dl)})
        elif st == "finished":
            progress_cb({"stage": "downloaded", "progress": 75.0})

    base_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 2,
        "fragment_retries": 2,
        "geo_bypass": True,
        "nocheckcertificate": True,
        "format": fmt_selector,
        "outtmpl": str(work_dir / "raw_%(id)s.%(ext)s"),
        "http_headers": _headers_for_platform(platform),
        "progress_hooks": [_hook],
        "logger": _SilentYtdlpLogger(),
    }
    if effective_mode == "video":
        base_opts["merge_output_format"] = "mp4"
    if cookies_file:
        base_opts["cookiefile"] = cookies_file
    if extract_subtitles:
        base_opts.update(
            {
                "writesubtitles": True,
                "writeautomaticsub": True,
                "subtitleslangs": ["zh-Hans", "zh-CN", "zh", "en", "en-US"],
                "subtitlesformat": "srt/vtt/best",
            }
        )

    use_range = dur_s is not None and dur_s > 0 and (start_s > 0 or dur_s <= 120.0)
    attempts = [True, False] if use_range else [False]
    last_err: Exception | None = None

    for with_range in attempts:
        opts = dict(base_opts)
        if with_range and dur_s is not None:
            opts["download_ranges"] = download_range_func(None, [(start_s, start_s + dur_s)])
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
                if isinstance(info, dict) and info.get("entries"):
                    entries = [e for e in info["entries"] if isinstance(e, dict)]
                    if entries:
                        info = entries[0]
                prepared = Path(ydl.prepare_filename(info)) if isinstance(info, dict) else None

            candidates = [
                p
                for p in sorted(work_dir.glob("raw_*"))
                if p.is_file()
                and p.suffix.lower() not in (".srt", ".vtt", ".ass", ".json", ".part", ".ytdl")
                and p.stat().st_size > 512
            ]
            if prepared and prepared.is_file() and prepared.stat().st_size > 512:
                raw_file = prepared
            elif candidates:
                raw_file = max(candidates, key=lambda p: p.stat().st_size)
            else:
                raise RuntimeError("yt-dlp 未产出有效的媒体文件")

            sub_files = sorted(
                [p for p in work_dir.glob("raw_*") if p.suffix.lower() in (".srt", ".vtt") and p.stat().st_size > 10]
            )
            return {
                "engine": "yt_dlp",
                "raw_file_path": str(raw_file),
                "already_trimmed": with_range,
                "subtitle_files": [str(p) for p in sub_files],
                "title": str((info or {}).get("title") or ""),
                "uploader": str((info or {}).get("uploader") or (info or {}).get("channel") or ""),
                "thumbnail": str((info or {}).get("thumbnail") or ""),
                "webpage_url": str((info or {}).get("webpage_url") or url),
                "view_count": int((info or {}).get("view_count") or 0),
                "like_count": int((info or {}).get("like_count") or 0),
                "cc_subtitles": [],
            }
        except Exception as exc:
            last_err = exc
            continue

    raise RuntimeError(f"yt-dlp SDK 下载失败: {last_err}")


def harvest_with_ytdlp(
    raw_input: str,
    quality: str = "720p",
    mode: str = "video",
    clip_start_sec: float | None = None,
    clip_end_sec: float | None = None,
    max_seconds: float | int | None = 60,
    extract_subtitles: bool = True,
    extract_audio_mp3: bool = False,
    auto_dewatermark: bool = False,
    cookies_path: str | Path | None = None,
    tags: list[str] | str | None = None,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Harvest video or audio across 1,800+ sites via `yt_dlp.YoutubeDL` + domestic resolvers + FFmpeg normalization."""
    route = parse_and_route_url(raw_input, resolve_redirects=True, timeout_sec=10.0)
    if not route.get("valid") or not route.get("url"):
        raise ValueError(f"无法解析输入链接或分享文本: {raw_input!r}")

    platform = str(route["platform"])
    target_url = str(route["url"])
    norm_quality = quality if quality in QUALITY_PRESETS else "720p"
    effective_mode = "audio" if (mode == "audio" or norm_quality == "audio_mp3") else "video"
    cookies_file = resolve_cookies_file(platform, cookies_path)

    start_s = max(0.0, float(clip_start_sec or 0.0))
    dur_s: float | None = None
    if clip_end_sec is not None and float(clip_end_sec) > start_s:
        dur_s = float(clip_end_sec) - start_s
    elif max_seconds is not None and float(max_seconds) > 0:
        dur_s = float(max_seconds)

    job = create_harvest_job(
        raw_input,
        resolved_url=target_url,
        platform=platform,
        mode=effective_mode,
        quality=norm_quality,
        options={
            "clip_start_sec": clip_start_sec,
            "clip_end_sec": clip_end_sec,
            "max_seconds": max_seconds,
            "extract_subtitles": extract_subtitles,
            "extract_audio_mp3": extract_audio_mp3,
            "auto_dewatermark": auto_dewatermark,
            "tags": normalize_tags(tags),
        },
    )
    job_uid = str(job["job_uid"])
    work_dir = HARVEST_TMP_DIR / job_uid
    work_dir.mkdir(parents=True, exist_ok=True)

    try:
        if progress_cb:
            progress_cb({"stage": "starting", "progress": 10.0, "platform": platform, "url": target_url})

        dl_meta: dict[str, Any] | None = None
        ytdlp_error_msg = ""

        # Step 1: Attempt native yt_dlp.YoutubeDL Python SDK download
        try:
            dl_meta = _download_via_ytdlp_sdk(
                target_url,
                platform=platform,
                work_dir=work_dir,
                quality=norm_quality,
                effective_mode=effective_mode,
                start_s=start_s,
                dur_s=dur_s,
                extract_subtitles=extract_subtitles,
                cookies_file=cookies_file,
                progress_cb=progress_cb,
            )
        except Exception as ytdlp_exc:
            ytdlp_error_msg = str(ytdlp_exc)

        # Step 2: Seamless fallback to domestic watermark-free resolvers on Bilibili/Douyin/XHS/Kuaishou/Weibo
        if dl_meta is None and platform in DOMESTIC_SUPPORTED_PLATFORMS:
            dom_dl = download_domestic_media(
                route,
                out_dir=work_dir,
                quality=norm_quality,
                mode=effective_mode,
                clip_start_sec=clip_start_sec,
                clip_end_sec=clip_end_sec,
                max_seconds=max_seconds,
                cookies_path=cookies_file,
                progress_cb=progress_cb,
            )
            dl_meta = {
                "engine": str(dom_dl.get("engine") or "domestic_resolver"),
                "raw_file_path": str(dom_dl["raw_file_path"]),
                "already_trimmed": bool(dom_dl.get("already_trimmed", False)),
                "subtitle_files": [],
                "title": str(dom_dl.get("title") or ""),
                "uploader": str(dom_dl.get("uploader") or ""),
                "thumbnail": str(dom_dl.get("thumbnail") or ""),
                "webpage_url": str(dom_dl.get("url") or target_url),
                "view_count": int(dom_dl.get("view_count") or 0),
                "like_count": int(dom_dl.get("like_count") or 0),
                "cc_subtitles": list(dom_dl.get("cc_subtitles") or []),
                "watermark_free": bool(dom_dl.get("watermark_free", True)),
            }

        # Step 3: Direct FFmpeg HTTP stream fallback for direct `.mp4`/`.webm`/`.m3u8` URLs
        if dl_meta is None and (route.get("is_direct_media") or platform in ("wikimedia", "archive_org")):
            hdrs = _headers_for_platform(platform)
            hdr_blob = "".join(f"{k}: {v}\r\n" for k, v in hdrs.items())
            raw_direct = work_dir / f"direct_raw.{'mp3' if effective_mode == 'audio' else 'mp4'}"
            ff_direct = ["ffmpeg", "-y", "-headers", hdr_blob]
            if start_s > 0:
                ff_direct.extend(["-ss", f"{start_s:.3f}"])
            ff_direct.extend(["-i", target_url])
            if dur_s is not None and dur_s > 0:
                ff_direct.extend(["-t", f"{dur_s:.3f}"])
            if effective_mode == "audio":
                ff_direct.extend(["-vn", "-c:a", "libmp3lame", "-q:a", "2", str(raw_direct)])
            else:
                ff_direct.extend(
                    [
                        "-c:v",
                        "libx264",
                        "-preset",
                        "veryfast",
                        "-crf",
                        "23",
                        "-pix_fmt",
                        "yuv420p",
                        "-c:a",
                        "aac",
                        "-b:a",
                        "128k",
                        "-movflags",
                        "+faststart",
                        str(raw_direct),
                    ]
                )
            d_res = subprocess.run(ff_direct, capture_output=True, text=True, timeout=75)
            if d_res.returncode == 0 and raw_direct.is_file() and raw_direct.stat().st_size > 1024:
                dl_meta = {
                    "engine": "ffmpeg_direct_stream",
                    "raw_file_path": str(raw_direct),
                    "already_trimmed": True,
                    "subtitle_files": [],
                    "title": str(route.get("share_title_hint") or route.get("item_id") or Path(target_url).stem),
                    "uploader": platform,
                    "thumbnail": "",
                    "webpage_url": target_url,
                    "view_count": 0,
                    "like_count": 0,
                    "cc_subtitles": [],
                }

        if dl_meta is None:
            raise RuntimeError(f"媒体采集失败 [{platform}]: {ytdlp_error_msg}")

        raw_path = Path(str(dl_meta["raw_file_path"]))
        already_trimmed = bool(dl_meta.get("already_trimmed", False))
        engine_used = str(dl_meta.get("engine") or "yt_dlp")
        title = (
            str(dl_meta.get("title") or route.get("share_title_hint") or route.get("item_id") or f"{platform}_clip")
            .strip()[:150]
        )

        uid = uuid.uuid4().hex[:8]
        safe_slug = re.sub(r"[^a-zA-Z0-9_-]", "", str(route.get("item_id") or platform))[:18] or platform
        stem = f"harvest_{platform}_{safe_slug}_{uid}"

        out_cover = COVERS_DIR / f"{stem}.jpg"
        saved_sub_path = ""
        saved_audio_path = ""
        dhash_before = ""
        dhash_after = ""
        h_dist = 0
        delogo_applied: list[tuple[int, int, int, int]] = []

        if progress_cb:
            progress_cb({"stage": "post_processing", "progress": 82.0})

        if effective_mode == "audio":
            out_file = ASSETS_DIR / f"{stem}.mp3"
            ff_audio = ["ffmpeg", "-y"]
            if not already_trimmed and start_s > 0:
                ff_audio.extend(["-ss", f"{start_s:.3f}"])
            ff_audio.extend(["-i", str(raw_path)])
            if not already_trimmed and dur_s is not None and dur_s > 0:
                ff_audio.extend(["-t", f"{dur_s:.3f}"])
            ff_audio.extend(["-vn", "-c:a", "libmp3lame", "-b:a", "192k", str(out_file)])
            res_a = subprocess.run(ff_audio, capture_output=True, text=True, timeout=60)
            if res_a.returncode != 0 or not out_file.is_file() or out_file.stat().st_size < 512:
                raise RuntimeError(f"FFmpeg MP3 音频转码失败: {(res_a.stderr or '')[-240:]}")
            saved_audio_path = str(out_file)
            _render_audio_cover_jpg(title, platform, out_cover)
            asset_type = "audio"
        else:
            out_file = ASSETS_DIR / f"{stem}.mp4"
            raw_probe = probe_media(raw_path)
            raw_w = int(raw_probe.get("width") or 0)
            raw_h = int(raw_probe.get("height") or 0)
            has_audio = bool(raw_probe.get("has_audio"))

            if auto_dewatermark:
                before_jpg = work_dir / "before_audit.jpg"
                extract_frame(raw_path, before_jpg, timestamp_sec=0.5)
                if before_jpg.is_file():
                    dhash_before = compute_dhash(before_jpg)

            vf_filters: list[str] = []
            if auto_dewatermark and raw_w >= 24 and raw_h >= 24:
                delogo_applied = default_delogo_boxes(raw_w, raw_h)
                for bx, by, bw, bh in delogo_applied:
                    vf_filters.append(f"delogo=x={bx}:y={by}:w={bw}:h={bh}:show=0")
                vf_filters.append("eq=brightness=0.015:contrast=1.03:saturation=1.04")

            max_h = int(QUALITY_PRESETS.get(norm_quality, QUALITY_PRESETS["720p"])["max_height"] or 720)
            if raw_w > 0 and raw_h > 0:
                short_edge = min(raw_w, raw_h)
                if short_edge > max_h:
                    if raw_w >= raw_h:
                        vf_filters.append(f"scale=-2:{max_h}")
                    else:
                        vf_filters.append(f"scale={max_h}:-2")
            vf_filters.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")

            ff_vid: list[str] = ["ffmpeg", "-y"]
            if not already_trimmed and start_s > 0:
                ff_vid.extend(["-ss", f"{start_s:.3f}"])
            ff_vid.extend(["-i", str(raw_path)])
            if not already_trimmed and dur_s is not None and dur_s > 0:
                ff_vid.extend(["-t", f"{dur_s:.3f}"])

            ff_vid.extend(["-vf", ",".join(vf_filters)])
            ff_vid.extend(
                [
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "23",
                    "-pix_fmt",
                    "yuv420p",
                ]
            )
            if has_audio:
                ff_vid.extend(["-c:a", "aac", "-b:a", "128k"])
            else:
                ff_vid.append("-an")
            if auto_dewatermark:
                ff_vid.extend(["-map_metadata", "-1"])
            ff_vid.extend(["-movflags", "+faststart", str(out_file)])

            res_v = subprocess.run(ff_vid, capture_output=True, text=True, timeout=120)
            if res_v.returncode != 0 or not out_file.is_file() or out_file.stat().st_size < 1024:
                raise RuntimeError(f"FFmpeg H.264 规范化转码失败: {(res_v.stderr or '')[-260:]}")

            extract_frame(out_file, out_cover, timestamp_sec=0.6)
            if out_cover.is_file():
                dhash_after = compute_dhash(out_cover)
                if dhash_before and dhash_after:
                    h_dist = max(0, hamming_distance(dhash_before, dhash_after))

            if extract_audio_mp3 and has_audio:
                mp3_sidecar = ASSETS_DIR / f"{stem}_audio.mp3"
                res_mp3 = subprocess.run(
                    ["ffmpeg", "-y", "-i", str(out_file), "-vn", "-c:a", "libmp3lame", "-q:a", "2", str(mp3_sidecar)],
                    capture_output=True,
                    text=True,
                    timeout=45,
                )
                if res_mp3.returncode == 0 and mp3_sidecar.is_file():
                    saved_audio_path = str(mp3_sidecar)

            asset_type = "video"

        # Step 4: Save optional `.srt`/`.vtt` subtitles
        cc_subtitles: list[dict[str, Any]] = list(dl_meta.get("cc_subtitles") or [])
        if extract_subtitles:
            sub_files = [Path(p) for p in (dl_meta.get("subtitle_files") or []) if Path(p).is_file()]
            if sub_files:
                chosen_sub = sub_files[0]
                dest_sub = ASSETS_DIR / f"{stem}{chosen_sub.suffix.lower()}"
                shutil.copy2(chosen_sub, dest_sub)
                saved_sub_path = str(dest_sub)
            elif cc_subtitles:
                dest_srt = ASSETS_DIR / f"{stem}.srt"
                saved_sub_path = write_cues_to_srt(cc_subtitles, dest_srt)

        watermark_removed_flag = 1 if (auto_dewatermark or dl_meta.get("watermark_free")) else 0
        final_tags = normalize_tags([*(normalize_tags(tags)), platform, norm_quality])

        record = register_harvested_material(
            title=title,
            source_platform=platform,
            source_provider=engine_used,
            source_url=str(dl_meta.get("webpage_url") or target_url),
            asset_type=asset_type,
            category="harvested",
            file_path=out_file,
            cover_path=out_cover if out_cover.is_file() else None,
            subtitle_path=saved_sub_path or None,
            audio_path=saved_audio_path or None,
            author=str(dl_meta.get("uploader") or ""),
            watermark_removed=watermark_removed_flag,
            dhash_before=dhash_before,
            dhash_after=dhash_after,
            hamming_dist=h_dist,
            tags=final_tags,
            cc_subtitles=cc_subtitles,
            metadata={
                "job_uid": job_uid,
                "engine": engine_used,
                "quality": norm_quality,
                "mode": effective_mode,
                "clip_start_sec": clip_start_sec,
                "clip_end_sec": clip_end_sec,
                "max_seconds": max_seconds,
                "auto_dewatermark": bool(auto_dewatermark),
                "delogo_boxes": delogo_applied,
                "view_count": int(dl_meta.get("view_count") or 0),
                "like_count": int(dl_meta.get("like_count") or 0),
                "ytdlp_fallback_triggered": bool(ytdlp_error_msg),
            },
        )

        update_harvest_job(
            job_uid,
            engine=engine_used,
            status="completed",
            progress=100.0,
            media_asset_id=int(record["asset_id"]),
            broll_id=int(record["broll_id"]),
            file_path=str(out_file),
            cover_path=str(out_cover) if out_cover.is_file() else "",
            subtitle_path=saved_sub_path,
            audio_path=saved_audio_path,
            title=title,
            duration_sec=float(record.get("duration_sec") or 0.0),
            result={"asset_id": record["asset_id"], "broll_id": record["broll_id"], "media_url": record["media_url"]},
        )

        if progress_cb:
            progress_cb({"stage": "completed", "progress": 100.0, "asset_id": record["asset_id"]})

        return {
            "ok": True,
            "job_uid": job_uid,
            "engine": engine_used,
            "asset": record,
            **record,
        }
    except Exception as exc:
        update_harvest_job(
            job_uid,
            status="failed",
            error_message=str(exc)[:500],
        )
        raise
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
