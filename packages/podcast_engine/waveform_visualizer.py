"""Editorial Broadcast Studio dual-host frame renderer (Pillow + CJK fonts) and FFmpeg showwaves H.264/AAC MP4 composer."""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import COVERS_DIR, resolve_cjk_font
from packages.core.media_probe import media_url_for, probe_media
from packages.video_engine.audio_mixer import generate_bgm_wav, mix_voice_bgm_sfx

from .hosts import PODCAST_HOSTS

logger = logging.getLogger(__name__)

STUDIO_PALETTE = {
    "bg_top": (19, 22, 28),
    "bg_bot": (27, 32, 40),
    "card": (35, 40, 51),
    "card_inactive": (28, 32, 41),
    "hairline": (58, 65, 80),
    "ink": (248, 246, 242),
    "muted": (166, 174, 188),
    "aze": (227, 77, 28),       # #E34D1C vermilion broadcast signal
    "zhixia": (29, 133, 89),    # #1D8559 emerald signal
}


def _load_cjk_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        fpath = resolve_cjk_font(prefer_serif=prefer_serif)
        if fpath and Path(fpath).is_file():
            return ImageFont.truetype(fpath, size=max(10, int(size)))
    except Exception:
        pass
    return ImageFont.load_default()


def _measure_text_w(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> float:
    bbox = draw.textbbox((0, 0), text, font=font)
    return float(bbox[2] - bbox[0])


def _wrap_text_px(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.ImageFont,
    max_width: int,
    max_lines: int = 3,
) -> list[str]:
    raw = re.sub(r"\s+", " ", (text or "").strip())
    if not raw:
        return []
    tokens = re.findall(r"[A-Za-z0-9._%+\-]+|\s+|.", raw)
    lines: list[str] = []
    cur = ""
    for tok in tokens:
        if tok.isspace() and not cur:
            continue
        cand = cur + tok
        if _measure_text_w(draw, cand, font) <= max_width or not cur:
            cur = cand
        else:
            lines.append(cur.rstrip())
            if len(lines) >= max_lines:
                break
            cur = tok.lstrip()
    if cur.strip() and len(lines) < max_lines:
        lines.append(cur.strip())

    consumed = sum(len(x) for x in lines)
    if len(lines) == max_lines and consumed < len(raw.replace(" ", "")):
        tail = lines[-1].rstrip("，,。；;、 ")
        while tail and _measure_text_w(draw, tail + "…", font) > max_width:
            tail = tail[:-1]
        lines[-1] = (tail + "…") if tail else "…"
    return lines


def resolve_podcast_dimensions(aspect_ratio: str = "9:16") -> tuple[int, int]:
    ratio = (aspect_ratio or "9:16").strip()
    if ratio == "16:9":
        return (1280, 720)
    if ratio == "3:4":
        return (720, 960)
    return (720, 1280)


def _compute_wave_stage_box(width: int, height: int) -> tuple[int, int, int, int]:
    """Return (x, y, w, h) for the central live audio waveform monitor stage."""
    is_landscape = width > height
    pad_x = int(width * (0.06 if is_landscape else 0.065))
    if is_landscape:
        wx = pad_x
        wy = int(height * 0.56)
        ww = width - 2 * pad_x
        wh = int(height * 0.14)
    else:
        wx = pad_x
        wy = int(height * 0.53)
        ww = width - 2 * pad_x
        wh = int(height * 0.125)
    # Keep even dimensions for FFmpeg overlay friendliness
    ww = (ww // 2) * 2
    wh = max(48, (wh // 2) * 2)
    return wx, wy, ww, wh


def _draw_presenter_avatar_icon(
    draw: ImageDraw.ImageDraw,
    cx: int,
    cy: int,
    radius: int,
    host_id: str,
    accent: tuple[int, int, int],
    is_active: bool,
) -> None:
    """Draw stylized broadcast presenter portrait medallion + active glowing concentric indicator rings."""
    if is_active:
        for ring_step, alpha in ((18, 36), (11, 78), (5, 165)):
            rr = radius + ring_step
            draw.ellipse(
                [cx - rr, cy - rr, cx + rr, cy + rr],
                outline=(*accent, alpha),
                width=3 if ring_step > 6 else 4,
            )

    # Avatar circular base
    fill_bg = (44, 51, 64, 255) if is_active else (34, 39, 49, 255)
    draw.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=fill_bg)

    # Clean geometric broadcast silhouette (head + shoulders) inside medallion
    fg = (*accent, 235) if is_active else (130, 138, 152, 180)
    head_r = int(radius * 0.30)
    head_cy = cy - int(radius * 0.16)
    draw.ellipse([cx - head_r, head_cy - head_r, cx + head_r, head_cy + head_r], fill=fg)

    sh_w = int(radius * 0.56)
    sh_h = int(radius * 0.36)
    sh_top = cy + int(radius * 0.18)
    draw.pieslice(
        [cx - sh_w, sh_top - sh_h // 3, cx + sh_w, sh_top + sh_h * 2],
        start=195,
        end=345,
        fill=fg,
    )

    # Outer crisp border
    border_col = (*accent, 255) if is_active else (74, 82, 98, 220)
    draw.ellipse(
        [cx - radius, cy - radius, cx + radius, cy + radius],
        outline=border_col,
        width=3 if is_active else 2,
    )


def render_podcast_studio_frame(
    out_path: str | Path,
    *,
    episode_title: str,
    active_speaker_id: str,
    subtitle_text: str,
    turn_index: int = 1,
    total_turns: int = 8,
    turn_highlight: str = "",
    waveform_bars: list[float] | None = None,
    width: int = 720,
    height: int = 1280,
) -> str:
    """Render a crisp dual-host broadcast studio PNG frame with active glowing ring, PCM bars, and subtitles."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    is_landscape = width > height
    scale = min(width, height) / 720.0
    pad_x = int(width * (0.06 if is_landscape else 0.065))

    img = Image.new("RGBA", (width, height), (*STUDIO_PALETTE["bg_top"], 255))
    draw = ImageDraw.Draw(img, "RGBA")

    # Subtle vertical studio gradient
    top_c = STUDIO_PALETTE["bg_top"]
    bot_c = STUDIO_PALETTE["bg_bot"]
    for y in range(height):
        p = y / max(1, height - 1)
        col = (
            int(top_c[0] + (bot_c[0] - top_c[0]) * p),
            int(top_c[1] + (bot_c[1] - top_c[1]) * p),
            int(top_c[2] + (bot_c[2] - top_c[2]) * p),
            255,
        )
        draw.line([(0, y), (width, y)], fill=col)

    font_tag = _load_cjk_font(int(17 * scale))
    font_title = _load_cjk_font(int((30 if is_landscape else 33) * scale))
    font_host = _load_cjk_font(int(26 * scale))
    font_role = _load_cjk_font(int(16 * scale))
    font_sub = _load_cjk_font(int((27 if is_landscape else 29) * scale))

    # 1. Top Broadcast Topic Banner
    top_y = int(height * (0.055 if is_landscape else 0.05))
    pill_h = int(32 * scale)
    pill_w = int(268 * scale)
    draw.rounded_rectangle(
        [pad_x, top_y, pad_x + pill_w, top_y + pill_h],
        radius=6,
        fill=(35, 40, 51, 255),
        outline=(*STUDIO_PALETTE["hairline"], 255),
        width=1,
    )
    # Live vermilion ON AIR dot
    dot_r = max(4, int(5 * scale))
    dot_cx = pad_x + int(16 * scale)
    dot_cy = top_y + pill_h // 2
    draw.ellipse([dot_cx - dot_r, dot_cy - dot_r, dot_cx + dot_r, dot_cy + dot_r], fill=(*STUDIO_PALETTE["aze"], 255))
    draw.text(
        (dot_cx + int(12 * scale), top_y + int(5 * scale)),
        "ON AIR · 声浪双人深潜播客",
        font=font_tag,
        fill=(*STUDIO_PALETTE["ink"], 255),
    )

    turn_label = f"ROUND {int(turn_index):02d} / {max(int(turn_index), int(total_turns)):02d}"
    tw = _measure_text_w(draw, turn_label, font_tag)
    draw.text(
        (width - pad_x - tw, top_y + int(6 * scale)),
        turn_label,
        font=font_tag,
        fill=(*STUDIO_PALETTE["muted"], 255),
    )

    title_y = top_y + pill_h + int(14 * scale)
    title_lines = _wrap_text_px(draw, episode_title, font_title, width - 2 * pad_x, max_lines=1 if is_landscape else 2)
    for ln in title_lines:
        draw.text((pad_x, title_y), ln, font=font_title, fill=(*STUDIO_PALETTE["ink"], 255))
        title_y += int(40 * scale)

    draw.line(
        [(pad_x, title_y + int(6 * scale)), (width - pad_x, title_y + int(6 * scale))],
        fill=(*STUDIO_PALETTE["hairline"], 255),
        width=1,
    )

    # 2. Dual Host Avatar Cards (Left: 阿泽, Right: 知夏)
    cards_top = int(height * (0.21 if is_landscape else 0.195))
    cards_bot = int(height * (0.525 if is_landscape else 0.495))
    gap = int(width * 0.032)
    card_w = (width - 2 * pad_x - gap) // 2

    for idx, host_key in enumerate(("aze", "zhixia")):
        host = PODCAST_HOSTS[host_key]
        is_active = active_speaker_id == host_key
        accent = STUDIO_PALETTE[host_key]
        x0 = pad_x + idx * (card_w + gap)
        x1 = x0 + card_w

        card_bg = (*STUDIO_PALETTE["card"], 255) if is_active else (*STUDIO_PALETTE["card_inactive"], 235)
        border_col = (*accent, 255) if is_active else (*STUDIO_PALETTE["hairline"], 200)
        draw.rounded_rectangle(
            [x0, cards_top, x1, cards_bot],
            radius=14,
            fill=card_bg,
            outline=border_col,
            width=3 if is_active else 1,
        )

        if is_landscape:
            av_r = int(38 * scale)
            av_cx = x0 + int(68 * scale)
            av_cy = (cards_top + cards_bot) // 2
            _draw_presenter_avatar_icon(draw, av_cx, av_cy, av_r, host_key, accent, is_active)

            tx = av_cx + av_r + int(24 * scale)
            ty = cards_top + int(28 * scale)
            draw.text((tx, ty), host["name"], font=font_host, fill=(*STUDIO_PALETTE["ink"], 255))
            draw.text((tx, ty + int(36 * scale)), host["role"], font=font_role, fill=(*STUDIO_PALETTE["muted"], 255))

            status_txt = "● 正在发言 SPEAKING" if is_active else "○ 倾听中 LISTENING"
            st_bg = (*accent, 42) if is_active else (45, 51, 64, 180)
            st_fg = (*accent, 255) if is_active else (*STUDIO_PALETTE["muted"], 210)
            st_w = int(_measure_text_w(draw, status_txt, font_role) + 22 * scale)
            st_y = ty + int(68 * scale)
            draw.rounded_rectangle([tx, st_y, tx + st_w, st_y + int(28 * scale)], radius=6, fill=st_bg)
            draw.text((tx + int(11 * scale), st_y + int(4 * scale)), status_txt, font=font_role, fill=st_fg)
        else:
            av_r = int(46 * scale)
            av_cx = (x0 + x1) // 2
            av_cy = cards_top + int(86 * scale)
            _draw_presenter_avatar_icon(draw, av_cx, av_cy, av_r, host_key, accent, is_active)

            nw = _measure_text_w(draw, host["name"], font_host)
            ny = av_cy + av_r + int(24 * scale)
            draw.text((av_cx - nw / 2, ny), host["name"], font=font_host, fill=(*STUDIO_PALETTE["ink"], 255))

            rw = _measure_text_w(draw, host["role"], font_role)
            ry = ny + int(36 * scale)
            draw.text((av_cx - rw / 2, ry), host["role"], font=font_role, fill=(*STUDIO_PALETTE["muted"], 255))

            status_txt = "● 正在发言" if is_active else "○ 倾听中"
            st_w = int(_measure_text_w(draw, status_txt, font_role) + 26 * scale)
            st_y = cards_bot - int(46 * scale)
            st_bg = (*accent, 46) if is_active else (45, 51, 64, 180)
            st_fg = (*accent, 255) if is_active else (*STUDIO_PALETTE["muted"], 210)
            draw.rounded_rectangle(
                [av_cx - st_w // 2, st_y, av_cx + st_w // 2, st_y + int(28 * scale)],
                radius=6,
                fill=st_bg,
            )
            stw_txt = _measure_text_w(draw, status_txt, font_role)
            draw.text((av_cx - stw_txt / 2, st_y + int(4 * scale)), status_txt, font=font_role, fill=st_fg)

    # 3. Central PCM-Derived Audio Waveform Monitor Stage
    wx, wy, ww, wh = _compute_wave_stage_box(width, height)
    active_accent = STUDIO_PALETTE["zhixia"] if active_speaker_id == "zhixia" else STUDIO_PALETTE["aze"]
    draw.rounded_rectangle(
        [wx, wy, wx + ww, wy + wh],
        radius=12,
        fill=(24, 28, 36, 255),
        outline=(*STUDIO_PALETTE["hairline"], 220),
        width=1,
    )

    bars = list(waveform_bars or [0.35, 0.62, 0.85, 0.48, 0.92, 0.74, 0.55, 0.80] * 4)
    n_bars = len(bars)
    inner_pad = int(22 * scale)
    avail_w = max(40, ww - 2 * inner_pad)
    slot_w = avail_w / max(1, n_bars)
    bar_w = max(3, int(slot_w * 0.56))
    mid_y = wy + wh // 2
    max_half_h = int(wh * 0.38)

    for b_idx, amp in enumerate(bars):
        bx = int(wx + inner_pad + b_idx * slot_w + (slot_w - bar_w) * 0.5)
        half_h = max(3, int(max_half_h * max(0.14, min(1.0, float(amp)))))
        alpha = 185 if b_idx % 2 == 0 else 135
        draw.rounded_rectangle(
            [bx, mid_y - half_h, bx + bar_w, mid_y + half_h],
            radius=max(1, bar_w // 2),
            fill=(*active_accent, alpha),
        )

    # 4. Bottom Conversational Subtitle Box
    sub_top = wy + wh + int(height * (0.032 if is_landscape else 0.035))
    sub_bot = height - int(height * (0.05 if is_landscape else 0.055))
    draw.rounded_rectangle(
        [pad_x, sub_top, width - pad_x, sub_bot],
        radius=14,
        fill=(32, 37, 48, 250),
        outline=(*active_accent, 190),
        width=2,
    )

    active_host = PODCAST_HOSTS["zhixia"] if active_speaker_id == "zhixia" else PODCAST_HOSTS["aze"]
    spk_badge = f"{active_host['name']} · {active_host['role']}"
    sb_x = pad_x + int(22 * scale)
    sb_y = sub_top + int(16 * scale)
    sb_w = int(_measure_text_w(draw, spk_badge, font_role) + 24 * scale)
    sb_h = int(28 * scale)
    draw.rounded_rectangle([sb_x, sb_y, sb_x + sb_w, sb_y + sb_h], radius=6, fill=(*active_accent, 235))
    draw.text((sb_x + int(12 * scale), sb_y + int(4 * scale)), spk_badge, font=font_role, fill=(255, 255, 255, 255))

    if turn_highlight:
        hl_txt = f"要点：{turn_highlight}"
        hl_w = _measure_text_w(draw, hl_txt, font_role)
        if sb_x + sb_w + int(20 * scale) + hl_w < width - pad_x - int(16 * scale):
            draw.text(
                (width - pad_x - int(22 * scale) - hl_w, sb_y + int(4 * scale)),
                hl_txt,
                font=font_role,
                fill=(*STUDIO_PALETTE["muted"], 240),
            )

    clean_sub = re.sub(r"^\[(?:阿泽|知夏)\]\s*", "", (subtitle_text or "").strip())
    max_sub_lines = 2 if is_landscape else 4
    sub_lines = _wrap_text_px(
        draw,
        clean_sub,
        font_sub,
        max_width=width - 2 * pad_x - int(44 * scale),
        max_lines=max_sub_lines,
    )
    text_y = sb_y + sb_h + int(16 * scale)
    line_step = int((38 if is_landscape else 42) * scale)
    for ln in sub_lines:
        draw.text((sb_x, text_y), ln, font=font_sub, fill=(*STUDIO_PALETTE["ink"], 255))
        text_y += line_step

    img.convert("RGB").save(target, format="PNG", optimize=True)
    return str(target)


def compose_podcast_video(
    *,
    episode_id: str | int,
    episode_title: str,
    timed_turns: list[dict[str, Any]],
    cues: list[dict[str, Any]],
    dialogue_audio_path: str | Path,
    out_mp4_path: str | Path,
    aspect_ratio: str = "9:16",
    include_bgm: bool = True,
    bgm_style: str = "deep_narrative",
    work_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Compose complete H.264 + AAC MP4 dual-host video podcast with dynamic FFmpeg showwaves & ambient BGM."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg binary is required to compose podcast video")

    out_mp4 = Path(out_mp4_path)
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    wdir = Path(work_dir) if work_dir else (out_mp4.parent / f"_vidwork_{episode_id}")
    frames_dir = wdir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    width, height = resolve_podcast_dimensions(aspect_ratio)
    turn_by_idx = {int(t["turn_index"]): t for t in timed_turns}
    total_turns = max(1, len(timed_turns))

    audio_probe = probe_media(dialogue_audio_path)
    total_dur = max(
        1.0,
        float(audio_probe.get("duration_sec") or 0.0),
        max((float(t.get("slot_end_sec") or t.get("end_sec") or 0.0) for t in timed_turns), default=1.0),
    )

    # Build contiguous frame timeline aligned to subtitle cues (or turns if cues empty)
    timeline_entries: list[tuple[Path, float]] = []
    source_slices = cues if cues else [
        {
            "turn_index": int(t["turn_index"]),
            "speaker_id": t["speaker_id"],
            "start_sec": float(t["start_sec"]),
            "end_sec": float(t.get("slot_end_sec") or t["end_sec"]),
            "raw_text": t["text"],
        }
        for t in timed_turns
    ]

    for idx, sl in enumerate(source_slices):
        t_idx = int(sl.get("turn_index") or 1)
        turn_obj = turn_by_idx.get(t_idx, timed_turns[min(len(timed_turns) - 1, max(0, t_idx - 1))])
        spk_id = str(sl.get("speaker_id") or turn_obj.get("speaker_id") or "aze")
        sub_txt = str(sl.get("raw_text") or sl.get("text") or turn_obj.get("text") or "")

        # Compute exact slice duration reaching seamlessly to the next slice's start_sec (covering 0.28s breath pauses)
        cur_start = 0.0 if idx == 0 else float(sl.get("start_sec") or 0.0)
        if idx + 1 < len(source_slices):
            next_start = float(source_slices[idx + 1].get("start_sec") or cur_start)
            dur = max(0.12, next_start - cur_start)
        else:
            dur = max(0.20, total_dur - cur_start)

        bars = list(turn_obj.get("waveform_bars") or [])
        if bars and len(source_slices) > len(timed_turns):
            # Phase-shift bars slightly per cue within the turn for subtle bar progression
            shift = (idx * 3) % len(bars)
            bars = bars[shift:] + bars[:shift]

        frame_png = frames_dir / f"frame_{idx:03d}.png"
        render_podcast_studio_frame(
            frame_png,
            episode_title=episode_title,
            active_speaker_id=spk_id,
            subtitle_text=sub_txt,
            turn_index=t_idx,
            total_turns=total_turns,
            turn_highlight=str(turn_obj.get("highlight") or ""),
            waveform_bars=bars,
            width=width,
            height=height,
        )
        timeline_entries.append((frame_png, round(dur, 3)))

    # Save first frame as episode cover PNG
    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    cover_png = out_mp4.parent / f"podcast_episode_{episode_id}_cover.png"
    if timeline_entries:
        shutil.copy2(timeline_entries[0][0], cover_png)

    # Optional ambient intro/outro + ducked background music mix
    final_audio = Path(dialogue_audio_path)
    if include_bgm:
        bgm_wav = wdir / "podcast_bgm.wav"
        mixed_m4a = wdir / "podcast_mixed.m4a"
        generate_bgm_wav(bgm_wav, duration_sec=total_dur + 1.2, style=bgm_style)
        turn_boundaries = [float(t["start_sec"]) for t in timed_turns[1:] if float(t.get("start_sec") or 0) > 0.3]
        mix_voice_bgm_sfx(
            voice_path=dialogue_audio_path,
            bgm_path=bgm_wav,
            out_audio_path=mixed_m4a,
            duration_sec=total_dur,
            transition_times=turn_boundaries[:8],
            sfx_path=None,
            bgm_volume=0.16,
            ducking=True,
        )
        if mixed_m4a.is_file() and mixed_m4a.stat().st_size > 512:
            final_audio = mixed_m4a

    # Write FFmpeg concat demuxer script for timed studio PNG frames
    concat_file = wdir / "frames_concat.txt"
    concat_lines: list[str] = []
    for fpath, dur in timeline_entries:
        escaped = str(fpath.resolve()).replace("'", "'\\''")
        concat_lines.append(f"file '{escaped}'")
        concat_lines.append(f"duration {dur:.3f}")
    if timeline_entries:
        last_escaped = str(timeline_entries[-1][0].resolve()).replace("'", "'\\''")
        concat_lines.append(f"file '{last_escaped}'")
    concat_file.write_text("\n".join(concat_lines) + "\n", encoding="utf-8")

    wx, wy, ww, wh = _compute_wave_stage_box(width, height)
    fps = 20

    # Primary encode: layer real-time FFmpeg showwaves oscilloscope over the studio waveform stage
    filter_complex = (
        f"[0:v]fps={fps},format=yuv420p[base];"
        f"[2:a]showwaves=s={ww}x{wh}:mode=cline:rate={fps}:colors=0xF8F6F2|0xE34D1C:scale=sqrt,"
        f"format=rgba,colorkey=0x000000:0.08:0.12[sw];"
        f"[base][sw]overlay={wx}:{wy}:shortest=1,format=yuv420p[vout]"
    )
    cmd_showwaves = [
        ffmpeg,
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(concat_file),
        "-i",
        str(final_audio),
        "-i",
        str(dialogue_audio_path),
        "-filter_complex",
        filter_complex,
        "-map",
        "[vout]",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-ar",
        "44100",
        "-t",
        f"{total_dur:.3f}",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]
    res = subprocess.run(cmd_showwaves, capture_output=True, text=True, timeout=180, check=False)

    if res.returncode != 0 or not out_mp4.is_file() or out_mp4.stat().st_size < 1024:
        logger.warning("showwaves encode fallback to clean studio frames: %s", res.stderr[-300:])
        cmd_plain = [
            ffmpeg,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_file),
            "-i",
            str(final_audio),
            "-vf",
            f"fps={fps},format=yuv420p",
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-ar",
            "44100",
            "-t",
            f"{total_dur:.3f}",
            "-movflags",
            "+faststart",
            str(out_mp4),
        ]
        res2 = subprocess.run(cmd_plain, capture_output=True, text=True, timeout=180, check=False)
        if res2.returncode != 0 or not out_mp4.is_file():
            raise RuntimeError(f"Podcast MP4 composition failed: {res2.stderr[-300:]}")

    mp4_probe = probe_media(out_mp4)
    return {
        "video_path": str(out_mp4),
        "video_url": media_url_for(out_mp4),
        "cover_path": str(cover_png) if cover_png.is_file() else "",
        "cover_url": media_url_for(cover_png) if cover_png.is_file() else "",
        "width": int(mp4_probe.get("width") or width),
        "height": int(mp4_probe.get("height") or height),
        "duration_sec": round(float(mp4_probe.get("duration_sec") or total_dur), 3),
        "video_codec": str(mp4_probe.get("video_codec") or "h264"),
        "audio_codec": str(mp4_probe.get("audio_codec") or "aac"),
        "size_bytes": int(mp4_probe.get("size_bytes") or 0),
        "frame_count": len(timeline_entries),
    }
