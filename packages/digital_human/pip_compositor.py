"""Zero-config offline Picture-in-Picture (PiP) animated presenter badge compositor with audio-reactive speaking rings."""

from __future__ import annotations

import array
import logging
import math
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import RENDERS_DIR, resolve_cjk_font
from packages.core.media_probe import media_url_for, probe_media

from .providers import generate_talking_head_clip, get_avatar_preset

logger = logging.getLogger(__name__)


def _load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        fpath = resolve_cjk_font(prefer_serif=False)
        if fpath and Path(fpath).is_file():
            return ImageFont.truetype(fpath, size=max(10, int(size)))
    except Exception:
        pass
    return ImageFont.load_default()


def _extract_audio_reactivity_states(
    media_path: str | Path | None,
    duration_sec: float,
    step_sec: float = 0.125,
) -> list[int]:
    """Analyze audio RMS energy in 125ms steps and quantize into 4 speaking states [0=rest, 1=low, 2=mid, 3=peak]."""
    total_steps = max(2, int(math.ceil(max(0.5, duration_sec) / step_sec)))
    ffmpeg = shutil.which("ffmpeg")

    if ffmpeg and media_path and Path(media_path).is_file():
        try:
            sr = 4000
            res = subprocess.run(
                [
                    ffmpeg,
                    "-v",
                    "quiet",
                    "-i",
                    str(media_path),
                    "-f",
                    "s16le",
                    "-ac",
                    "1",
                    "-ar",
                    str(sr),
                    "-",
                ],
                capture_output=True,
                timeout=20,
                check=False,
            )
            raw = res.stdout
            if res.returncode == 0 and len(raw) >= 160:
                samples = array.array("h")
                samples.frombytes(raw[: (len(raw) // 2) * 2])
                chunk_n = max(1, int(round(sr * step_sec)))
                rms_list: list[float] = []
                for idx in range(total_steps):
                    sl = samples[idx * chunk_n : (idx + 1) * chunk_n]
                    if not sl:
                        rms_list.append(0.0)
                    else:
                        rms_list.append(math.sqrt(sum(int(v) * int(v) for v in sl) / len(sl)))
                peak = max(rms_list) or 1.0
                if peak > 30.0:
                    states: list[int] = []
                    for r in rms_list:
                        norm = r / peak
                        if norm < 0.14:
                            states.append(0)
                        elif norm < 0.38:
                            states.append(1)
                        elif norm < 0.68:
                            states.append(2)
                        else:
                            states.append(3)
                    return states
        except Exception as exc:
            logger.debug("PiP audio state analysis fallback: %s", exc)

    # Natural conversational speech cadence fallback
    return [0 if (i % 9 == 0) else (1 + ((i * 5 + 1) % 3)) for i in range(total_steps)]


def render_presenter_pip_badge(
    out_png: str | Path,
    *,
    preset_obj: dict[str, Any],
    speaking_level: int = 2,
    badge_size: int = 220,
    avatar_image_path: str | Path | None = None,
) -> str:
    """Render one transparent RGBA circular/rounded presenter badge frame at speaking_level (0..3)."""
    target = Path(out_png)
    target.parent.mkdir(parents=True, exist_ok=True)
    lvl = max(0, min(3, int(speaking_level)))
    sz = max(120, (int(badge_size) // 2) * 2)
    h_total = int(sz * 1.14)
    h_total = (h_total // 2) * 2

    img = Image.new("RGBA", (sz, h_total), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")

    accent = tuple(int(c) for c in preset_obj.get("accent_rgb", [227, 77, 28]))
    bg_rgb = tuple(int(c) for c in preset_obj.get("bg_rgb", [25, 30, 38]))
    is_rounded = preset_obj.get("shape") == "rounded"

    cx = sz // 2
    cy = sz // 2
    core_r = int(sz * 0.37)

    # 1. Audio-reactive concentric outer speaking rings
    ring_specs = [
        [],
        [(6, 75, 2)],
        [(6, 130, 3), (13, 60, 2)],
        [(5, 195, 4), (12, 105, 3), (19, 46, 2)],
    ][lvl]
    for offset, alpha, rw in ring_specs:
        rr = core_r + offset
        box = [cx - rr, cy - rr, cx + rr, cy + rr]
        if is_rounded:
            draw.rounded_rectangle(box, radius=int(rr * 0.36), outline=(*accent, alpha), width=rw)
        else:
            draw.ellipse(box, outline=(*accent, alpha), width=rw)

    # 2. Medallion base surface
    core_box = [cx - core_r, cy - core_r, cx + core_r, cy + core_r]
    if is_rounded:
        draw.rounded_rectangle(core_box, radius=int(core_r * 0.34), fill=(*bg_rgb, 246))
    else:
        draw.ellipse(core_box, fill=(*bg_rgb, 246))

    # 3. Stylized presenter portrait (or circularly masked custom image if supplied)
    drew_custom = False
    if avatar_image_path and Path(avatar_image_path).is_file():
        try:
            custom_im = Image.open(avatar_image_path).convert("RGBA")
            diam = core_r * 2 - 8
            custom_im = custom_im.resize((diam, diam), Image.Resampling.LANCZOS)
            mask = Image.new("L", (diam, diam), 0)
            mdraw = ImageDraw.Draw(mask)
            if is_rounded:
                mdraw.rounded_rectangle([0, 0, diam, diam], radius=int(diam * 0.17), fill=255)
            else:
                mdraw.ellipse([0, 0, diam, diam], fill=255)
            img.paste(custom_im, (cx - diam // 2, cy - diam // 2), mask)
            drew_custom = True
        except Exception:
            drew_custom = False

    if not drew_custom:
        # Clean editorial broadcast presenter illustration with lip-sync mouth opening
        is_female = preset_obj.get("gender") == "female"
        skin = (244, 224, 206, 255)
        hair = (28, 31, 38, 255)
        suit = (46, 54, 68, 255)

        # Shoulders / suit jacket + accent lapel
        sh_w = int(core_r * 0.64)
        sh_top = cy + int(core_r * 0.22)
        draw.pieslice(
            [cx - sh_w, sh_top - int(core_r * 0.1), cx + sh_w, cy + core_r - 3],
            start=185,
            end=355,
            fill=suit,
        )
        draw.polygon(
            [(cx - int(core_r * 0.14), sh_top + 4), (cx + int(core_r * 0.14), sh_top + 4), (cx, cy + int(core_r * 0.68))],
            fill=(*accent, 230),
        )

        # Hair back layer (longer silhouette for female host)
        head_r = int(core_r * 0.34)
        head_cy = cy - int(core_r * 0.14)
        if is_female:
            draw.rounded_rectangle(
                [cx - head_r - 5, head_cy - head_r - 3, cx + head_r + 5, head_cy + int(head_r * 1.35)],
                radius=int(head_r * 0.7),
                fill=hair,
            )

        # Head & hair crown
        draw.ellipse([cx - head_r, head_cy - head_r, cx + head_r, head_cy + head_r], fill=skin)
        draw.pieslice(
            [cx - head_r - 2, head_cy - head_r - 4, cx + head_r + 2, head_cy + int(head_r * 0.55)],
            start=190,
            end=350,
            fill=hair,
        )

        # Eyes
        eye_dx = int(head_r * 0.34)
        eye_y = head_cy - int(head_r * 0.05)
        er = max(2, int(head_r * 0.09))
        draw.ellipse([cx - eye_dx - er, eye_y - er, cx - eye_dx + er, eye_y + er], fill=(32, 36, 44, 255))
        draw.ellipse([cx + eye_dx - er, eye_y - er, cx + eye_dx + er, eye_y + er], fill=(32, 36, 44, 255))

        # Audio-reactive speaking mouth
        mouth_y = head_cy + int(head_r * 0.42)
        mouth_w = max(4, int(head_r * 0.28))
        if lvl == 0:
            draw.line([(cx - mouth_w, mouth_y), (cx + mouth_w, mouth_y)], fill=(176, 82, 72, 255), width=2)
        else:
            mh = max(2, int(head_r * (0.09 + 0.08 * lvl)))
            draw.rounded_rectangle(
                [cx - mouth_w, mouth_y - mh, cx + mouth_w, mouth_y + mh],
                radius=mh,
                fill=(188, 66, 58, 255),
            )

    # 4. Outer medallion ring border
    border_w = 4 if lvl >= 2 else 3
    border_alpha = 255 if lvl >= 1 else 190
    if is_rounded:
        draw.rounded_rectangle(core_box, radius=int(core_r * 0.34), outline=(*accent, border_alpha), width=border_w)
    else:
        draw.ellipse(core_box, outline=(*accent, border_alpha), width=border_w)

    # 5. Bottom presenter name pill with mini audio equalizer dots
    pill_h = max(22, int(sz * 0.14))
    pill_w = int(sz * 0.84)
    px0 = cx - pill_w // 2
    py0 = cy + core_r - pill_h // 3
    draw.rounded_rectangle(
        [px0, py0, px0 + pill_w, py0 + pill_h],
        radius=pill_h // 2,
        fill=(21, 24, 30, 245),
        outline=(*accent, 220),
        width=2,
    )

    label = str(preset_obj.get("short_name") or "主播")
    if lvl >= 1:
        bars_str = ["", "·", "ılı", "ılıl"][lvl]
        label = f"● {label} {bars_str}".strip()
    font = _load_font(int(pill_h * 0.58))
    tb = draw.textbbox((0, 0), label, font=font)
    tw = tb[2] - tb[0]
    th = tb[3] - tb[1]
    draw.text((cx - tw / 2, py0 + (pill_h - th) / 2 - 2), label, font=font, fill=(248, 246, 242, 255))

    img.save(target, format="PNG")
    return str(target)


def _resolve_overlay_expr(position: str, margin: int = 28, bottom_safe: int = 120) -> tuple[str, str]:
    pos = (position or "bottom_right").strip().lower()
    if pos == "bottom_left":
        return (f"{margin}", f"H-h-{bottom_safe}")
    if pos == "top_right":
        return (f"W-w-{margin}", f"{margin + 16}")
    if pos == "top_left":
        return (f"{margin}", f"{margin + 16}")
    return (f"W-w-{margin}", f"H-h-{bottom_safe}")


def apply_presenter_pip(
    video_path: str | Path,
    audio_path: str | Path | None = None,
    preset: str = "analyst_aze",
    out_path: str | Path | None = None,
    *,
    position: str = "bottom_right",
    scale: float = 0.24,
    provider: str = "auto",
    avatar_image_path: str | Path | None = None,
) -> dict[str, Any]:
    """Overlay a talking-head or zero-config audio-reactive PiP presenter badge onto a video or scene image."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg is required for apply_presenter_pip")

    src_video = Path(video_path)
    if not src_video.is_file():
        raise FileNotFoundError(f"Source video/image not found: {src_video}")

    src_audio = Path(audio_path) if audio_path and Path(audio_path).is_file() else None
    preset_obj = get_avatar_preset(preset)

    RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    dst_mp4 = Path(out_path) if out_path else (RENDERS_DIR / f"{src_video.stem}_pip_{preset_obj['id']}.mp4")
    dst_mp4.parent.mkdir(parents=True, exist_ok=True)

    v_meta = probe_media(src_video)
    a_meta = probe_media(src_audio) if src_audio else {}
    vw = int(v_meta.get("width") or 720)
    vh = int(v_meta.get("height") or 1280)
    is_static_image = src_video.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")

    duration_sec = float(v_meta.get("duration_sec") or 0.0)
    if is_static_image or duration_sec <= 0.1:
        duration_sec = float(a_meta.get("duration_sec") or 3.5)
    elif src_audio and float(a_meta.get("duration_sec") or 0.0) > 0.2:
        duration_sec = max(duration_sec, float(a_meta["duration_sec"]))
    duration_sec = round(max(1.0, duration_sec), 3)

    badge_px = max(130, min(360, int(min(vw, vh) * max(0.15, min(0.42, float(scale))))))
    bottom_safe = int(vh * (0.14 if vw > vh else 0.16))
    margin_px = max(20, int(min(vw, vh) * 0.038))
    ox, oy = _resolve_overlay_expr(position, margin=margin_px, bottom_safe=bottom_safe)

    with tempfile.TemporaryDirectory(prefix="omnimedia_pip_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        ext_clip = tmp_dir / "ext_talking_head.mp4"

        # 1. Try external Digital Human / Lip-Sync provider if configured
        ext_res: dict[str, Any] = {"ok": False, "provider": "pip_compositor"}
        if (src_audio or v_meta.get("has_audio")) and provider != "pip_compositor":
            audio_for_ext = src_audio
            if audio_for_ext is None and v_meta.get("has_audio"):
                extracted_mp3 = tmp_dir / "extracted_vo.mp3"
                subprocess.run(
                    [ffmpeg, "-y", "-i", str(src_video), "-vn", "-c:a", "libmp3lame", str(extracted_mp3)],
                    capture_output=True,
                    timeout=30,
                    check=False,
                )
                if extracted_mp3.is_file():
                    audio_for_ext = extracted_mp3

            if audio_for_ext is not None:
                ext_res = generate_talking_head_clip(
                    audio_path=audio_for_ext,
                    out_path=ext_clip,
                    preset=preset_obj["id"],
                    avatar_image_path=avatar_image_path,
                    provider=provider,
                )

        used_provider = "pip_compositor"
        if ext_res.get("ok") and ext_clip.is_file():
            used_provider = str(ext_res.get("provider") or "external_avatar")
            cmd = [ffmpeg, "-y"]
            if is_static_image:
                cmd.extend(["-loop", "1", "-t", f"{duration_sec:.3f}", "-i", str(src_video)])
            else:
                cmd.extend(["-i", str(src_video)])
            cmd.extend(["-stream_loop", "-1", "-i", str(ext_clip)])
            if src_audio:
                cmd.extend(["-i", str(src_audio)])

            fc = (
                f"[1:v]scale={badge_px}:{badge_px}:force_original_aspect_ratio=increase,"
                f"crop={badge_px}:{badge_px},format=rgba[pip];"
                f"[0:v][pip]overlay={ox}:{oy}:shortest=1,format=yuv420p[vout]"
            )
            cmd.extend(["-filter_complex", fc, "-map", "[vout]"])
            if src_audio:
                cmd.extend(["-map", "2:a:0", "-c:a", "aac", "-b:a", "160k"])
            elif v_meta.get("has_audio"):
                cmd.extend(["-map", "0:a:0", "-c:a", "aac", "-b:a", "160k"])
            else:
                cmd.extend(["-map", "1:a?", "-c:a", "aac", "-b:a", "160k"])
            cmd.extend(
                [
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "22",
                    "-pix_fmt",
                    "yuv420p",
                    "-t",
                    f"{duration_sec:.3f}",
                    "-movflags",
                    "+faststart",
                    str(dst_mp4),
                ]
            )
            r_ext = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
            if r_ext.returncode != 0 or not dst_mp4.is_file():
                used_provider = "pip_compositor"

        # 2. Zero-config offline audio-reactive PiP badge compositor
        if used_provider == "pip_compositor":
            state_pngs: dict[int, Path] = {}
            for lvl in range(4):
                sp = tmp_dir / f"pip_state_{lvl}.png"
                render_presenter_pip_badge(
                    sp,
                    preset_obj=preset_obj,
                    speaking_level=lvl,
                    badge_size=badge_px,
                    avatar_image_path=avatar_image_path,
                )
                state_pngs[lvl] = sp

            step_sec = 0.125
            audio_probe_target = src_audio if src_audio else (src_video if v_meta.get("has_audio") else None)
            states = _extract_audio_reactivity_states(audio_probe_target, duration_sec=duration_sec, step_sec=step_sec)

            # Collapse consecutive identical states to keep concat script super compact
            runs: list[tuple[int, float]] = []
            for st in states:
                if runs and runs[-1][0] == st:
                    runs[-1] = (st, round(runs[-1][1] + step_sec, 4))
                else:
                    runs.append((st, step_sec))

            concat_txt = tmp_dir / "pip_concat.txt"
            c_lines: list[str] = []
            for st, dur in runs:
                p_esc = str(state_pngs[st].resolve()).replace("'", "'\\''")
                c_lines.append(f"file '{p_esc}'")
                c_lines.append(f"duration {dur:.4f}")
            last_esc = str(state_pngs[runs[-1][0]].resolve()).replace("'", "'\\''")
            c_lines.append(f"file '{last_esc}'")
            concat_txt.write_text("\n".join(c_lines) + "\n", encoding="utf-8")

            cmd = [ffmpeg, "-y"]
            if is_static_image:
                cmd.extend(["-loop", "1", "-t", f"{duration_sec:.3f}", "-i", str(src_video)])
            else:
                cmd.extend(["-i", str(src_video)])
            cmd.extend(["-f", "concat", "-safe", "0", "-i", str(concat_txt)])
            if src_audio:
                cmd.extend(["-i", str(src_audio)])

            fc = (
                f"[1:v]fps=20,format=rgba[pip];"
                f"[0:v][pip]overlay={ox}:{oy}:shortest=1,format=yuv420p[vout]"
            )
            cmd.extend(["-filter_complex", fc, "-map", "[vout]"])
            if src_audio:
                cmd.extend(["-map", "2:a:0", "-c:a", "aac", "-b:a", "160k", "-ar", "44100"])
            elif v_meta.get("has_audio"):
                cmd.extend(["-map", "0:a:0", "-c:a", "aac", "-b:a", "160k", "-ar", "44100"])

            cmd.extend(
                [
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "22",
                    "-pix_fmt",
                    "yuv420p",
                    "-t",
                    f"{duration_sec:.3f}",
                    "-movflags",
                    "+faststart",
                    str(dst_mp4),
                ]
            )
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
            if res.returncode != 0 or not dst_mp4.is_file():
                raise RuntimeError(f"PiP composition failed: {res.stderr[-300:]}")

    final_probe = probe_media(dst_mp4)
    return {
        "ok": True,
        "preset": preset_obj["id"],
        "preset_name": preset_obj["name"],
        "provider": used_provider,
        "position": position,
        "badge_size_px": badge_px,
        "output_video_path": str(dst_mp4),
        "video_path": str(dst_mp4),
        "video_url": media_url_for(dst_mp4),
        "duration_sec": float(final_probe.get("duration_sec") or duration_sec),
        "width": int(final_probe.get("width") or vw),
        "height": int(final_probe.get("height") or vh),
        "video_codec": str(final_probe.get("video_codec") or "h264"),
        "audio_codec": str(final_probe.get("audio_codec") or ""),
        "size_bytes": int(final_probe.get("size_bytes") or 0),
    }
