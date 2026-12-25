"""Flagship Bilibili 16:9 Multi-Chapter Long-Form Video Engine (1280x720):
- Persistent Top Segmented Chapter Navigation Bar across EVERY frame
- Chapter Bumper Transition Frames + transition whoosh SFX
- 4 Rotating Widescreen Visual Layouts (A: Motion B-Roll + Lower-Third; B: Left-58% Data Chart + Right-42% Takeaways & UP主 PiP; C: Golden Thesis Spotlight + B站弹幕互动角标; D: B站专属『点赞·投币·收藏 一键三连』片尾卡)
- Dual-voice UP主 narration (阿泽 zh-CN-YunxiNeural + 知夏 zh-CN-XiaoxiaoNeural)
- Exact `00:00` B站播放器自动分段章节时间轴简介 + native `.bcc` JSON + `.srt` + `1146x717` & `1280x720` covers + `16:9` JianYing multi-track `.zip`!
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import json
import logging
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import COVERS_DIR, resolve_cjk_font
from packages.core.database import utc_now
from packages.core.media_probe import probe_media
from packages.jianying_exporter.facade import export_jianying_draft
from packages.video_engine.facade import (
    generate_bgm_wav,
    generate_whoosh_sfx,
    mix_voice_bgm_sfx,
    split_chinese_clause,
    synthesize_text_to_audio,
)
from packages.visual_charts.facade import (
    generate_comparison_chart,
    generate_radar_chart,
    generate_sop_flowchart,
)

from .douyin_masterpiece import _concat_files, _discover_local_broll_videos, _write_srt
from .storage import (
    TRINITY_RENDERS_DIR,
    build_asset_urls,
    db_cursor,
    get_trinity_campaign,
    to_json_text,
    update_trinity_campaign,
)
from .wechat_masterpiece import sanitize_anti_cliche

logger = logging.getLogger(__name__)

BILI_W = 1280
BILI_H = 720
NAV_BAR_H = 54
LEAD_VOICE = "zh-CN-YunxiNeural"     # 阿泽 · 主讲UP主
COHOST_VOICE = "zh-CN-XiaoxiaoNeural"  # 知夏 · 观众嘴替犀利追问


def _load_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        fp = resolve_cjk_font(prefer_serif=prefer_serif)
        if fp and Path(fp).is_file():
            return ImageFont.truetype(fp, size=size)
    except Exception:
        pass
    return ImageFont.load_default()


def _tw(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> float:
    bbox = draw.textbbox((0, 0), text, font=font)
    return float(bbox[2] - bbox[0])


def _wrap_widescreen(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.ImageFont,
    max_width: int,
    max_lines: int = 3,
) -> list[str]:
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean:
        return []
    tokens = re.findall(r"[A-Za-z0-9._%+\-]+|\s+|.", clean)
    lines: list[str] = []
    cur = ""
    overflow = False
    for tok in tokens:
        if not cur and tok.isspace():
            continue
        cand = cur + tok
        if _tw(draw, cand, font) <= max_width or not cur:
            cur = cand
        else:
            lines.append(cur.rstrip())
            if len(lines) >= max_lines:
                overflow = True
                cur = ""
                break
            cur = tok.lstrip()
    if cur.strip() and len(lines) < max_lines:
        lines.append(cur.strip())
    elif cur.strip():
        overflow = True
    if overflow and lines:
        last = lines[-1].rstrip("，。；、：,. ")
        while last and _tw(draw, last + "…", font) > max_width:
            last = last[:-1]
        lines[-1] = (last + "…") if last else "…"
    return lines


def _format_mmss(sec: float) -> str:
    total = max(0, int(round(float(sec))))
    m, s = divmod(total, 60)
    return f"{m:02d}:{s:02d}"


def _ensure_widescreen_procedural_broll(out_path: Path, duration_sec: float = 8.0) -> Path:
    if out_path.is_file() and out_path.stat().st_size > 10_000:
        return out_path
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            ffmpeg, "-y", "-f", "lavfi",
            "-i", f"color=c=#111724:s=1280x720:r=25:d={duration_sec:.2f}",
            "-vf", (
                "drawgrid=w=80:h=80:t=1:c=#1E293B@0.75,"
                "drawbox=x='mod(t*140,1280)-180':y=210:w=240:h=5:color=#E34D1C@0.75:t=fill,"
                "drawbox=x='1280-mod(t*120,1280)':y=440:w=260:h=5:color=#00AEEC@0.65:t=fill,"
                "format=yuv420p"
            ),
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-an", str(out_path),
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    return out_path


def _draw_persistent_top_chapter_nav(
    img: Image.Image,
    chapter_nav_items: list[dict[str, str]],
    active_chapter_idx: int,
    intra_chapter_progress: float = 0.65,
) -> None:
    """Draw Bilibili Persistent Top Segmented Chapter Navigation Bar (`y = 0..54px`) across EVERY frame."""
    draw = ImageDraw.Draw(img, "RGBA")
    draw.rectangle([(0, 0), (BILI_W, NAV_BAR_H)], fill=(13, 16, 22, 238))
    draw.line([(0, NAV_BAR_H), (BILI_W, NAV_BAR_H)], fill=(58, 68, 86, 255), width=1)

    n = max(1, len(chapter_nav_items))
    pad_outer = 16
    gap = 8
    avail_w = BILI_W - pad_outer * 2 - gap * (n - 1)
    seg_w = avail_w // n

    font_size = 18 if n <= 5 else (16 if n == 6 else 14)
    font = _load_font(font_size)

    for idx, ch_item in enumerate(chapter_nav_items):
        x0 = pad_outer + idx * (seg_w + gap)
        x1 = x0 + seg_w if idx < n - 1 else (BILI_W - pad_outer)
        y0, y1 = 8, NAV_BAR_H - 8
        label = ch_item["nav_label"]

        if idx < active_chapter_idx:
            # Completed chapter segment
            draw.rounded_rectangle([(x0, y0), (x1, y1)], radius=7, fill=(32, 41, 56, 235), outline=(66, 82, 108, 220), width=1)
            txt_color = (188, 202, 222, 255)
        elif idx == active_chapter_idx:
            # Active chapter: base dark vermilion + intra-chapter progress fill in #E34D1C + glowing bottom accent
            draw.rounded_rectangle([(x0, y0), (x1, y1)], radius=7, fill=(92, 32, 22, 245), outline=(255, 132, 92, 255), width=2)
            fill_ratio = max(0.28, min(1.0, float(intra_chapter_progress)))
            fill_x1 = int(round(x0 + (x1 - x0) * fill_ratio))
            draw.rounded_rectangle([(x0, y0), (max(x0 + 14, fill_x1), y1)], radius=7, fill=(227, 77, 28, 245))
            draw.rectangle([(x0 + 6, y1 - 3), (x1 - 6, y1)], fill=(255, 184, 0, 255))
            txt_color = (255, 255, 255, 255)
        else:
            # Upcoming chapter segment
            draw.rounded_rectangle([(x0, y0), (x1, y1)], radius=7, fill=(23, 28, 38, 220), outline=(45, 53, 68, 200), width=1)
            txt_color = (138, 149, 168, 255)

        tw = _tw(draw, label, font)
        while tw > (x1 - x0 - 14) and len(label) > 4:
            label = label[:-1]
            tw = _tw(draw, label, font)
        tx = int(round(x0 + ((x1 - x0) - tw) / 2))
        ty = y0 + max(4, ((y1 - y0) - font_size) // 2 - 2)
        draw.text((tx, ty), label, fill=txt_color, font=font)


def _render_chapter_bumper_png(
    *,
    chapter_idx: int,
    total_chapters: int,
    chapter_title: str,
    chapter_question: str,
    chapter_nav_items: list[dict[str, str]],
    out_path: Path,
) -> Path:
    """Render sleek 1280x720 Chapter Bumper Transition Frame (`CHAPTER 01..05`)."""
    img = Image.new("RGBA", (BILI_W, BILI_H), (14, 17, 24, 255))
    draw = ImageDraw.Draw(img, "RGBA")

    for y in range(NAV_BAR_H, BILI_H):
        t = (y - NAV_BAR_H) / max(1, BILI_H - NAV_BAR_H)
        draw.line([(0, y), (BILI_W, y)], fill=(int(18 + 16 * t), int(20 + 10 * t), int(30 + 16 * t), 255))

    for gx in range(0, BILI_W, 80):
        draw.line([(gx, NAV_BAR_H), (gx, BILI_H)], fill=(30, 38, 52, 255), width=1)

    _draw_persistent_top_chapter_nav(img, chapter_nav_items, active_chapter_idx=chapter_idx, intra_chapter_progress=0.25)

    draw.rounded_rectangle([(96, 146), (BILI_W - 96, 584)], radius=24, fill=(22, 27, 38, 248), outline=(227, 77, 28, 255), width=3)
    draw.rectangle([(96, 146), (114, 584)], fill=(227, 77, 28, 255))

    f_code = _load_font(28)
    code_txt = f"CHAPTER {chapter_idx + 1:02d} / {total_chapters:02d}"
    cw = int(_tw(draw, code_txt, f_code)) + 40
    draw.rounded_rectangle([(148, 192), (148 + cw, 244)], radius=10, fill=(227, 77, 28, 255))
    draw.text((168, 199), code_txt, fill=(255, 255, 255, 255), font=f_code)

    f_title = _load_font(54)
    t_lines = _wrap_widescreen(draw, chapter_title, f_title, BILI_W - 310, max_lines=2)
    ty = 278
    for ln in t_lines:
        draw.text((148, ty), ln, fill=(252, 250, 246, 255), font=f_title)
        ty += 72

    draw.line([(148, 444), (BILI_W - 148, 444)], fill=(64, 76, 98, 255), width=2)
    f_q = _load_font(26)
    q_lines = _wrap_widescreen(draw, f"本章核心看点：{chapter_question}", f_q, BILI_W - 310, max_lines=2)
    qy = 468
    for qln in q_lines:
        draw.text((148, qy), qln, fill=(255, 184, 0, 255), font=f_q)
        qy += 38

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_layout_a_overlay_png(
    *,
    chapter_nav_items: list[dict[str, str]],
    active_chapter_idx: int,
    intra_progress: float,
    speaker: str,
    speaker_role: str,
    headline: str,
    sub_note: str,
    out_path: Path,
) -> Path:
    """Layout A Overlay: Persistent Top Chapter Nav Bar + Cinema Broadcast Lower-Third Strap over Motion B-Roll."""
    img = Image.new("RGBA", (BILI_W, BILI_H), (0, 0, 0, 0))
    _draw_persistent_top_chapter_nav(img, chapter_nav_items, active_chapter_idx, intra_progress)
    draw = ImageDraw.Draw(img, "RGBA")

    # Cinema Lower-Third Strap (placed above bottom subtitle band y=624..704)
    lx0, ly0, lx1, ly1 = 44, 488, 920, 598
    draw.rounded_rectangle([(lx0, ly0), (lx1, ly1)], radius=14, fill=(14, 18, 26, 212), outline=(72, 86, 112, 210), width=2)
    accent_c = (0, 174, 236, 255) if speaker == "知夏" else (227, 77, 28, 255)
    draw.rounded_rectangle([(lx0, ly0), (lx0 + 10, ly1)], radius=4, fill=accent_c)

    f_sp = _load_font(20)
    sp_txt = f"🎙️ {speaker} · {speaker_role}"
    sp_w = int(_tw(draw, sp_txt, f_sp)) + 26
    draw.rounded_rectangle([(lx0 + 24, ly0 + 12), (lx0 + 24 + sp_w, ly0 + 42)], radius=7, fill=accent_c)
    draw.text((lx0 + 37, ly0 + 15), sp_txt, fill=(255, 255, 255, 255), font=f_sp)

    f_hl = _load_font(27)
    hl_lines = _wrap_widescreen(draw, headline, f_hl, lx1 - lx0 - 52, max_lines=1)
    if hl_lines:
        draw.text((lx0 + 24, ly0 + 48), hl_lines[0], fill=(255, 255, 255, 255), font=f_hl)

    f_sub = _load_font(18)
    sub_lines = _wrap_widescreen(draw, sub_note, f_sub, lx1 - lx0 - 52, max_lines=1)
    if sub_lines:
        draw.text((lx0 + 24, ly0 + 82), sub_lines[0], fill=(186, 200, 222, 255), font=f_sub)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_layout_b_split_chart_pip_card(
    *,
    chart_path: str | Path,
    chart_badge: str,
    speaker: str,
    speaker_role: str,
    bullets: list[str],
    right_heading: str,
    out_path: Path,
) -> Path:
    """Layout B Base Canvas (1280x720): Left-58% High-DPI Data Chart + Right-42% 3 Key Bullet Cards & UP主 Presenter PiP."""
    img = Image.new("RGB", (BILI_W, BILI_H), (16, 20, 28))
    draw = ImageDraw.Draw(img)

    for y in range(BILI_H):
        t = y / max(1, BILI_H - 1)
        draw.line([(0, y), (BILI_W, y)], fill=(int(15 + 10 * t), int(19 + 11 * t), int(27 + 15 * t)))

    # Left 58% Chart Stage: x in [28, 738], y in [70, 606] (width=710, height=536)
    lx0, ly0, lx1, ly1 = 28, 70, 738, 606
    draw.rounded_rectangle([(lx0, ly0), (lx1, ly1)], radius=16, fill=(24, 30, 42), outline=(68, 82, 106), width=2)

    f_badge = _load_font(19)
    bw = int(_tw(draw, chart_badge, f_badge)) + 28
    draw.rounded_rectangle([(lx0 + 18, ly0 + 14), (lx0 + 18 + bw, ly0 + 44)], radius=7, fill=(227, 77, 28))
    draw.text((lx0 + 32, ly0 + 18), chart_badge, fill=(255, 255, 255), font=f_badge)

    cp = Path(chart_path)
    if cp.is_file():
        with Image.open(cp) as c_img:
            c_rgb = c_img.convert("RGB")
            target_w = lx1 - lx0 - 28
            target_h = ly1 - ly0 - 70
            ratio = min(target_w / max(1, c_rgb.width), target_h / max(1, c_rgb.height))
            nw = max(100, int(c_rgb.width * ratio))
            nh = max(100, int(c_rgb.height * ratio))
            resized = c_rgb.resize((nw, nh), Image.Resampling.LANCZOS)
            px = lx0 + (lx1 - lx0 - nw) // 2
            py = ly0 + 54 + (target_h - nh) // 2
            img.paste(resized, (px, py))

    # Right 42% Stage: x in [756, 1252], y in [70, 606] (width=496)
    rx0, rx1 = 756, 1252

    # Top-Right UP主 Presenter PiP Card (y in [70, 200])
    pip_y0, pip_y1 = 70, 200
    pip_accent = (0, 174, 236) if speaker == "知夏" else (227, 77, 28)
    draw.rounded_rectangle([(rx0, pip_y0), (rx1, pip_y1)], radius=16, fill=(24, 30, 44), outline=pip_accent, width=2)

    # Avatar Emblem inside PiP
    av_cx, av_cy, av_r = rx0 + 60, (pip_y0 + pip_y1) // 2, 38
    draw.ellipse([(av_cx - av_r, av_cy - av_r), (av_cx + av_r, av_cy + av_r)], fill=pip_accent, outline=(255, 255, 255), width=2)
    f_av = _load_font(28)
    av_char = speaker[0] if speaker else "UP"
    draw.text((av_cx - 14, av_cy - 18), av_char, fill=(255, 255, 255), font=f_av)

    f_pip_name = _load_font(23)
    f_pip_role = _load_font(17)
    draw.text((rx0 + 114, pip_y0 + 22), f"UP主 · {speaker}", fill=(255, 255, 255), font=f_pip_name)
    draw.text((rx0 + 114, pip_y0 + 54), speaker_role[:18], fill=(176, 190, 214), font=f_pip_role)

    # Dynamic waveform indicator bars inside PiP
    bar_heights = [12, 24, 18, 30, 15, 26, 20, 28, 14, 22, 16, 25]
    wx = rx0 + 116
    for bh in bar_heights:
        wy0 = pip_y1 - 22 - bh // 2
        wy1 = pip_y1 - 22 + bh // 2
        draw.rounded_rectangle([(wx, wy0), (wx + 6, wy1)], radius=2, fill=(255, 184, 0))
        wx += 13
    draw.text((wx + 10, pip_y1 - 33), "ON AIR · 深度精讲", fill=(255, 184, 0), font=f_pip_role)

    # Right 42% 3 Key Takeaway Bullet Cards (y in [214, 606])
    f_rh = _load_font(22)
    draw.text((rx0 + 4, 214), f"📌 {right_heading[:18]}", fill=(255, 184, 0), font=f_rh)

    cy = 250
    f_bnum = _load_font(20)
    f_btxt = _load_font(19)
    padded_bullets = list(bullets[:3])
    while len(padded_bullets) < 3:
        padded_bullets.append("数据证据前置，拒绝同质化通稿灌水")

    for idx, b_text in enumerate(padded_bullets, start=1):
        draw.rounded_rectangle([(rx0, cy), (rx1, cy + 108)], radius=13, fill=(26, 33, 47), outline=(56, 68, 90), width=1)
        draw.rounded_rectangle([(rx0 + 14, cy + 14), (rx0 + 58, cy + 44)], radius=7, fill=(227, 77, 28))
        draw.text((rx0 + 24, cy + 16), f"0{idx}", fill=(255, 255, 255), font=f_bnum)

        b_lines = _wrap_widescreen(draw, sanitize_anti_cliche(b_text), f_btxt, rx1 - rx0 - 86, max_lines=3)
        by = cy + 14
        for bln in b_lines:
            draw.text((rx0 + 70, by), bln, fill=(236, 242, 250), font=f_btxt)
            by += 28
        cy += 118

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_layout_c_thesis_danmaku_card(
    *,
    thesis_quote: str,
    proof_note: str,
    speaker: str,
    danmaku_prompt: str,
    out_path: Path,
) -> Path:
    """Layout C Base Canvas (1280x720): Golden Thesis Spotlight Card + B站弹幕互动引导角标."""
    img = Image.new("RGB", (BILI_W, BILI_H), (17, 19, 27))
    draw = ImageDraw.Draw(img)

    for y in range(BILI_H):
        t = y / max(1, BILI_H - 1)
        draw.line([(0, y), (BILI_W, y)], fill=(int(20 + 14 * t), int(18 + 10 * t), int(28 + 16 * t)))

    # Subtle ambient Bilibili danmaku whisper background lines in upper sky
    f_dm_bg = _load_font(18)
    ambient_dms = [
        (86, 74, "真实！这笔时间账算得太透了"),
        (540, 82, "先赞后看，养成习惯"),
        (930, 72, "已收藏，今晚照着四步SOP试跑一轮"),
    ]
    for dx, dy, dtxt in ambient_dms:
        draw.text((dx, dy), dtxt, fill=(68, 78, 98), font=f_dm_bg)

    # Prominent Top-Right B站弹幕互动引导角标 (Danmaku Interactive Corner Badge)
    f_dm = _load_font(22)
    dm_txt = f"💬 {danmaku_prompt}"
    dm_w = int(_tw(draw, dm_txt, f_dm)) + 44
    dm_x0 = BILI_W - 64 - dm_w
    draw.rounded_rectangle([(dm_x0, 112), (BILI_W - 64, 164)], radius=26, fill=(0, 174, 236), outline=(255, 255, 255), width=2)
    draw.text((dm_x0 + 22, 123), dm_txt, fill=(255, 255, 255), font=f_dm)

    # Central Golden Thesis Spotlight Card
    cx0, cy0, cx1, cy1 = 76, 184, BILI_W - 76, 592
    draw.rounded_rectangle([(cx0, cy0), (cx1, cy1)], radius=22, fill=(25, 30, 43), outline=(255, 184, 0), width=3)
    draw.rectangle([(cx0, cy0), (cx0 + 14, cy1)], fill=(255, 184, 0))

    f_tag = _load_font(21)
    draw.rounded_rectangle([(cx0 + 38, cy0 + 28), (cx0 + 296, cy0 + 68)], radius=8, fill=(227, 77, 28))
    draw.text((cx0 + 54, cy0 + 34), f"核心高光论点 · {speaker}", fill=(255, 255, 255), font=f_tag)

    f_quote = _load_font(38, prefer_serif=True)
    q_lines = _wrap_widescreen(draw, f"“{sanitize_anti_cliche(thesis_quote)}”", f_quote, cx1 - cx0 - 96, max_lines=3)
    qy = cy0 + 96
    for qln in q_lines:
        draw.text((cx0 + 42, qy), qln, fill=(252, 250, 245), font=f_quote)
        qy += 58

    draw.line([(cx0 + 42, cy1 - 86), (cx1 - 42, cy1 - 86)], fill=(64, 76, 98), width=2)
    f_proof = _load_font(23)
    p_lines = _wrap_widescreen(draw, f"📊 实证支撑：{sanitize_anti_cliche(proof_note)}", f_proof, cx1 - cx0 - 96, max_lines=1)
    if p_lines:
        draw.text((cx0 + 42, cy1 - 58), p_lines[0], fill=(255, 184, 0), font=f_proof)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_layout_d_triple_combo_outro_card(
    *,
    topic: str,
    summary_points: list[str],
    out_path: Path,
) -> Path:
    """Layout D Base Canvas (1280x720): B站专属片尾『点赞 · 投币 · 收藏 一键三连』视觉卡."""
    img = Image.new("RGB", (BILI_W, BILI_H), (16, 19, 28))
    draw = ImageDraw.Draw(img)

    for y in range(BILI_H):
        t = y / max(1, BILI_H - 1)
        draw.line([(0, y), (BILI_W, y)], fill=(int(22 - 6 * t), int(19 + 10 * t), int(30 + 14 * t)))

    draw.rounded_rectangle([(64, 86), (BILI_W - 64, 600)], radius=24, fill=(23, 28, 40), outline=(255, 102, 153), width=3)

    f_head = _load_font(38)
    head_txt = "感谢看到最后！长按点赞 · 一键三连支持硬核实测"
    hw = _tw(draw, head_txt, f_head)
    draw.text((int((BILI_W - hw) / 2), 114), head_txt, fill=(255, 255, 255), font=f_head)

    # 3 Iconic Bilibili Triple-Combo Emblem Cards (点赞 / 投币 / 收藏)
    emblems = [
        ("👍 长按点赞", "让更多实战创作者看到", (255, 102, 153)),
        ("🪙 投币支持", "给一手真账单补充燃料", (0, 174, 236)),
        ("⭐ 收藏防丢", "今晚照着四步SOP落地", (255, 184, 0)),
    ]
    card_w = 320
    gap = 42
    start_x = (BILI_W - (card_w * 3 + gap * 2)) // 2
    f_em = _load_font(30)
    f_esub = _load_font(19)

    for idx, (em_title, em_sub, em_rgb) in enumerate(emblems):
        ex0 = start_x + idx * (card_w + gap)
        ex1 = ex0 + card_w
        ey0, ey1 = 188, 356
        draw.rounded_rectangle([(ex0, ey0), (ex1, ey1)], radius=18, fill=(31, 38, 54), outline=em_rgb, width=3)
        tw1 = _tw(draw, em_title, f_em)
        draw.text((int(ex0 + (card_w - tw1) / 2), ey0 + 40), em_title, fill=em_rgb, font=f_em)
        tw2 = _tw(draw, em_sub, f_esub)
        draw.text((int(ex0 + (card_w - tw2) / 2), ey0 + 104), em_sub, fill=(216, 226, 240), font=f_esub)

    # Bottom 3-Point Takeaways Summary Strip
    draw.rounded_rectangle([(110, 386), (BILI_W - 110, 568)], radius=16, fill=(18, 23, 33), outline=(62, 74, 96), width=1)
    f_sum_h = _load_font(22)
    draw.text((138, 402), f"📋 本期《{topic[:22]}》核心复盘清单：", fill=(255, 184, 0), font=f_sum_h)

    f_sum = _load_font(20)
    sy = 444
    for idx, pt in enumerate(summary_points[:3], start=1):
        clean_pt = sanitize_anti_cliche(pt)
        lines = _wrap_widescreen(draw, f"0{idx}. {clean_pt}", f_sum, BILI_W - 280, max_lines=1)
        if lines:
            draw.text((138, sy), lines[0], fill=(235, 241, 250), font=f_sum)
        sy += 38

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_nav_only_overlay_png(
    chapter_nav_items: list[dict[str, str]],
    active_chapter_idx: int,
    intra_progress: float,
    out_path: Path,
) -> Path:
    img = Image.new("RGBA", (BILI_W, BILI_H), (0, 0, 0, 0))
    _draw_persistent_top_chapter_nav(img, chapter_nav_items, active_chapter_idx, intra_progress)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_bili_subtitle_png(text: str, speaker: str, out_path: Path) -> Path:
    """Render clean widescreen 1280x720 bottom broadcast subtitle bar (`y = 626..702`)."""
    img = Image.new("RGBA", (BILI_W, BILI_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")

    font = _load_font(31)
    prefix = f"[{speaker}] " if speaker else ""
    full_line = f"{prefix}{text}"
    while _tw(draw, full_line, font) > (BILI_W - 140) and len(text) > 8:
        text = text[:-1]
        full_line = f"{prefix}{text}…"

    sp_w = _tw(draw, prefix, font) if prefix else 0.0
    body_w = _tw(draw, text, font)
    total_w = sp_w + body_w

    start_x = int(round((BILI_W - total_w) / 2))
    start_y = 644

    draw.rounded_rectangle(
        [(max(36, start_x - 22), start_y - 10), (min(BILI_W - 36, int(start_x + total_w + 22)), start_y + 46)],
        radius=12,
        fill=(12, 15, 22, 192),
        outline=(255, 255, 255, 36),
        width=1,
    )

    sp_color = (0, 174, 236, 255) if speaker == "知夏" else (255, 184, 0, 255)
    if prefix:
        draw.text((start_x, start_y), prefix, font=font, fill=sp_color, stroke_width=3, stroke_fill=(12, 14, 20, 255))
    draw.text(
        (int(round(start_x + sp_w)), start_y),
        text,
        font=font,
        fill=(255, 255, 255, 255),
        stroke_width=3,
        stroke_fill=(12, 14, 20, 255),
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_bili_cover(
    *,
    width: int,
    height: int,
    topic: str,
    main_headline: str,
    chapter_count: int,
    metric_tag: str,
    out_path: Path,
) -> Path:
    """Render high-CTR Bilibili widescreen cover (`1146x717` official & `1280x720` HD)."""
    img = Image.new("RGB", (width, height), (15, 19, 28))
    draw = ImageDraw.Draw(img)

    for y in range(height):
        t = y / max(1, height - 1)
        draw.line([(0, y), (width, y)], fill=(int(20 + 12 * t), int(18 + 12 * t), int(28 + 18 * t)))
    for gx in range(0, width, 76):
        draw.line([(gx, 0), (gx, height)], fill=(30, 38, 54), width=1)

    draw.rectangle([(0, 0), (18, height)], fill=(227, 77, 28))
    draw.rounded_rectangle([(46, 44), (width - 46, height - 44)], radius=24, outline=(0, 174, 236), width=3)

    scale = width / 1280.0
    f_pill = _load_font(max(22, int(30 * scale)))
    pill_txt = f"📺 {chapter_count}大章节深度硬核拆解 · {metric_tag}"
    pw = int(_tw(draw, pill_txt, f_pill)) + 48
    draw.rounded_rectangle([(82, 82), (82 + pw, 82 + int(58 * scale))], radius=12, fill=(227, 77, 28))
    draw.text((106, 92), pill_txt, fill=(255, 255, 255), font=f_pill)

    f_title = _load_font(max(46, int(68 * scale)))
    t_lines = _wrap_widescreen(draw, main_headline, f_title, width - 180, max_lines=3)
    ty = int(178 * scale)
    for idx, tln in enumerate(t_lines):
        col = (255, 184, 0) if idx == len(t_lines) - 1 else (255, 255, 255)
        draw.text((84, ty), tln, fill=col, font=f_title, stroke_width=3, stroke_fill=(10, 12, 18))
        ty += int(94 * scale)

    f_sub = _load_font(max(20, int(28 * scale)))
    footer = f"UP主 阿泽 × 知夏 联合深扒｜含 00:00 分段章节导览 + 实测数据图｜{topic[:18]}"
    f_lines = _wrap_widescreen(draw, footer, f_sub, width - 180, max_lines=1)
    if f_lines:
        draw.text((84, height - int(108 * scale)), f_lines[0], fill=(192, 208, 232), font=f_sub)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG", optimize=True)
    return out_path


def _write_bilibili_bcc(cues: list[dict[str, Any]], bcc_path: Path) -> dict[str, Any]:
    """Write authentic Bilibili `.bcc` JSON closed-caption file."""
    body = [
        {
            "from": round(float(c["start_sec"]), 2),
            "to": round(float(c["end_sec"]), 2),
            "location": 2,
            "content": str(c["text"]),
        }
        for c in cues
    ]
    payload: dict[str, Any] = {
        "font_size": 0.4,
        "font_color": "#FFFFFF",
        "background_alpha": 0.5,
        "background_color": "#9C27B0",
        "Stroke": "none",
        "body": body,
    }
    bcc_path.parent.mkdir(parents=True, exist_ok=True)
    bcc_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


def _build_bilibili_chapter_plan(
    *,
    topic: str,
    evidence: dict[str, Any],
    chapter_count: int,
    depth_mode: str,
    broll_pool: list[Path],
    charts_by_key: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Plan 5–8 distinct chapters and 10–18 segments rotating all 4 widescreen layouts."""
    short_topic = re.sub(r"\s+", "", topic)[:14] or "一人自媒体破局"
    metrics = list(evidence.get("comparison_metrics") or [])
    raw_sop = list(evidence.get("sop_step_dicts") or evidence.get("sop_steps") or [])
    sop_steps = [
        s if isinstance(s, dict) else {"title": str(s).split("：", 1)[0], "detail": str(s).split("：", 1)[-1]}
        for s in raw_sop
    ]
    pitfalls = list(evidence.get("pitfalls") or [])
    quotes = list(evidence.get("golden_quotes") or [evidence.get("golden_quote") or ""])
    while len(quotes) < 3:
        quotes.append(quotes[0] if quotes else f"围绕{short_topic}，真实数据账单永远胜过空洞口号。")

    m0 = metrics[0] if len(metrics) > 0 else {"label": "交付耗时", "value_a": 7.5, "value_b": 1.6, "delta": "-78.7%", "unit": "小时"}
    m1 = metrics[1] if len(metrics) > 1 else {"label": "完读留存率", "value_a": 18.5, "value_b": 49.2, "delta": "+2.66x", "unit": "%"}
    m3 = metrics[3] if len(metrics) > 3 else {"label": "B站收藏三连率", "value_a": 2.1, "value_b": 8.9, "delta": "+4.2x", "unit": "%"}

    is_deep = (depth_mode or "standard").strip().lower() == "deep_essay"
    eff_count = max(6, min(8, max(int(chapter_count or 6), 6))) if is_deep else max(5, min(6, int(chapter_count or 5)))

    core_chapters: list[dict[str, Any]] = [
        {
            "title": "序章：30秒先看核心暴论",
            "nav_short": "核心暴论",
            "question": f"为什么九成追热点的账号活不过三个月？围绕{short_topic}真正决定胜负的变量是什么？",
            "segments": [
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_a_broll_lower_third",
                    "broll_video_path": str(broll_pool[0 % len(broll_pool)]),
                    "broll_offset_sec": 0.0,
                    "headline": f"先抛核心判断：{short_topic}拼的不再是手速，而是独家账单",
                    "sub_note": "全程无废话硬核拆解 · 建议先点个赞再慢看",
                    "narration": f"大家好我是阿泽。先抛一个可能得罪同行但绝对真实的结论：今天做{short_topic}，靠熬夜抢热点洗通稿已经彻底失效了，真正能跑出长期复利的是差异化证据流。",
                },
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_c_thesis_danmaku",
                    "thesis_quote": quotes[0],
                    "proof_note": f"实测耗时 {m0['delta']} · 深度完读提升至 {m1['value_b']}% · 收藏三连率达 {m3['value_b']}%",
                    "danmaku_prompt": "先赞后看，养成习惯",
                    "narration": f"本期视频我们不灌鸡汤，直接摊开四周实测的投入产出真账本，再把一个人就能跑通的四步标准流程完整交给你。觉得实在的朋友，可以先在公屏打个先赞后看。",
                },
            ],
        },
        {
            "title": "第一章：热点背后的真实账本",
            "nav_short": "真实账本",
            "question": "天天追热榜日更的勤奋创作者，时间到底亏在了哪个隐形黑洞里？",
            "segments": [
                {
                    "speaker": "知夏",
                    "speaker_role": "特邀搭档 · 替观众犀利追问",
                    "voice": COHOST_VOICE,
                    "layout_type": "layout_a_broll_lower_third",
                    "broll_video_path": str(broll_pool[1 % len(broll_pool)]),
                    "broll_offset_sec": 1.0,
                    "headline": "灵魂追问：大家都在教追热点日更，为什么反而越做越亏？",
                    "sub_note": "拆穿同质化搬运的时间成本陷阱",
                    "narration": f"等等阿泽，我替屏幕前的朋友问句扎心的：现在满屏都在教大家日更追热点，为什么很多博主每天忙七八个小时做{short_topic}，后台涨粉还是个位数？",
                },
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_b_split_chart_pip",
                    "chart_path": charts_by_key["comparison"],
                    "chart_badge": "图 01 · 五维耗时与留存实测账本",
                    "right_heading": "传统跟风流的三大亏损点",
                    "bullets": [
                        f"单题跨端返工耗时高达 {m0['value_a']} {m0.get('unit', '小时')}，精力耗在重复排版",
                        "纯资讯复述边际价值归零，48小时后推荐流量彻底断崖",
                        "一套文案硬塞三端，违背平台版式物理导致完播惨淡",
                    ],
                    "narration": f"知夏问到了痛处。请看左边这张实测对比图：传统跟风流做完三端平均要耗掉{m0['value_a']}小时，但因为缺乏独家数据和原生重排，四十八小时后流量直接归零。",
                },
            ],
        },
        {
            "title": "第二章：硬核数据横评与拆解",
            "nav_short": "数据横评",
            "question": "把同一份事实证据包按三端版式物理原生重构后，后台数据发生了什么质变？",
            "segments": [
                {
                    "speaker": "知夏",
                    "speaker_role": "特邀搭档 · 替观众犀利追问",
                    "voice": COHOST_VOICE,
                    "layout_type": "layout_b_split_chart_pip",
                    "chart_path": charts_by_key["radar"],
                    "chart_badge": "图 02 · 六维竞争力与原创实证雷达",
                    "right_heading": "一源三端核心质量跃迁",
                    "bullets": [
                        f"公众号：双图表+零套话，平均完读率冲上 {m1['value_b']}%",
                        "抖音9:16：前2.8秒暴击钩子+y=66%安全区双色高亮字幕",
                        f"B站16:9：常驻章节条+分屏图表，收藏三连率达 {m3['value_b']}%",
                    ],
                    "narration": "那如果换成你说的『一源三端证据驱动流』，不偷懒复制粘贴，而是按三个平台的屏幕物理重新装配，真实后台指标能拉开多大差距？",
                },
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_c_thesis_danmaku",
                    "thesis_quote": quotes[1],
                    "proof_note": "共享底层事实证据包 · 表层执行三端像素级原生适配",
                    "danmaku_prompt": "公屏扣【真实】看看有多少同行踩过坑",
                    "narration": f"差距非常惊人：总耗时直接压缩了{m0['delta']}，但公众号深度完读率拉升到百分之四十九以上，B站收藏与三连率更是翻了四倍。如果你也吃过硬搬运的亏，欢迎在公屏扣个真实。",
                },
            ],
        },
        {
            "title": "第三章：普通人可复制的四步SOP",
            "nav_short": "四步SOP",
            "question": "只有一个人、每天两小时业余时间，如何按标准步骤稳定产出三端精品？",
            "segments": [
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_b_split_chart_pip",
                    "chart_path": charts_by_key["sop"],
                    "chart_badge": "图 03 · 一人团队四步标准作业流程图",
                    "right_heading": "今晚就能照抄的四步动作",
                    "bullets": [
                        f"01 拆基因反选切角：{str((sop_steps[0] if sop_steps else {}).get('title') or '锁定反同质化切角')}",
                        f"02 建五维定量账本：{str((sop_steps[1] if len(sop_steps) > 1 else {}).get('title') or '攒够5组硬核对比指标')}",
                        "03/04 三端原生重排 + 导出剪映多轨草稿微调实拍",
                    ],
                    "narration": "接下来直接上干货，看左边这张四步标准流程图：第一步先扒热榜评论区争议点，反选切角；第二步攒齐五组前后对比硬指标，把形容词全部换成真账单。",
                },
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_c_thesis_danmaku",
                    "thesis_quote": "研究取证只做一次，原生视觉表达重排三次，最后一键导出剪映多轨草稿衔接个人实拍。",
                    "proof_note": "内联CSS直贴公众号 · 安全区MP4发抖音 · 带.bcc字幕与章节简介投B站",
                    "danmaku_prompt": "建议先收藏再慢看 · 弹幕扣【干货】防失联",
                    "narration": "第三步按平台物理一键生成公众号内联排版、抖音安全区快切短视频和B站分章节长视频；第四步导出剪映多轨草稿包，随时替换你的实拍镜头。建议大家先点收藏再慢看。",
                },
            ],
        },
    ]

    extra_middle_chapters: list[dict[str, Any]] = [
        {
            "title": "第四章：跨平台信任飞轮与长尾复利",
            "nav_short": "三端飞轮",
            "question": "抖音、B站、公众号三端如何互相导流咬合，把单次爆款变成长期复利？",
            "segments": [
                {
                    "speaker": "知夏",
                    "speaker_role": "特邀搭档 · 替观众犀利追问",
                    "voice": COHOST_VOICE,
                    "layout_type": "layout_a_broll_lower_third",
                    "broll_video_path": str(broll_pool[2 % len(broll_pool)]),
                    "broll_offset_sec": 0.6,
                    "headline": "三端战略分工：谁负责公域破圈？谁负责沉淀高信任铁粉？",
                    "sub_note": "抖音测高频钩子 -> B站立专业壁垒 -> 公众号承接长尾私域",
                    "narration": "很多一人创作者三端都发了，却像三个孤岛各玩各的。阿泽，怎样才能让抖音、B站和公众号真正咬合成一个互相放大的增长飞轮？",
                },
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_c_thesis_danmaku",
                    "thesis_quote": quotes[2],
                    "proof_note": "30天长尾搜索有效周期从 2 天延长至 26 天以上（+13x）",
                    "danmaku_prompt": "弹幕聊聊你目前主攻哪个平台？",
                    "narration": "核心秘诀是明确分工：拿抖音短视频当高频破圈雷达测试痛点钩子，拿B站分章节长视频当专业壁垒展厅沉淀高粘性粉丝，最后用公众号深度图表长文承接搜一搜长尾与商业变现。",
                },
            ],
        },
        {
            "title": "第五章：高频翻车样本与止损红线",
            "nav_short": "止损红线",
            "question": "实操过程中哪三条红线一旦踩中，就会瞬间败光观众好感？",
            "segments": [
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_b_split_chart_pip",
                    "chart_path": charts_by_key["comparison"],
                    "chart_badge": "图 04 · 三大高频翻车止损清单",
                    "right_heading": "三条绝不能碰的创作红线",
                    "bullets": [
                        sanitize_anti_cliche(str((pitfalls[0] if pitfalls else {}).get("title") or "盲抢速度不给独家账单"))[:26],
                        sanitize_anti_cliche(str((pitfalls[1] if len(pitfalls) > 1 else {}).get("title") or "无视安全区与横竖屏版式物理"))[:26],
                        sanitize_anti_cliche(str((pitfalls[2] if len(pitfalls) > 2 else {}).get("title") or "保留空洞连接词败光活人感"))[:26],
                    ],
                    "narration": "在落地时千万守住三条红线：第一绝不为抢速度发无账单水稿；第二绝不拿竖屏黑边应付横屏观众；第三发稿前必须彻底清零所有假大空套话。",
                },
                {
                    "speaker": "知夏",
                    "speaker_role": "特邀搭档 · 替观众犀利追问",
                    "voice": COHOST_VOICE,
                    "layout_type": "layout_a_broll_lower_third",
                    "broll_video_path": str(broll_pool[0 % len(broll_pool)]),
                    "broll_offset_sec": 2.2,
                    "headline": "质检门禁：宁可少发三条噪音，绝不让低质半成品上线",
                    "sub_note": "自动校验字数、图表、安全区与 00:00 章节时间轴",
                    "narration": "没错，每一次上线前过一遍自动化质量门禁，确认图表清晰、字幕零遮挡、章节时间轴精准对齐，观众一眼就能感受到你的诚意和专业度。",
                },
            ],
        },
        {
            "title": "第六章：二十期资产沉淀与长期护城河",
            "nav_short": "资产复利",
            "question": "连续打磨二十组一源三端精品战役后，一人团队会拥有怎样的护城河？",
            "segments": [
                {
                    "speaker": "阿泽",
                    "speaker_role": "主讲UP主 · 一线算账拆解",
                    "voice": LEAD_VOICE,
                    "layout_type": "layout_c_thesis_danmaku",
                    "thesis_quote": "当你攒下二十套经过市场验证的数据图表与多轨工程包，你就从追风口的人变成了定义标准的人。",
                    "proof_note": "每一期新内容自动为历史专题导流，形成复利资产网络",
                    "danmaku_prompt": "公屏打个【稳扎稳打】给今年立个Flag",
                    "narration": "当你踏踏实实打磨完二十组一源三端战役，你手里就有了专属的行业图表库、经过点击率验证的标题模型和剪映工程模板库，任何洗稿号都再也追不上你的护城河。",
                },
            ],
        },
    ]

    finale_chapter: dict[str, Any] = {
        "title": "终章：避坑清单与一键三连",
        "nav_short": "避坑总结",
        "question": "今晚立刻启动最小行动清单，如何迈出差异化破局第一步？",
        "segments": [
            {
                "speaker": "阿泽",
                "speaker_role": "主讲UP主 · 一线算账拆解",
                "voice": LEAD_VOICE,
                "layout_type": "layout_a_broll_lower_third",
                "broll_video_path": str(broll_pool[2 % len(broll_pool)]),
                "broll_offset_sec": 1.5,
                "headline": "今晚最小行动：挑1个细分痛点 -> 填5组对比数字 -> 跑通首轮三端",
                "sub_note": "别等准备完美再出发，先用真实账单打透第一个选题",
                "narration": f"最后帮大家浓缩成今晚就能动手的一句话行动指南：挑一个你在{short_topic}里最痛的真实卡点，列出五组前后对比数字，直接跑通你的第一套三端精品。",
            },
            {
                "speaker": "阿泽",
                "speaker_role": "主讲UP主 · 一线算账拆解",
                "voice": LEAD_VOICE,
                "layout_type": "layout_d_triple_combo_outro",
                "summary_points": [
                    f"拒绝同质化通稿搬运：用独家算账切角实现交付耗时 {m0['delta']}",
                    "严守三端注意力与版式物理：公众号四章双图、抖音安全区快切、B站分章节分屏",
                    "长按点赞支持一键三连，评论区留下你的赛道卡点，下期继续硬核拆账单！",
                ],
                "narration": "如果这期实测账单和四步流程图对你有启发，恳请长按点赞来个一键三连，也欢迎在评论区留下你的赛道卡点。我是阿泽，咱们下期硬核拆解再见！",
            },
        ],
    }

    selected_chapters = list(core_chapters)
    extra_needed = max(0, eff_count - 5)
    selected_chapters.extend(extra_middle_chapters[:extra_needed])
    selected_chapters.append(finale_chapter)

    nav_items: list[dict[str, str]] = []
    flat_segments: list[dict[str, Any]] = []
    for c_idx, ch in enumerate(selected_chapters):
        nav_label = f"{c_idx + 1:02d} {ch['nav_short']}"
        nav_items.append({"chapter_index": str(c_idx), "nav_label": nav_label, "title": ch["title"]})
        ch_segs = ch["segments"]
        for s_local_idx, seg in enumerate(ch_segs):
            flat_segments.append(
                {
                    **seg,
                    "segment_index": len(flat_segments),
                    "chapter_index": c_idx,
                    "chapter_title": ch["title"],
                    "chapter_question": ch["question"],
                    "is_chapter_start": s_local_idx == 0,
                    "intra_chapter_progress": round((s_local_idx + 1) / max(1, len(ch_segs)), 2),
                }
            )

    return selected_chapters, nav_items, flat_segments  # type: ignore[return-value]


def _render_single_bili_segment_mp4(
    *,
    seg: dict[str, Any],
    nav_or_layout_ov_png: Path,
    bumper_png: Path | None,
    cue_overlays: list[dict[str, Any]],
    out_clip: Path,
) -> Path:
    """Single-pass FFmpeg composition for one 1280x720 widescreen segment."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    dur = max(2.5, float(seg["duration_sec"]))
    fps = 25
    frames = max(25, int(round(dur * fps)))

    cmd: list[str] = [ffmpeg, "-y"]
    is_broll = seg["layout_type"] == "layout_a_broll_lower_third" and seg.get("broll_video_path") and Path(seg["broll_video_path"]).is_file()

    if is_broll:
        offset = float(seg.get("broll_offset_sec") or 0.0)
        cmd.extend(["-stream_loop", "-1", "-ss", f"{offset:.2f}", "-i", str(seg["broll_video_path"])])
        base_chain = (
            f"[0:v]scale={BILI_W}:{BILI_H}:force_original_aspect_ratio=increase,"
            f"crop={BILI_W}:{BILI_H},eq=contrast=1.05:brightness=-0.08,"
            f"setsar=1,format=yuv420p[vbase0]"
        )
    else:
        cmd.extend(["-loop", "1", "-i", str(seg["card_path"])])
        # Subtle studio push-in motion keeping chart numbers & PiP crisp
        up_w, up_h = int(BILI_W * 1.25), int(BILI_H * 1.25)
        z_expr = "min(zoom+0.00035,1.035)" if int(seg["segment_index"]) % 2 == 0 else "if(lte(zoom,1.0),1.035,max(1.0,zoom-0.00035))"
        base_chain = (
            f"[0:v]scale={up_w}:{up_h}:force_original_aspect_ratio=increase,crop={up_w}:{up_h},"
            f"zoompan=z='{z_expr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={BILI_W}x{BILI_H}:fps={fps},"
            f"setsar=1,format=yuv420p[vbase0]"
        )

    filter_parts: list[str] = [base_chain]
    prev_lbl = "vbase0"
    input_idx = 1

    # Persistent Top Segmented Chapter Nav Bar (+ Layout A lower-third when applicable)
    cmd.extend(["-i", str(nav_or_layout_ov_png)])
    filter_parts.append(f"[{prev_lbl}][{input_idx}:v]overlay=0:0[vov{input_idx}]")
    prev_lbl = f"vov{input_idx}"
    input_idx += 1

    #Timed Broadcast Subtitles
    for cue in cue_overlays:
        cmd.extend(["-i", str(cue["png_path"])])
        rel_st = max(0.0, float(cue["rel_start"]))
        rel_et = max(rel_st + 0.12, float(cue["rel_end"]))
        filter_parts.append(
            f"[{prev_lbl}][{input_idx}:v]overlay=0:0:enable='between(t,{rel_st:.3f},{rel_et:.3f})'[vov{input_idx}]"
        )
        prev_lbl = f"vov{input_idx}"
        input_idx += 1

    # Chapter Bumper Transition Frame at chapter boundary (`0.00s .. 1.35s`)
    if bumper_png and bumper_png.is_file():
        cmd.extend(["-i", str(bumper_png)])
        bumper_dur = min(1.35, max(0.9, dur * 0.18))
        filter_parts.append(
            f"[{prev_lbl}][{input_idx}:v]overlay=0:0:enable='between(t,0.000,{bumper_dur:.3f})'[vov{input_idx}]"
        )
        prev_lbl = f"vov{input_idx}"
        input_idx += 1

    out_clip.parent.mkdir(parents=True, exist_ok=True)
    cmd.extend(
        [
            "-filter_complex", ";".join(filter_parts),
            "-map", f"[{prev_lbl}]",
            "-t", f"{dur:.3f}",
            "-r", str(fps),
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-profile:v", "high",
            "-crf", "22",
            "-pix_fmt", "yuv420p",
            "-video_track_timescale", "12800",
            "-an",
            str(out_clip),
        ]
    )
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=110, check=False)
    if res.returncode != 0 or not out_clip.is_file() or out_clip.stat().st_size < 1024:
        raise RuntimeError(f"Bilibili segment #{seg['segment_index']} FFmpeg failed: {res.stderr[-320:]}")
    return out_clip


def generate_bilibili_long_masterpiece(
    campaign_id: int,
    chapter_count: int = 5,
    depth_mode: str = "standard",
    export_jianying: bool = True,
) -> dict[str, Any]:
    """Generate Bilibili 16:9 (1280x720) multi-chapter long video (>=75s standard / >=180s deep_essay) with persistent chapter nav bar, 4 rotating layouts, 00:00 chapter timestamps, .bcc + .srt, 1146x717 cover, and 16:9 JianYing .zip."""
    camp = get_trinity_campaign(int(campaign_id))
    if not camp:
        raise LookupError(f"未找到一源三端战役 #{campaign_id}")

    topic = str(camp.get("title") or "AI时代一人自媒体如何靠差异化破局").strip()
    short_topic = re.sub(r"\s+", "", topic)[:14] or "自媒体差异化破局"
    evidence = dict(camp.get("evidence") or {})
    metrics = list(evidence.get("comparison_metrics") or [])
    sop_steps = list(evidence.get("sop_steps") or [])
    angle_name = str(evidence.get("angle_name") or "真实算账与数据横评")

    ts_tag = int(time.time())
    work_dir = TRINITY_RENDERS_DIR / f"bilibili_c{int(campaign_id)}_{ts_tag}"
    audio_dir = work_dir / "audio"
    cards_dir = work_dir / "cards"
    ov_dir = work_dir / "overlays"
    clips_dir = work_dir / "clips"
    for d in (audio_dir, cards_dir, ov_dir, clips_dir):
        d.mkdir(parents=True, exist_ok=True)

    # 1. Prepare High-DPI visual charts for Layout B Split-Screen (comparison + radar + sop_flowchart)
    comp_chart = generate_comparison_chart(
        title=f"「{topic[:16]}」传统搬运流 vs 证据驱动流实测账单",
        items=metrics,
        orientation="horizontal",
        aspect="16:9",
        theme_id="cinema_dark",
    )
    radar_chart = generate_radar_chart(
        title=f"「{topic[:16]}」六维内容竞争力与实证雷达",
        dimensions=[
            {"key": "happy", "label": "叙事节奏 H", "value": 90.0},
            {"key": "knowledge", "label": "知识密度 K", "value": 94.0},
            {"key": "resonance", "label": "受众共鸣 R", "value": 89.0},
            {"key": "originality", "label": "反同质化度", "value": 95.0},
            {"key": "evidence", "label": "一手账单实证", "value": 93.0},
            {"key": "virality", "label": "跨端长尾复利", "value": 91.0},
        ],
        aspect="16:9",
        theme_id="cinema_dark",
    )
    sop_chart = generate_sop_flowchart(
        title=f"「{topic[:16]}」四步标准作业程序 SOP",
        steps=sop_steps,
        orientation="horizontal",
        aspect="16:9",
        theme_id="cinema_dark",
    )
    charts_by_key = {
        "comparison": str(comp_chart["path"]),
        "radar": str(radar_chart["path"]),
        "sop": str(sop_chart["path"]),
    }

    broll_pool = _discover_local_broll_videos()
    if not broll_pool:
        broll_pool = [_ensure_widescreen_procedural_broll(work_dir / "widescreen_broll.mp4", duration_sec=8.5)]

    chapters_plan, nav_items, flat_segments = _build_bilibili_chapter_plan(
        topic=topic,
        evidence=evidence,
        chapter_count=chapter_count,
        depth_mode=depth_mode,
        broll_pool=broll_pool,
        charts_by_key=charts_by_key,
    )

    is_deep = (depth_mode or "standard").strip().lower() == "deep_essay"
    min_total_floor = 182.0 if is_deep else 80.0
    min_seg_floor = round(min_total_floor / max(1, len(flat_segments)), 2)

    # 2. Parallel dual-voice TTS synthesis (`阿泽` + `知夏`)
    def _synth_seg(seg: dict[str, Any]) -> dict[str, Any]:
        s_idx = int(seg["segment_index"])
        out_mp3 = audio_dir / f"seg_{s_idx:02d}_vo.mp3"
        clean_nar = sanitize_anti_cliche(seg["narration"])
        bumper_lead = 1.15 if seg.get("is_chapter_start") else 0.0
        res = synthesize_text_to_audio(
            text=clean_nar,
            out_path=out_mp3,
            voice=str(seg.get("voice") or LEAD_VOICE),
            speed=1.06 if is_deep else 1.22,
            provider="auto",
        )
        measured = float(res["duration_sec"])
        seg_dur = round(max(measured + bumper_lead + 0.30, min_seg_floor), 3)
        return {
            **seg,
            "narration": clean_nar,
            "raw_audio_path": str(out_mp3),
            "audio_duration_sec": round(measured, 3),
            "bumper_lead_sec": bumper_lead,
            "duration_sec": seg_dur,
            "voice": res["voice"],
            "tts_provider": res["provider"],
        }

    with ThreadPoolExecutor(max_workers=4) as pool:
        synthesized_segs = list(pool.map(_synth_seg, flat_segments))

    # Guarantee total duration strictly >= min_total_floor (80s standard / 182s deep_essay)
    raw_sum = sum(float(s["duration_sec"]) for s in synthesized_segs)
    if raw_sum < min_total_floor:
        extra_each = round((min_total_floor - raw_sum) / max(1, len(synthesized_segs)) + 0.15, 3)
        for s in synthesized_segs:
            s["duration_sec"] = round(float(s["duration_sec"]) + extra_each, 3)

    # 3. Pad/delay each segment's audio (leaving 1.15s clean bumper chime window at chapter starts!) & measure exact cursor
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    padded_audios: list[Path] = []
    all_cues: list[dict[str, Any]] = []
    per_seg_cues: dict[int, list[dict[str, Any]]] = {}
    chapter_timings: dict[int, dict[str, Any]] = {}
    cursor = 0.0

    for seg in synthesized_segs:
        s_idx = int(seg["segment_index"])
        c_idx = int(seg["chapter_index"])
        seg_dur = float(seg["duration_sec"])
        lead_sec = float(seg.get("bumper_lead_sec") or 0.0)
        lead_ms = int(round(lead_sec * 1000))

        seg["start_sec"] = round(cursor, 3)
        seg["end_sec"] = round(cursor + seg_dur, 3)

        if c_idx not in chapter_timings:
            chapter_timings[c_idx] = {
                "chapter_index": c_idx,
                "chapter_no": f"{c_idx + 1:02d}",
                "title": seg["chapter_title"],
                "nav_label": nav_items[c_idx]["nav_label"],
                "question": seg["chapter_question"],
                "start_sec": round(cursor, 3),
                "timestamp": "00:00" if c_idx == 0 else _format_mmss(cursor),
            }
        chapter_timings[c_idx]["end_sec"] = round(cursor + seg_dur, 3)

        padded_mp3 = audio_dir / f"seg_{s_idx:02d}_padded.mp3"
        af_chain = (
            f"aresample=44100,aformat=channel_layouts=stereo,"
            f"adelay={lead_ms}|{lead_ms},apad=whole_dur={seg_dur:.3f},atrim=0:{seg_dur:.3f}"
            if lead_ms > 0
            else f"aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur={seg_dur:.3f},atrim=0:{seg_dur:.3f}"
        )
        subprocess.run(
            [
                ffmpeg, "-y", "-i", seg["raw_audio_path"],
                "-af", af_chain,
                "-c:a", "libmp3lame", "-b:a", "160k", str(padded_mp3),
            ],
            capture_output=True,
            text=True,
            timeout=35,
            check=False,
        )
        if not padded_mp3.is_file():
            shutil.copy2(seg["raw_audio_path"], padded_mp3)

        probed_seg_aud = probe_media(padded_mp3)
        measured_padded = float(probed_seg_aud.get("duration_sec") or seg_dur)
        seg["probed_audio_duration_sec"] = measured_padded
        seg["audio_path"] = str(padded_mp3)
        padded_audios.append(padded_mp3)

        # Build widescreen <=20-char subtitle cues starting right after chapter bumper lead
        clauses = split_chinese_clause(seg["narration"], max_chars=20) or [seg["narration"][:20]]
        total_weight = max(1, sum(len(c) for c in clauses))
        speak_window = min(seg_dur - lead_sec - 0.14, max(1.8, float(seg["audio_duration_sec"])))
        local_t = max(0.06, lead_sec + 0.05)
        seg_cue_list: list[dict[str, Any]] = []

        for c_i, clause in enumerate(clauses):
            share = speak_window * (len(clause) / total_weight)
            rel_st = round(local_t, 3)
            rel_et = round(min(seg_dur - 0.05, local_t + max(0.55, share)), 3)
            local_t = rel_et
            sub_png = _render_bili_subtitle_png(
                text=clause,
                speaker=str(seg.get("speaker") or "阿泽"),
                out_path=ov_dir / f"bili_sub_s{s_idx:02d}_c{c_i:02d}.png",
            )
            cue_item = {
                "index": len(all_cues) + 1,
                "segment_index": s_idx,
                "chapter_index": c_idx,
                "speaker": seg.get("speaker", "阿泽"),
                "start_sec": round(cursor + rel_st, 3),
                "end_sec": round(cursor + rel_et, 3),
                "rel_start": rel_st,
                "rel_end": rel_et,
                "text": clause,
                "png_path": str(sub_png),
            }
            all_cues.append(cue_item)
            seg_cue_list.append(cue_item)

        per_seg_cues[s_idx] = seg_cue_list
        cursor += seg_dur

    total_duration_sec = round(cursor, 3)

    # 4. Render all 4 rotating widescreen layouts + Persistent Top Chapter Nav Bar + Chapter Bumpers in parallel
    def _prepare_and_render_bili_seg(seg: dict[str, Any]) -> tuple[int, str, str, str]:
        s_idx = int(seg["segment_index"])
        c_idx = int(seg["chapter_index"])
        l_type = str(seg["layout_type"])
        intra_p = float(seg.get("intra_chapter_progress") or 0.6)

        bumper_png: Path | None = None
        bumper_str = ""
        if seg.get("is_chapter_start"):
            bumper_png = _render_chapter_bumper_png(
                chapter_idx=c_idx,
                total_chapters=len(chapters_plan),
                chapter_title=seg["chapter_title"],
                chapter_question=seg["chapter_question"],
                chapter_nav_items=nav_items,
                out_path=cards_dir / f"bumper_ch{c_idx + 1:02d}.png",
            )
            bumper_str = str(bumper_png)

        card_str = ""
        if l_type == "layout_a_broll_lower_third":
            ov_png = _render_layout_a_overlay_png(
                chapter_nav_items=nav_items,
                active_chapter_idx=c_idx,
                intra_progress=intra_p,
                speaker=str(seg.get("speaker") or "阿泽"),
                speaker_role=str(seg.get("speaker_role") or "主讲UP主"),
                headline=str(seg.get("headline") or seg["chapter_title"]),
                sub_note=str(seg.get("sub_note") or ""),
                out_path=ov_dir / f"nav_layout_a_{s_idx:02d}.png",
            )
        elif l_type == "layout_b_split_chart_pip":
            card_p = _render_layout_b_split_chart_pip_card(
                chart_path=seg["chart_path"],
                chart_badge=str(seg.get("chart_badge") or "核心数据图表"),
                speaker=str(seg.get("speaker") or "阿泽"),
                speaker_role=str(seg.get("speaker_role") or "主讲UP主"),
                bullets=list(seg.get("bullets") or []),
                right_heading=str(seg.get("right_heading") or "三大核心拆解结论"),
                out_path=cards_dir / f"seg_{s_idx:02d}_layout_b.png",
            )
            seg["card_path"] = str(card_p)
            card_str = str(card_p)
            ov_png = _render_nav_only_overlay_png(nav_items, c_idx, intra_p, ov_dir / f"nav_{s_idx:02d}.png")
        elif l_type == "layout_c_thesis_danmaku":
            card_p = _render_layout_c_thesis_danmaku_card(
                thesis_quote=str(seg.get("thesis_quote") or seg["narration"]),
                proof_note=str(seg.get("proof_note") or angle_name),
                speaker=str(seg.get("speaker") or "阿泽"),
                danmaku_prompt=str(seg.get("danmaku_prompt") or "公屏扣【真实】"),
                out_path=cards_dir / f"seg_{s_idx:02d}_layout_c.png",
            )
            seg["card_path"] = str(card_p)
            card_str = str(card_p)
            ov_png = _render_nav_only_overlay_png(nav_items, c_idx, intra_p, ov_dir / f"nav_{s_idx:02d}.png")
        else:
            card_p = _render_layout_d_triple_combo_outro_card(
                topic=topic,
                summary_points=list(seg.get("summary_points") or []),
                out_path=cards_dir / f"seg_{s_idx:02d}_layout_d.png",
            )
            seg["card_path"] = str(card_p)
            card_str = str(card_p)
            ov_png = _render_nav_only_overlay_png(nav_items, c_idx, 1.0, ov_dir / f"nav_{s_idx:02d}.png")

        clip_out = clips_dir / f"seg_{s_idx:02d}.mp4"
        _render_single_bili_segment_mp4(
            seg=seg,
            nav_or_layout_ov_png=ov_png,
            bumper_png=bumper_png,
            cue_overlays=per_seg_cues[s_idx],
            out_clip=clip_out,
        )
        return s_idx, str(clip_out), card_str, bumper_str

    with ThreadPoolExecutor(max_workers=4) as pool:
        bili_rendered = list(pool.map(_prepare_and_render_bili_seg, synthesized_segs))

    clip_paths: list[Path] = []
    for s_idx, clip_str, card_str, bumper_str in sorted(bili_rendered, key=lambda x: x[0]):
        synthesized_segs[s_idx]["clip_path"] = clip_str
        if card_str:
            synthesized_segs[s_idx]["card_path"] = card_str
        if bumper_str:
            c_i = int(synthesized_segs[s_idx]["chapter_index"])
            chapter_timings[c_i]["bumper_urls"] = build_asset_urls(bumper_str)
        clip_paths.append(Path(clip_str))

    # 5. Concatenate segments & audio, mix deep_narrative BGM + chapter bumper transition whoosh SFX
    silent_mp4 = work_dir / "bilibili_silent.mp4"
    _concat_files(clip_paths, silent_mp4, is_audio=False)

    voiceover_mp3 = work_dir / "voiceover.mp3"
    _concat_files(padded_audios, voiceover_mp3, is_audio=True)

    bgm_wav = Path(
        generate_bgm_wav(
            work_dir / "bgm_deep_narrative.wav",
            duration_sec=total_duration_sec + 2.0,
            style="deep_narrative",
        )
    )
    whoosh_wav = Path(generate_whoosh_sfx(work_dir / "chapter_chime.wav", duration_sec=0.42))

    chapter_transition_times = [0.25] + [
        float(ch_meta["start_sec"])
        for c_i, ch_meta in sorted(chapter_timings.items())
        if c_i > 0 and float(ch_meta["start_sec"]) < total_duration_sec - 0.5
    ]
    mixed_m4a = Path(
        mix_voice_bgm_sfx(
            voice_path=voiceover_mp3,
            bgm_path=bgm_wav,
            out_audio_path=work_dir / "mixed_master.m4a",
            duration_sec=total_duration_sec,
            transition_times=chapter_transition_times,
            sfx_path=whoosh_wav,
            bgm_volume=0.16,
            ducking=True,
        )
    )

    final_mp4 = work_dir / f"bilibili_16x9_c{int(campaign_id)}.mp4"
    r_mux = subprocess.run(
        [
            ffmpeg, "-y",
            "-i", str(silent_mp4),
            "-i", str(mixed_m4a),
            "-map", "0:v:0",
            "-map", "1:a:0",
            "-c:v", "copy",
            "-c:a", "aac",
            "-b:a", "160k",
            "-t", f"{total_duration_sec:.3f}",
            "-movflags", "+faststart",
            str(final_mp4),
        ],
        capture_output=True,
        text=True,
        timeout=110,
        check=False,
    )
    if r_mux.returncode != 0 or not final_mp4.is_file():
        subprocess.run(
            [
                ffmpeg, "-y", "-i", str(silent_mp4), "-i", str(mixed_m4a),
                "-map", "0:v:0", "-map", "1:a:0",
                "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(final_mp4),
            ],
            capture_output=True,
            text=True,
            timeout=150,
            check=True,
        )

    probed = probe_media(final_mp4)
    real_mp4_dur = float(probed.get("duration_sec") or total_duration_sec)

    # 6. Write authentic Bilibili `.bcc` JSON closed-caption + `.srt` + exact `00:00` chapter timeline description
    srt_path = _write_srt(all_cues, work_dir / f"bilibili_c{int(campaign_id)}.srt")
    bcc_path = work_dir / f"bilibili_c{int(campaign_id)}.bcc"
    bcc_json = _write_bilibili_bcc(all_cues, bcc_path)

    chapters_list: list[dict[str, Any]] = []
    timeline_lines: list[str] = []
    for c_i in sorted(chapter_timings):
        ch_m = chapter_timings[c_i]
        ch_dur = round(float(ch_m["end_sec"]) - float(ch_m["start_sec"]), 3)
        line = f"{ch_m['timestamp']} {ch_m['title']}"
        timeline_lines.append(line)
        chapters_list.append(
            {
                "chapter_index": c_i,
                "chapter_no": ch_m["chapter_no"],
                "title": ch_m["title"],
                "nav_label": ch_m["nav_label"],
                "question": ch_m["question"],
                "timestamp": ch_m["timestamp"],
                "start_sec": ch_m["start_sec"],
                "end_sec": ch_m["end_sec"],
                "duration_sec": ch_dur,
                "bumper_url": (ch_m.get("bumper_urls") or {}).get("url", ""),
                "bumper_storage_url": (ch_m.get("bumper_urls") or {}).get("storage_url", ""),
            }
        )

    chapter_timeline_text = "\n".join(timeline_lines)
    m0_delta = str((metrics[0] if metrics else {}).get("delta") or "-78%")
    bili_title = sanitize_anti_cliche(f"【硬核算账】{topic}：实测耗时{m0_delta}的五维真账单与四步可复制SOP")[:76]
    bili_tags = ["AI自媒体", "个人IP破局", "内容创业实测", "效率工具SOP", "深度商业拆解", "剪映工作流"]

    description_with_chapters = (
        f"本期由 UP主 阿泽 × 知夏 联合深扒「{topic}」，拒绝同质化洗稿套话，直接摊开四周实测的投入产出真账本与四步可复制 SOP！\n\n"
        f"【B站播放器自动分段章节导航（点击时间码直达）】\n"
        f"{chapter_timeline_text}\n\n"
        f"如果本期实测数据图与四步清单对你有启发，恳请【点赞 · 投币 · 收藏】一键三连支持！"
    )

    # 7. Render Bilibili 1146x717 official recommended cover & 1280x720 HD cover
    cover_1146_path = _render_bili_cover(
        width=1146,
        height=717,
        topic=topic,
        main_headline=f"{short_topic}：五维真账单与四步破局SOP",
        chapter_count=len(chapters_list),
        metric_tag=f"实测 {m0_delta}",
        out_path=COVERS_DIR / f"bilibili_1146x717_c{int(campaign_id)}_{ts_tag}.png",
    )
    cover_1280_path = _render_bili_cover(
        width=1280,
        height=720,
        topic=topic,
        main_headline=f"{short_topic}：五维真账单与四步破局SOP",
        chapter_count=len(chapters_list),
        metric_tag=f"实测 {m0_delta}",
        out_path=COVERS_DIR / f"bilibili_1280x720_c{int(campaign_id)}_{ts_tag}.png",
    )

    # 8. Register in `video_projects` table
    now = utc_now()
    article_id = int((camp.get("wechat") or {}).get("article_id") or 0)
    jy_scenes = [
        {
            "scene_index": int(s["segment_index"]) + 1,
            "title": f"{s['chapter_title']} ({s['speaker']})",
            "narration": s["narration"],
            "badge": s["layout_type"],
            "start_sec": s["start_sec"],
            "end_sec": s["end_sec"],
            "duration_sec": s["duration_sec"],
            "audio_path": s["audio_path"],
            "clip_path": s["clip_path"],
            "card_path": s.get("card_path", ""),
        }
        for s in synthesized_segs
    ]

    with db_cursor() as cur:
        cur.execute(
            """
            INSERT INTO video_projects (
                title, topic, article_id, aspect_ratio, target_platform,
                voice_id, subtitle_style, bgm_style, ken_burns, show_chapters,
                scenes_json, chapters_json, tags_json, short_title, description,
                output_video_path, voiceover_path, srt_path, cover_path,
                duration_sec, status, created_at, updated_at
            ) VALUES (?, ?, ?, '16:9', 'bilibili', ?, 'bilibili_broadcast', 'deep_narrative', 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
            """,
            (
                bili_title,
                topic,
                article_id,
                LEAD_VOICE,
                to_json_text(jy_scenes, default="[]"),
                to_json_text(chapters_list, default="[]"),
                to_json_text(bili_tags, default="[]"),
                short_topic[:15],
                description_with_chapters,
                str(final_mp4),
                str(voiceover_mp3),
                str(srt_path),
                str(cover_1146_path),
                real_mp4_dur,
                now,
                now,
            ),
        )
        video_project_id = int(cur.lastrowid)

    # 9. Export JianYing Pro 16:9 Multi-Chapter Long-Video .zip draft
    jianying_info: dict[str, Any] = {}
    if export_jianying:
        jy_res = export_jianying_draft(
            project_id=video_project_id,
            scenes=jy_scenes,
            title=f"B站16x9长视频_{short_topic}",
            aspect_ratio="16:9",
            voiceover_path=str(voiceover_mp3),
            bgm_path=str(bgm_wav),
            srt_path=str(srt_path),
            bgm_style="deep_narrative",
            voice_id=LEAD_VOICE,
        )
        jy_urls = build_asset_urls(jy_res.get("zip_path") or "")
        jianying_info = {
            "ok": bool(jy_res.get("ok", True)),
            "draft_name": jy_res.get("draft_name", ""),
            "tracks_count": jy_res.get("tracks_count", 4),
            "subtitle_cue_count": jy_res.get("subtitle_cue_count", len(all_cues)),
            "size_bytes": jy_res.get("size_bytes", 0),
            **jy_urls,
        }

    vid_urls = build_asset_urls(final_mp4)
    c1146_urls = build_asset_urls(cover_1146_path)
    c1280_urls = build_asset_urls(cover_1280_path)
    srt_urls = build_asset_urls(srt_path)
    bcc_urls = build_asset_urls(bcc_path)
    layouts_used = sorted({str(s["layout_type"]) for s in synthesized_segs})

    bilibili_payload: dict[str, Any] = {
        "campaign_id": int(campaign_id),
        "video_project_id": video_project_id,
        "title": bili_title,
        "depth_mode": "deep_essay" if is_deep else "standard",
        "aspect_ratio": "16:9",
        "width": int(probed.get("width") or BILI_W),
        "height": int(probed.get("height") or BILI_H),
        "video_codec": str(probed.get("video_codec") or "h264"),
        "audio_codec": str(probed.get("audio_codec") or "aac"),
        "duration_sec": real_mp4_dur,
        "chapter_count": len(chapters_list),
        "segment_count": len(synthesized_segs),
        "hosts": [
            {"name": "阿泽", "role": "主讲UP主", "voice": LEAD_VOICE},
            {"name": "知夏", "role": "观众嘴替追问搭档", "voice": COHOST_VOICE},
        ],
        "persistent_top_chapter_nav": True,
        "layouts_used": layouts_used,
        "video_url": vid_urls["url"],
        "video_storage_url": vid_urls["storage_url"],
        "video_path": vid_urls["path"],
        "covers": {
            "official_1146x717": {**c1146_urls, "width": 1146, "height": 717, "aspect_ratio": "16:9"},
            "hd_1280x720": {**c1280_urls, "width": 1280, "height": 720, "aspect_ratio": "16:9"},
        },
        "cover_url": c1146_urls["url"],
        "cover_storage_url": c1146_urls["storage_url"],
        "cover_path": c1146_urls["path"],
        "cover_1280x720_url": c1280_urls["url"],
        "chapters": chapters_list,
        "chapter_timeline_lines": timeline_lines,
        "chapter_timeline_text": chapter_timeline_text,
        "description": description_with_chapters,
        "description_with_chapters": description_with_chapters,
        "tid": 231,
        "tags": bili_tags,
        "bcc_url": bcc_urls["url"],
        "bcc_storage_url": bcc_urls["storage_url"],
        "bcc_path": bcc_urls["path"],
        "bcc_cue_count": len(bcc_json["body"]),
        "srt_url": srt_urls["url"],
        "srt_storage_url": srt_urls["storage_url"],
        "srt_path": srt_urls["path"],
        "segments": [
            {
                "segment_index": s["segment_index"],
                "chapter_index": s["chapter_index"],
                "chapter_title": s["chapter_title"],
                "speaker": s["speaker"],
                "voice": s["voice"],
                "layout_type": s["layout_type"],
                "narration": s["narration"],
                "start_sec": s["start_sec"],
                "end_sec": s["end_sec"],
                "duration_sec": s["duration_sec"],
            }
            for s in synthesized_segs
        ],
        "jianying": jianying_info,
        "jianying_zip_url": jianying_info.get("url", ""),
        "jianying_zip_storage_url": jianying_info.get("storage_url", ""),
        "jianying_zip_path": jianying_info.get("path", ""),
        "generated_at": now,
    }

    new_status = "completed" if (camp["stages_ready"]["wechat"] and camp["stages_ready"]["douyin"]) else "bilibili_ready"
    updated_camp = update_trinity_campaign(
        int(campaign_id),
        bilibili=bilibili_payload,
        status=new_status,
    )
    return {
        **bilibili_payload,
        "bilibili": bilibili_payload,
        "campaign": updated_camp,
    }
