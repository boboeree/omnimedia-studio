"""Flagship Douyin 9:16 Short Video Engine: 0-2.8s Explosive Hook Card + 8 Dynamic Motion Shots + Strict Safe-Zone (Right 14% / Bottom 20% Clear, y=66% <=11-char Keyword-Highlighted Subtitles) + Ducked BGM/Whoosh + 1080x1440 Cover + 9:16 JianYing .zip."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import logging
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from packages.core.config import ASSETS_DIR, COVERS_DIR, STORAGE_DIR, resolve_cjk_font
from packages.core.database import rows_to_dicts, utc_now
from packages.core.media_probe import probe_media
from packages.jianying_exporter.facade import export_jianying_draft
from packages.video_engine.facade import (
    generate_bgm_wav,
    generate_whoosh_sfx,
    mix_voice_bgm_sfx,
    synthesize_text_to_audio,
)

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

CANVAS_W = 720
CANVAS_H = 1280
SAFE_RIGHT_CLEAR_PCT = 0.14
SAFE_RIGHT_CLEAR_PX = 101  # x in [619, 720] strictly clear
SAFE_MAX_X = CANVAS_W - SAFE_RIGHT_CLEAR_PX - 9  # 610px hard right text limit
SAFE_MIN_X = 28
SAFE_BOTTOM_CLEAR_PCT = 0.20
SAFE_BOTTOM_CLEAR_PX = 256  # y in [1024, 1280] strictly clear
SAFE_MAX_Y = CANVAS_H - SAFE_BOTTOM_CLEAR_PX - 16  # 1008px hard bottom text limit
SUBTITLE_Y_PCT = 0.66
SUBTITLE_Y_PX = int(round(CANVAS_H * SUBTITLE_Y_PCT))  # 845px

_HIGHLIGHT_TOKEN_RE = re.compile(
    r"(\d+(?:\.\d+)?(?:%|倍|小时|分钟|秒|天|步|个|条|万|元|成|x|X)?"
    r"|[一二三四五六七八九十两百千万]+(?:步|倍|个|天|成|条|秒|小时)"
    r"|SOP|AI|真相|反常识|踩坑|避坑|暴击|核心|红线|账单|复利|破局|翻倍|省下|关键|干货|搬运|差异化|评论区|别再|立省|死穴|实测)"
)
_NUM_TOKEN_RE = re.compile(
    r"^(?:\d+(?:\.\d+)?(?:%|倍|小时|分钟|秒|天|步|个|条|万|元|成|x|X)?|[一二三四五六七八九十两百千万]+(?:步|倍|个|天|成|条|秒|小时))$"
)


def _load_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        fp = resolve_cjk_font(prefer_serif=prefer_serif)
        if fp and Path(fp).is_file():
            return ImageFont.truetype(fp, size=size)
    except Exception:
        pass
    return ImageFont.load_default()


def _text_w(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> float:
    bbox = draw.textbbox((0, 0), text, font=font)
    return float(bbox[2] - bbox[0])


def _wrap_safe(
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
        if _text_w(draw, cand, font) <= max_width or not cur:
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
        while last and _text_w(draw, last + "…", font) > max_width:
            last = last[:-1]
        lines[-1] = (last + "…") if last else "…"
    return lines


def split_douyin_safe_clauses(text: str, max_chars: int = 11) -> list[str]:
    """Split Mandarin narration into punchy clauses strictly <= `max_chars` characters per line."""
    cleaned = re.sub(r"\s+", "", (text or "").strip())
    if not cleaned:
        return []

    raw_parts = [
        p.strip("，,。！？!?；;：:、 ")
        for p in re.split(r"[，,。！？!?；;：:、]+", cleaned)
        if p.strip("，,。！？!?；;：:、 ")
    ]

    lines: list[str] = []
    for part in raw_parts:
        rem = part
        while len(rem) > max_chars:
            # Prefer keeping ASCII/number tokens intact near the split boundary
            cut = max_chars
            if cut < len(rem) and rem[cut - 1].isascii() and rem[cut].isascii():
                back = cut - 1
                while back >= 4 and rem[back - 1].isascii():
                    back -= 1
                if back >= 4:
                    cut = back
            # Avoid leaving a 1-char orphan at the end
            if len(rem) - cut == 1 and cut >= 6:
                cut -= 1
            chunk = rem[:cut].strip()
            if chunk:
                lines.append(chunk[:max_chars])
            rem = rem[cut:].strip()
        if rem:
            lines.append(rem[:max_chars])
    return [ln for ln in lines if ln]


def _discover_local_broll_videos() -> list[Path]:
    """Collect real motion B-Roll video clips from `broll_library`, `media_assets`, and `storage/broll`."""
    found: list[Path] = []
    seen: set[str] = set()

    def _add(cand: str | Path) -> None:
        if not cand:
            return
        p = Path(cand)
        if p.is_file() and p.suffix.lower() in (".mp4", ".mov", ".webm", ".mkv") and p.stat().st_size > 10_000:
            key = str(p.resolve())
            if key not in seen:
                seen.add(key)
                found.append(p)

    try:
        with db_cursor() as cur:
            tables = {
                str(r[0])
                for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            }
            if "broll_library" in tables:
                rows = cur.execute(
                    "SELECT local_path FROM broll_library ORDER BY id DESC LIMIT 12"
                ).fetchall()
                for r in rows:
                    _add(str(r[0] or ""))
            if "media_assets" in tables:
                rows = cur.execute(
                    "SELECT file_path FROM media_assets ORDER BY watermark_removed DESC, id DESC LIMIT 12"
                ).fetchall()
                for r in rows_to_dicts(rows):
                    _add(str(r.get("file_path") or ""))
    except Exception:
        pass

    for folder in (STORAGE_DIR / "broll", ASSETS_DIR):
        if folder.is_dir():
            for mp4 in sorted(folder.glob("*.mp4")):
                _add(mp4)

    return found


def _ensure_procedural_motion_broll(out_path: Path, duration_sec: float = 6.0) -> Path:
    """Synthesize a crisp dynamic procedural tech-grid motion B-Roll MP4 if no local B-Roll exists."""
    if out_path.is_file() and out_path.stat().st_size > 10_000:
        return out_path
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg,
        "-y",
        "-f",
        "lavfi",
        "-i",
        f"color=c=#121826:s=720x1280:r=25:d={duration_sec:.2f}",
        "-vf",
        (
            "drawgrid=w=72:h=72:t=1:c=#1E293B@0.75,"
            "drawbox=x='mod(t*110,720)-120':y=240:w=160:h=6:color=#E34D1C@0.75:t=fill,"
            "drawbox=x='720-mod(t*95,720)':y=520:w=180:h=6:color=#FFB800@0.65:t=fill,"
            "format=yuv420p"
        ),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-an",
        str(out_path),
    ]
    subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    return out_path


def _render_top_topic_pill_png(topic_tag: str, shot_badge: str, out_path: Path) -> Path:
    """Render transparent 720x1280 top-left topic pill keeping right 14% & bottom 20% clear."""
    img = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    font = _load_font(22)
    label = f"{shot_badge} · {topic_tag[:12]}"
    tw = int(_text_w(draw, label, font))
    pill_w = min(SAFE_MAX_X - SAFE_MIN_X, tw + 52)
    x0, y0 = SAFE_MIN_X, 86
    x1, y1 = x0 + pill_w, y0 + 44

    draw.rounded_rectangle([(x0, y0), (x1, y1)], radius=22, fill=(15, 18, 25, 205), outline=(255, 90, 44, 190), width=2)
    draw.ellipse([(x0 + 14, y0 + 15), (x0 + 26, y0 + 27)], fill=(255, 90, 44, 255))
    draw.text((x0 + 34, y0 + 8), label, fill=(248, 250, 252, 255), font=font)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _tokenize_subtitle_highlights(line: str) -> tuple[list[tuple[str, str]], list[str]]:
    """Split a <=11-char subtitle line into `(segment, kind)` where kind in {'number', 'power', 'normal'}."""
    parts = _HIGHLIGHT_TOKEN_RE.split(line)
    segments: list[tuple[str, str]] = []
    highlighted_words: list[str] = []
    for idx, part in enumerate(parts):
        if not part:
            continue
        if idx % 2 == 1:
            if _NUM_TOKEN_RE.match(part):
                segments.append((part, "number"))
            else:
                segments.append((part, "power"))
            highlighted_words.append(part)
        else:
            segments.append((part, "normal"))
    return segments, highlighted_words


def _render_keyword_subtitle_png(line: str, out_path: Path) -> dict[str, Any]:
    """Render 720x1280 RGBA subtitle overlay at y=66% (845px), strictly left of right 14% rail (x <= 610)."""
    img = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    safe_span = SAFE_MAX_X - SAFE_MIN_X  # 582px
    font_size = 44
    font = _load_font(font_size)
    while font_size > 30 and (_text_w(draw, line, font) + 36) > safe_span:
        font_size -= 2
        font = _load_font(font_size)

    segments, highlighted = _tokenize_subtitle_highlights(line)
    seg_widths = [_text_w(draw, seg_txt, font) for seg_txt, _ in segments]
    total_w = sum(seg_widths)

    safe_center_x = (SAFE_MIN_X + SAFE_MAX_X) // 2  # 319px (shifted left of right icon rail!)
    start_x = max(SAFE_MIN_X + 12, int(round(safe_center_x - total_w / 2)))
    if start_x + total_w > SAFE_MAX_X - 12:
        start_x = max(SAFE_MIN_X + 6, int(SAFE_MAX_X - 12 - total_w))

    bbox_sample = draw.textbbox((0, 0), line, font=font)
    text_h = max(36, int(bbox_sample[3] - bbox_sample[1]))
    start_y = SUBTITLE_Y_PX - text_h // 2

    pad_x, pad_y = 18, 12
    bg_x0 = max(SAFE_MIN_X, int(start_x - pad_x))
    bg_x1 = min(SAFE_MAX_X, int(start_x + total_w + pad_x))
    bg_y0 = start_y - pad_y + 4
    bg_y1 = min(SAFE_MAX_Y, start_y + text_h + pad_y + 8)

    draw.rounded_rectangle(
        [(bg_x0, bg_y0), (bg_x1, bg_y1)],
        radius=14,
        fill=(14, 17, 23, 172),
        outline=(255, 255, 255, 38),
        width=1,
    )

    color_map = {
        "normal": (255, 255, 255, 255),
        "number": (255, 184, 0, 255),    # #FFB800 vibrant amber-gold
        "power": (255, 90, 44, 255),     # #FF5A2C punchy vermilion
    }
    stroke_fill = (17, 19, 24, 255)      # #111318 4px stroke

    cursor_x = float(start_x)
    for (seg_txt, kind), seg_w in zip(segments, seg_widths):
        # Soft drop shadow
        draw.text(
            (int(round(cursor_x)) + 2, start_y + 3),
            seg_txt,
            font=font,
            fill=(0, 0, 0, 200),
        )
        # Stroked high-contrast glyph
        draw.text(
            (int(round(cursor_x)), start_y),
            seg_txt,
            font=font,
            fill=color_map[kind],
            stroke_width=4,
            stroke_fill=stroke_fill,
        )
        cursor_x += seg_w

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return {
        "path": str(out_path),
        "text": line,
        "char_count": len(line),
        "highlighted_keywords": highlighted,
        "bbox": [bg_x0, bg_y0, bg_x1, bg_y1],
        "safe_zone_ok": bg_x1 <= (CANVAS_W - SAFE_RIGHT_CLEAR_PX) and bg_y1 <= (CANVAS_H - SAFE_BOTTOM_CLEAR_PX),
    }


def _render_douyin_shot_card(
    *,
    kind: str,
    shot_no: int,
    headline: str,
    sub_headline: str,
    badge: str,
    metrics: list[dict[str, Any]],
    sop_steps: list[dict[str, Any]],
    out_path: Path,
) -> Path:
    """Render safe-zone-aware 720x1280 vertical storyboard cards (strictly keeping x <= 604, y <= 765)."""
    img = Image.new("RGB", (CANVAS_W, CANVAS_H), (15, 18, 25))
    draw = ImageDraw.Draw(img)

    # Atmospheric vertical gradient + subtle editorial grid
    top_c = (28, 16, 18) if kind == "hook_poster" else (15, 20, 30)
    bot_c = (16, 19, 27) if kind == "hook_poster" else (24, 30, 44)
    for y in range(CANVAS_H):
        t = y / max(1, CANVAS_H - 1)
        r = int(top_c[0] + (bot_c[0] - top_c[0]) * t)
        g = int(top_c[1] + (bot_c[1] - top_c[1]) * t)
        b = int(top_c[2] + (bot_c[2] - top_c[2]) * t)
        draw.line([(0, y), (CANVAS_W, y)], fill=(r, g, b))

    for gx in range(0, CANVAS_W, 60):
        draw.line([(gx, 0), (gx, CANVAS_H)], fill=(28, 34, 48), width=1)
    for gy in range(0, CANVAS_H, 64):
        draw.line([(0, gy), (CANVAS_W, gy)], fill=(28, 34, 48), width=1)

    safe_left = 34
    safe_right = 598  # Well left of 619px right icon rail!
    safe_w = safe_right - safe_left

    if kind == "hook_poster":
        # Explosive 0-2.8s Golden Hook Poster Card
        draw.rounded_rectangle(
            [(safe_left, 168), (safe_right, 742)],
            radius=22,
            fill=(24, 22, 30),
            outline=(255, 90, 44),
            width=3,
        )
        f_tag = _load_font(24)
        draw.rounded_rectangle([(safe_left + 24, 198), (safe_left + 286, 246)], radius=10, fill=(255, 90, 44))
        draw.text((safe_left + 38, 206), badge[:11] or "黄金3秒核心真相", fill=(255, 255, 255), font=f_tag)

        f_big = _load_font(50)
        h_lines = _wrap_safe(draw, headline, f_big, safe_w - 52, max_lines=3)
        hy = 278
        for idx, ln in enumerate(h_lines):
            color = (255, 184, 0) if idx == len(h_lines) - 1 else (255, 255, 255)
            draw.text((safe_left + 26, hy), ln, fill=color, font=f_big)
            hy += 68

        draw.line([(safe_left + 26, 520), (safe_right - 26, 520)], fill=(72, 64, 78), width=2)
        f_sub = _load_font(27)
        s_lines = _wrap_safe(draw, sub_headline, f_sub, safe_w - 52, max_lines=3)
        sy = 546
        for sln in s_lines:
            draw.text((safe_left + 26, sy), sln, fill=(226, 232, 240), font=f_sub)
            sy += 40

    elif kind == "data_comparison_card":
        # Vertical 9:16 Data Comparison Card
        draw.rounded_rectangle(
            [(safe_left, 162), (safe_right, 756)],
            radius=20,
            fill=(22, 27, 38),
            outline=(64, 78, 104),
            width=2,
        )
        f_head = _load_font(31)
        draw.text((safe_left + 22, 186), headline[:16], fill=(255, 255, 255), font=f_head)
        f_meta = _load_font(19)
        draw.text((safe_left + 22, 230), "灰色：传统搬运流  ｜  琥珀橙：一源三端证据流", fill=(164, 176, 198), font=f_meta)

        cy = 278
        f_lbl = _load_font(22)
        f_num = _load_font(23)
        for item in (metrics or [])[:3]:
            lbl = str(item.get("label") or "核心指标")[:14]
            va = float(item.get("value_a") or 10)
            vb = float(item.get("value_b") or 30)
            delta = str(item.get("delta") or "+2.5x")
            unit = str(item.get("unit") or "")
            hi = max(va, vb, 1.0)

            draw.rounded_rectangle([(safe_left + 18, cy), (safe_right - 18, cy + 138)], radius=14, fill=(30, 37, 52))
            draw.text((safe_left + 32, cy + 12), lbl, fill=(241, 245, 249), font=f_lbl)
            # Delta pill
            dw = int(_text_w(draw, delta, f_num)) + 22
            draw.rounded_rectangle([(safe_right - 34 - dw, cy + 10), (safe_right - 34, cy + 44)], radius=8, fill=(255, 90, 44))
            draw.text((safe_right - 23 - dw, cy + 14), delta, fill=(255, 255, 255), font=f_num)

            bar_max_w = safe_w - 190
            wa = max(24, int(bar_max_w * (va / hi)))
            wb = max(24, int(bar_max_w * (vb / hi)))
            draw.rounded_rectangle([(safe_left + 32, cy + 58), (safe_left + 32 + wa, cy + 82)], radius=6, fill=(100, 116, 139))
            draw.text((safe_left + 42 + wa, cy + 56), f"{va}{unit}", fill=(168, 179, 196), font=f_meta)

            draw.rounded_rectangle([(safe_left + 32, cy + 96), (safe_left + 32 + wb, cy + 120)], radius=6, fill=(255, 184, 0))
            draw.text((safe_left + 42 + wb, cy + 94), f"{vb}{unit}", fill=(255, 184, 0), font=f_meta)
            cy += 152

    elif kind == "action_sop_card":
        # Vertical 9:16 4-Step Actionable SOP Card
        draw.rounded_rectangle(
            [(safe_left, 162), (safe_right, 756)],
            radius=20,
            fill=(20, 28, 36),
            outline=(45, 180, 125),
            width=2,
        )
        f_head = _load_font(31)
        draw.text((safe_left + 22, 184), headline[:16], fill=(255, 255, 255), font=f_head)

        sy = 242
        f_step = _load_font(23)
        f_desc = _load_font(19)
        for idx, st in enumerate((sop_steps or [])[:4], start=1):
            draw.rounded_rectangle([(safe_left + 18, sy), (safe_right - 18, sy + 114)], radius=12, fill=(29, 39, 51))
            draw.rounded_rectangle([(safe_left + 30, sy + 14), (safe_left + 88, sy + 48)], radius=8, fill=(227, 77, 28))
            draw.text((safe_left + 41, sy + 18), f"0{idx}", fill=(255, 255, 255), font=f_step)
            draw.text((safe_left + 102, sy + 16), str(st.get("title") or "")[:14], fill=(255, 184, 0), font=f_step)
            d_lines = _wrap_safe(draw, str(st.get("detail") or ""), f_desc, safe_w - 72, max_lines=2)
            dy = sy + 56
            for dln in d_lines:
                draw.text((safe_left + 32, dy), dln, fill=(214, 224, 238), font=f_desc)
                dy += 25
            sy += 124

    else:
        # Contrast Insight Card or Comment-Hook Outro Card
        accent_rgb = (255, 184, 0) if kind == "comment_hook_outro" else (227, 77, 28)
        draw.rounded_rectangle(
            [(safe_left, 184), (safe_right, 728)],
            radius=22,
            fill=(23, 28, 40),
            outline=accent_rgb,
            width=2,
        )
        f_badge = _load_font(22)
        bw = int(_text_w(draw, badge[:12], f_badge)) + 32
        draw.rounded_rectangle([(safe_left + 24, 214), (safe_left + 24 + bw, 256)], radius=9, fill=accent_rgb)
        badge_ink = (17, 19, 24) if kind == "comment_hook_outro" else (255, 255, 255)
        draw.text((safe_left + 40, 221), badge[:12], fill=badge_ink, font=f_badge)

        f_title = _load_font(40)
        t_lines = _wrap_safe(draw, headline, f_title, safe_w - 52, max_lines=3)
        ty = 290
        for tln in t_lines:
            draw.text((safe_left + 26, ty), tln, fill=(255, 255, 255), font=f_title)
            ty += 56

        f_body = _load_font(25)
        b_lines = _wrap_safe(draw, sub_headline, f_body, safe_w - 52, max_lines=4)
        by = 492
        for bln in b_lines:
            draw.text((safe_left + 26, by), bln, fill=(196, 207, 224), font=f_body)
            by += 38

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_broll_callout_overlay_png(headline: str, sub_line: str, out_path: Path) -> Path:
    """Render safe-zone translucent upper-middle callout card over real motion B-Roll video shots."""
    img = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    x0, y0, x1, y1 = 34, 168, 594, 356
    draw.rounded_rectangle(
        [(x0, y0), (x1, y1)],
        radius=18,
        fill=(14, 18, 26, 182),
        outline=(255, 184, 0, 190),
        width=2,
    )
    f_h = _load_font(32)
    f_s = _load_font(22)
    h_lines = _wrap_safe(draw, headline, f_h, x1 - x0 - 40, max_lines=2)
    hy = y0 + 22
    for ln in h_lines:
        draw.text((x0 + 20, hy), ln, fill=(255, 255, 255, 255), font=f_h)
        hy += 42
    s_lines = _wrap_safe(draw, sub_line, f_s, x1 - x0 - 40, max_lines=1)
    if s_lines:
        draw.text((x0 + 20, y1 - 44), s_lines[0], fill=(255, 184, 0, 255), font=f_s)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")
    return out_path


def _render_douyin_cover_1080x1440(
    *,
    topic: str,
    hook_title: str,
    metric_badge: str,
    out_path: Path,
) -> Path:
    """Render high-CTR 1080x1440 (3:4) Douyin profile-grid & feed cover."""
    w, h = 1080, 1440
    img = Image.new("RGB", (w, h), (16, 19, 27))
    draw = ImageDraw.Draw(img)

    for y in range(h):
        t = y / max(1, h - 1)
        draw.line(
            [(0, y), (w, y)],
            fill=(int(26 - 10 * t), int(18 + 10 * t), int(24 + 18 * t)),
        )
    for gx in range(0, w, 90):
        draw.line([(gx, 0), (gx, h)], fill=(32, 38, 52), width=1)
    for gy in range(0, h, 90):
        draw.line([(0, gy), (w, gy)], fill=(32, 38, 52), width=1)

    draw.rounded_rectangle([(56, 130), (w - 56, h - 130)], radius=34, fill=(22, 26, 37), outline=(255, 90, 44), width=5)

    f_pill = _load_font(40)
    pill_txt = f"🔥 {metric_badge[:14]}"
    pw = int(_text_w(draw, pill_txt, f_pill)) + 64
    draw.rounded_rectangle([(104, 196), (104 + pw, 276)], radius=18, fill=(255, 90, 44))
    draw.text((136, 211), pill_txt, fill=(255, 255, 255), font=f_pill)

    f_main = _load_font(84)
    main_lines = _wrap_safe(draw, hook_title, f_main, w - 220, max_lines=4)
    my = 340
    for idx, mln in enumerate(main_lines):
        c = (255, 184, 0) if idx == len(main_lines) - 1 else (255, 255, 255)
        draw.text((106, my), mln, fill=c, font=f_main, stroke_width=3, stroke_fill=(12, 14, 20))
        my += 116

    draw.line([(106, 940), (w - 106, 940)], fill=(70, 82, 106), width=3)
    f_sub = _load_font(44)
    sub_lines = _wrap_safe(draw, f"一源三端实测拆解：{topic[:20]}", f_sub, w - 220, max_lines=2)
    sy = 988
    for sln in sub_lines:
        draw.text((106, sy), sln, fill=(208, 218, 234), font=f_sub)
        sy += 64

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG", optimize=True)
    return out_path


def _render_single_shot_mp4(
    *,
    shot: dict[str, Any],
    pill_png: Path,
    extra_overlay_png: Path | None,
    cue_overlays: list[dict[str, Any]],
    out_clip: Path,
) -> Path:
    """Single-pass FFmpeg composition for one 720x1280 shot (motion B-Roll or Ken-Burns card + safe-zone overlays)."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    dur = max(1.8, float(shot["duration_sec"]))
    fps = 25
    frames = max(25, int(round(dur * fps)))

    cmd: list[str] = [ffmpeg, "-y"]
    is_video_broll = bool(shot.get("broll_video_path") and Path(shot["broll_video_path"]).is_file())

    if is_video_broll:
        offset = float(shot.get("broll_offset_sec") or 0.0)
        cmd.extend(["-stream_loop", "-1", "-ss", f"{offset:.2f}", "-i", str(shot["broll_video_path"])])
        base_chain = (
            f"[0:v]split=2[bg][fg];"
            f"[bg]scale={CANVAS_W}:{CANVAS_H}:force_original_aspect_ratio=increase,"
            f"crop={CANVAS_W}:{CANVAS_H},boxblur=22:5,eq=brightness=-0.16[bgb];"
            f"[fg]scale={CANVAS_W}:{CANVAS_H}:force_original_aspect_ratio=decrease[fgb];"
            f"[bgb][fgb]overlay=(W-w)/2:(H-h)/2,eq=contrast=1.06:brightness=-0.05,"
            f"setsar=1,format=yuv420p[vbase0]"
        )
    else:
        cmd.extend(["-loop", "1", "-i", str(shot["card_path"])])
        mode = int(shot["shot_index"]) % 4
        up_w, up_h = CANVAS_W * 2, CANVAS_H * 2
        if int(shot["shot_index"]) == 0:
            # Fast explosive hook zoom punch
            z_expr = "min(zoom+0.0022,1.10)"
            x_expr = "iw/2-(iw/zoom/2)"
            y_expr = "ih/2-(ih/zoom/2)"
        elif mode == 1:
            z_expr = "if(lte(zoom,1.0),1.07,max(1.0,zoom-0.0009))"
            x_expr = "iw/2-(iw/zoom/2)"
            y_expr = "ih/2-(ih/zoom/2)"
        elif mode == 2:
            z_expr = "1.05"
            x_expr = f"(iw-iw/zoom)*on/{frames}"
            y_expr = "ih/2-(ih/zoom/2)"
        else:
            z_expr = "1.05"
            x_expr = "iw/2-(iw/zoom/2)"
            y_expr = f"(ih-ih/zoom)*on/{frames}"
        base_chain = (
            f"[0:v]scale={up_w}:{up_h}:force_original_aspect_ratio=increase,crop={up_w}:{up_h},"
            f"zoompan=z='{z_expr}':x='{x_expr}':y='{y_expr}':d={frames}:s={CANVAS_W}x{CANVAS_H}:fps={fps},"
            f"setsar=1,format=yuv420p[vbase0]"
        )

    filter_parts: list[str] = [base_chain]
    prev_lbl = "vbase0"
    input_idx = 1

    # Always overlay top-left topic pill
    cmd.extend(["-i", str(pill_png)])
    filter_parts.append(f"[{prev_lbl}][{input_idx}:v]overlay=0:0[vov{input_idx}]")
    prev_lbl = f"vov{input_idx}"
    input_idx += 1

    if extra_overlay_png and extra_overlay_png.is_file():
        cmd.extend(["-i", str(extra_overlay_png)])
        filter_parts.append(f"[{prev_lbl}][{input_idx}:v]overlay=0:0[vov{input_idx}]")
        prev_lbl = f"vov{input_idx}"
        input_idx += 1

    for cue in cue_overlays:
        cmd.extend(["-i", str(cue["png_path"])])
        rel_st = max(0.0, float(cue["rel_start"]))
        rel_et = max(rel_st + 0.10, float(cue["rel_end"]))
        filter_parts.append(
            f"[{prev_lbl}][{input_idx}:v]overlay=0:0:enable='between(t,{rel_st:.3f},{rel_et:.3f})'[vov{input_idx}]"
        )
        prev_lbl = f"vov{input_idx}"
        input_idx += 1

    out_clip.parent.mkdir(parents=True, exist_ok=True)
    cmd.extend(
        [
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            f"[{prev_lbl}]",
            "-t",
            f"{dur:.3f}",
            "-r",
            str(fps),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-profile:v",
            "high",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-video_track_timescale",
            "12800",
            "-an",
            str(out_clip),
        ]
    )
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=90, check=False)
    if res.returncode != 0 or not out_clip.is_file() or out_clip.stat().st_size < 1024:
        raise RuntimeError(f"Douyin shot #{shot['shot_index']} FFmpeg render failed: {res.stderr[-320:]}")
    return out_clip


def _format_srt_ts(sec: float) -> str:
    ms_total = max(0, int(round(sec * 1000)))
    h, rem = divmod(ms_total, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _write_srt(cues: list[dict[str, Any]], srt_path: Path) -> Path:
    blocks: list[str] = []
    for idx, c in enumerate(cues, start=1):
        blocks.append(
            f"{idx}\n{_format_srt_ts(float(c['start_sec']))} --> {_format_srt_ts(float(c['end_sec']))}\n{c['text']}"
        )
    srt_path.parent.mkdir(parents=True, exist_ok=True)
    srt_path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    return srt_path


def _concat_files(paths: list[Path], out_path: Path, is_audio: bool = False) -> Path:
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    list_txt = out_path.parent / f"concat_{'aud' if is_audio else 'vid'}.txt"
    list_txt.write_text(
        "\n".join(f"file '{str(p.resolve()).replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'" for p in paths),
        encoding="utf-8",
    )
    if is_audio:
        cmd = [
            ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(list_txt),
            "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "160k", str(out_path),
        ]
        subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
        return out_path

    cmd_copy = [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(list_txt), "-c", "copy", str(out_path)]
    r1 = subprocess.run(cmd_copy, capture_output=True, text=True, timeout=90, check=False)
    if r1.returncode == 0 and out_path.is_file() and out_path.stat().st_size > 2048:
        return out_path

    cmd_re = [
        ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(list_txt),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-an", str(out_path),
    ]
    subprocess.run(cmd_re, capture_output=True, text=True, timeout=120, check=False)
    return out_path


def generate_douyin_masterpiece(
    campaign_id: int,
    voice: str = "zh-CN-YunxiNeural",
    target_duration_sec: int = 42,
    export_jianying: bool = True,
) -> dict[str, Any]:
    """Generate polished Douyin 9:16 short video (0-2.8s Hook + 8 dynamic shots + safe-zone highlighted subtitles + JianYing .zip)."""
    camp = get_trinity_campaign(int(campaign_id))
    if not camp:
        raise LookupError(f"未找到一源三端战役 #{campaign_id}")

    topic = str(camp.get("title") or "AI时代一人自媒体如何靠差异化破局").strip()
    short_topic = re.sub(r"\s+", "", topic)[:12] or "自媒体破局"
    evidence = dict(camp.get("evidence") or {})
    metrics = list(evidence.get("comparison_metrics") or [])
    raw_sop = list(evidence.get("sop_step_dicts") or evidence.get("sop_steps") or [])
    sop_steps = [
        s if isinstance(s, dict) else {"step_no": f"{i:02d}", "title": str(s).split("：", 1)[0], "detail": str(s).split("：", 1)[-1]}
        for i, s in enumerate(raw_sop, start=1)
    ]
    pitfalls = list(evidence.get("pitfalls") or [])
    angle_name = str(evidence.get("angle_name") or "真实算账实测")

    m0 = metrics[0] if len(metrics) > 0 else {"label": "交付耗时", "value_a": 7.5, "value_b": 1.6, "delta": "-78%", "unit": "小时"}
    m1 = metrics[1] if len(metrics) > 1 else {"label": "深度完读率", "value_a": 18.5, "value_b": 49.2, "delta": "+2.6x", "unit": "%"}

    ts_tag = int(time.time())
    work_dir = TRINITY_RENDERS_DIR / f"douyin_c{int(campaign_id)}_{ts_tag}"
    audio_dir = work_dir / "audio"
    cards_dir = work_dir / "cards"
    ov_dir = work_dir / "overlays"
    clips_dir = work_dir / "clips"
    for d in (audio_dir, cards_dir, ov_dir, clips_dir):
        d.mkdir(parents=True, exist_ok=True)

    broll_pool = _discover_local_broll_videos()
    if not broll_pool:
        broll_pool = [_ensure_procedural_motion_broll(work_dir / "procedural_broll.mp4", duration_sec=6.5)]

    # 1. Build 8-shot fast-paced Douyin storyboard (~40-44s total, Shot 0 = 0-2.8s Golden Hook!)
    raw_shots: list[dict[str, Any]] = [
        {
            "shot_index": 0,
            "kind": "hook_poster",
            "badge": "黄金3秒暴击钩子",
            "title": f"别再盲追{short_topic}了！90%踩错坑",
            "sub_headline": f"实测耗时{m0['delta']} · 完读翻2.6倍真账单",
            "narration": f"别再熬夜洗稿做{short_topic[:6]}了，九成跟风号活不过三个月。",
            "target_max_dur": 2.8,
            "speed": 1.18,
        },
        {
            "shot_index": 1,
            "kind": "motion_broll",
            "badge": "01 · 刺破无效勤奋",
            "title": "通稿搬运 = 零粉丝信任沉淀",
            "sub_headline": "工具门槛归零后，同质化内容在算法眼里全是噪音",
            "narration": "工具普及后，纯搬运通稿毫无壁垒，发十条水视频不如算透一笔真账。",
            "broll_video_path": str(broll_pool[0 % len(broll_pool)]),
            "broll_offset_sec": 0.2,
            "speed": 1.08,
        },
        {
            "shot_index": 2,
            "kind": "contrast_card",
            "badge": f"02 · {angle_name[:6]}",
            "title": "真正值钱的是独家切角与一手证据",
            "sub_headline": "先拆爆款评论区高频争议，反选切角再动笔",
            "narration": f"高手都先扒评论区真实槽点，用{angle_name[:6]}直接切中同行盲区。",
            "speed": 1.08,
        },
        {
            "shot_index": 3,
            "kind": "data_comparison_card",
            "badge": "03 · 硬核账单实测",
            "title": "传统跟风流 vs 证据驱动流",
            "sub_headline": "五维后台真实留存与耗时对照",
            "narration": f"看实测账单：交付耗时降了{m0['delta']}，深度完读率直接冲上百分之四十九。",
            "speed": 1.06,
        },
        {
            "shot_index": 4,
            "kind": "motion_broll",
            "badge": "04 · 三端版式物理",
            "title": "拒绝一套文案硬塞三个平台",
            "sub_headline": "公众号静读深拆 · 抖音快切高亮 · B站分章节分屏",
            "narration": "一源三端绝不是复制粘贴三次，而是同一份证据按平台物理原生重排。",
            "broll_video_path": str(broll_pool[1 % len(broll_pool)]),
            "broll_offset_sec": 1.2,
            "speed": 1.08,
        },
        {
            "shot_index": 5,
            "kind": "action_sop_card",
            "badge": "05 · 四步可复制SOP",
            "title": "一人团队今晚就能抄的4步SOP",
            "sub_headline": "拆基因 -> 攒账单 -> 三端重排 -> 剪映精修",
            "narration": "记住四步SOP：先拆爆款基因，二建数据账本，三端原生出片，四导剪映精修。",
            "speed": 1.08,
        },
        {
            "shot_index": 6,
            "kind": "motion_broll",
            "badge": "06 · 头号避坑红线",
            "title": sanitize_anti_cliche(str((pitfalls[0] if pitfalls else {}).get("title") or "戒掉AI套话与字幕遮挡"))[:18],
            "sub_headline": "严守抖音UI安全区净空，删掉全部空洞连接套话",
            "narration": "避开两个死穴：删光假大空AI套话，字幕严守黄金安全区绝不撞图标。",
            "broll_video_path": str(broll_pool[2 % len(broll_pool)]),
            "broll_offset_sec": 2.0,
            "speed": 1.08,
        },
        {
            "shot_index": 7,
            "kind": "comment_hook_outro",
            "badge": "07 · 评论区领拆解表",
            "title": "你做号最卡哪一步？",
            "sub_headline": "评论区扣【SOP】一起拆解你的赛道真账本",
            "narration": "你现在做号最卡哪一步？评论区扣SOP，我们拿真实数据一条条拆。",
            "speed": 1.06,
        },
    ]

    # Scale pacing gently if caller requested longer target_duration_sec
    min_per_shot = max(3.6, float(target_duration_sec or 42) / max(1, len(raw_shots)) * 0.86)

    # 2. Parallel TTS synthesis across all 8 shots
    def _synth_one(sh: dict[str, Any]) -> dict[str, Any]:
        idx = int(sh["shot_index"])
        out_mp3 = audio_dir / f"shot_{idx:02d}_vo.mp3"
        clean_nar = sanitize_anti_cliche(sh["narration"])
        res = synthesize_text_to_audio(
            text=clean_nar,
            out_path=out_mp3,
            voice=voice,
            speed=float(sh.get("speed") or 1.08),
            provider="auto",
        )
        measured = float(res["duration_sec"])
        if idx == 0:
            # Shot 0 hook card stays punchy (~2.5-3.2s; trim/cap audio or pad cleanly)
            dur = round(max(2.4, min(3.4, measured)), 3)
        else:
            dur = round(max(measured + 0.18, min_per_shot), 3)
        return {
            **sh,
            "narration": clean_nar,
            "audio_path": str(out_mp3),
            "audio_duration_sec": round(measured, 3),
            "duration_sec": dur,
            "voice": res["voice"],
            "tts_provider": res["provider"],
        }

    with ThreadPoolExecutor(max_workers=4) as pool:
        synthesized_shots = list(pool.map(_synth_one, raw_shots))

    # Pad each shot's audio file to exact `shot["duration_sec"]` so concatenated audio matches video 1:1!
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    padded_audios: list[Path] = []
    cursor = 0.0
    all_cues: list[dict[str, Any]] = []
    per_shot_overlays: dict[int, list[dict[str, Any]]] = {}

    for sh in synthesized_shots:
        idx = int(sh["shot_index"])
        seg_dur = float(sh["duration_sec"])
        sh["start_sec"] = round(cursor, 3)
        sh["end_sec"] = round(cursor + seg_dur, 3)

        padded_mp3 = audio_dir / f"shot_{idx:02d}_padded.mp3"
        subprocess.run(
            [
                ffmpeg, "-y", "-i", sh["audio_path"],
                "-af", f"aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur={seg_dur:.3f},atrim=0:{seg_dur:.3f}",
                "-c:a", "libmp3lame", "-b:a", "160k", str(padded_mp3),
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if not padded_mp3.is_file():
            shutil.copy2(sh["audio_path"], padded_mp3)
        sh["audio_path"] = str(padded_mp3)
        padded_audios.append(padded_mp3)

        # Build <=11-char keyword-highlighted safe-zone subtitle cues for this shot
        clauses = split_douyin_safe_clauses(sh["narration"], max_chars=11) or [sh["narration"][:11]]
        total_weight = max(1, sum(len(c) for c in clauses))
        active_span = min(seg_dur - 0.12, max(1.2, float(sh["audio_duration_sec"])))
        local_t = 0.04
        shot_cues: list[dict[str, Any]] = []
        for c_idx, clause in enumerate(clauses):
            share = active_span * (len(clause) / total_weight)
            rel_st = round(local_t, 3)
            rel_et = round(min(seg_dur - 0.04, local_t + max(0.45, share)), 3)
            local_t = rel_et
            png_p = ov_dir / f"sub_s{idx:02d}_c{c_idx:02d}.png"
            meta = _render_keyword_subtitle_png(clause, png_p)
            cue_entry = {
                "index": len(all_cues) + 1,
                "shot_index": idx,
                "start_sec": round(cursor + rel_st, 3),
                "end_sec": round(cursor + rel_et, 3),
                "rel_start": rel_st,
                "rel_end": rel_et,
                "text": clause,
                "char_count": len(clause),
                "highlighted_keywords": meta["highlighted_keywords"],
                "bbox": meta["bbox"],
                "safe_zone_ok": meta["safe_zone_ok"],
                "png_path": str(png_p),
            }
            all_cues.append(cue_entry)
            shot_cues.append(cue_entry)
        per_shot_overlays[idx] = shot_cues
        cursor += seg_dur

    total_duration_sec = round(cursor, 3)

    # 3. Render cards & overlays, then parallel single-pass FFmpeg encode across all 8 shots
    def _prepare_and_render_shot(sh: dict[str, Any]) -> tuple[int, str, str]:
        idx = int(sh["shot_index"])
        pill_png = _render_top_topic_pill_png(short_topic, sh["badge"][:10], ov_dir / f"pill_{idx:02d}.png")
        extra_ov: Path | None = None
        card_path_str = ""
        if sh["kind"] == "motion_broll":
            extra_ov = _render_broll_callout_overlay_png(
                sh["title"],
                sh["sub_headline"],
                ov_dir / f"broll_callout_{idx:02d}.png",
            )
        else:
            card_p = _render_douyin_shot_card(
                kind=sh["kind"],
                shot_no=idx,
                headline=sh["title"],
                sub_headline=sh["sub_headline"],
                badge=sh["badge"],
                metrics=metrics,
                sop_steps=sop_steps,
                out_path=cards_dir / f"shot_{idx:02d}_card.png",
            )
            sh["card_path"] = str(card_p)
            card_path_str = str(card_p)

        clip_out = clips_dir / f"shot_{idx:02d}.mp4"
        _render_single_shot_mp4(
            shot=sh,
            pill_png=pill_png,
            extra_overlay_png=extra_ov,
            cue_overlays=per_shot_overlays[idx],
            out_clip=clip_out,
        )
        return idx, str(clip_out), card_path_str

    with ThreadPoolExecutor(max_workers=4) as pool:
        rendered_results = list(pool.map(_prepare_and_render_shot, synthesized_shots))

    clip_paths: list[Path] = []
    for idx, clip_str, card_str in sorted(rendered_results, key=lambda x: x[0]):
        synthesized_shots[idx]["clip_path"] = clip_str
        if card_str:
            synthesized_shots[idx]["card_path"] = card_str
        clip_paths.append(Path(clip_str))

    # 4. Concatenate video & voiceover, mix ducked tech_pulse BGM (0.18 gain) + opening & transition whooshes
    silent_mp4 = work_dir / "video_silent.mp4"
    _concat_files(clip_paths, silent_mp4, is_audio=False)

    voiceover_mp3 = work_dir / "voiceover.mp3"
    _concat_files(padded_audios, voiceover_mp3, is_audio=True)

    bgm_wav = Path(generate_bgm_wav(work_dir / "bgm_tech_pulse.wav", duration_sec=total_duration_sec + 2.0, style="tech_pulse"))
    whoosh_wav = Path(generate_whoosh_sfx(work_dir / "whoosh.wav", duration_sec=0.34))

    transition_ts = [0.22] + [float(sh["start_sec"]) for sh in synthesized_shots[1:] if float(sh["start_sec"]) < total_duration_sec - 0.5]
    mixed_m4a = Path(
        mix_voice_bgm_sfx(
            voice_path=voiceover_mp3,
            bgm_path=bgm_wav,
            out_audio_path=work_dir / "mixed_master.m4a",
            duration_sec=total_duration_sec,
            transition_times=transition_ts,
            sfx_path=whoosh_wav,
            bgm_volume=0.18,
            ducking=True,
        )
    )

    final_mp4 = work_dir / f"douyin_9x16_c{int(campaign_id)}.mp4"
    mux_cmd = [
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
    ]
    r_mux = subprocess.run(mux_cmd, capture_output=True, text=True, timeout=90, check=False)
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
            timeout=120,
            check=True,
        )

    srt_path = _write_srt(all_cues, work_dir / f"douyin_c{int(campaign_id)}.srt")
    cover_path = _render_douyin_cover_1080x1440(
        topic=topic,
        hook_title=f"别盲追{short_topic}！实测耗时{m0['delta']}真账单",
        metric_badge=f"完读率冲上 {m1['value_b']}%",
        out_path=COVERS_DIR / f"douyin_1080x1440_c{int(campaign_id)}_{ts_tag}.png",
    )

    probed = probe_media(final_mp4)
    real_mp4_dur = float(probed.get("duration_sec") or total_duration_sec)

    hashtags = ["#AI自媒体", "#一人公司破局", "#内容创业实测", "#差异化起号", "#效率工具SOP"]
    douyin_title = sanitize_anti_cliche(f"别再熬夜搬运{short_topic}了！实测耗时{m0['delta']}的四步破局账单")[:30]
    caption = f"{douyin_title}：拆透对标基因+五维真账单+四步可复制SOP，一人团队也能稳定产出三端精品。"
    caption_with_hashtags = f"{caption} {' '.join(hashtags)}"
    pinned_comment = "📌 置顶：大家现在做号最卡【选题同质化】还是【多端改写太耗时】？评论区扣【SOP】，发你本期五维实测对比表与四步清单！"

    # 5. Register in `video_projects` table
    now = utc_now()
    article_id = int((camp.get("wechat") or {}).get("article_id") or 0)
    with db_cursor() as cur:
        cur.execute(
            """
            INSERT INTO video_projects (
                title, topic, article_id, aspect_ratio, target_platform,
                voice_id, subtitle_style, bgm_style, ken_burns, show_chapters,
                scenes_json, tags_json, short_title, description,
                output_video_path, voiceover_path, srt_path, cover_path,
                duration_sec, status, created_at, updated_at
            ) VALUES (?, ?, ?, '9:16', 'douyin', ?, 'douyin_safe_highlight', 'tech_pulse', 1, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
            """,
            (
                douyin_title,
                topic,
                article_id,
                voice,
                to_json_text(synthesized_shots, default="[]"),
                to_json_text(hashtags, default="[]"),
                short_topic[:14],
                caption_with_hashtags,
                str(final_mp4),
                str(voiceover_mp3),
                str(srt_path),
                str(cover_path),
                real_mp4_dur,
                now,
                now,
            ),
        )
        video_project_id = int(cur.lastrowid)

    # 6. Export JianYing Pro 9:16 multi-track .zip draft
    jianying_info: dict[str, Any] = {}
    if export_jianying:
        jy_res = export_jianying_draft(
            project_id=video_project_id,
            scenes=synthesized_shots,
            title=f"抖音9x16_{short_topic}",
            aspect_ratio="9:16",
            voiceover_path=str(voiceover_mp3),
            bgm_path=str(bgm_wav),
            srt_path=str(srt_path),
            bgm_style="tech_pulse",
            voice_id=voice,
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
    cov_urls = build_asset_urls(cover_path)
    srt_urls = build_asset_urls(srt_path)

    max_line_len = max((int(c["char_count"]) for c in all_cues), default=0)
    highlighted_cues = sum(1 for c in all_cues if c["highlighted_keywords"])
    role_labels = {
        "hook_poster": "0-3s 黄金钩子卡",
        "motion_broll": "实拍动态 B-Roll",
        "contrast_card": "反共识核心真相",
        "data_comparison_card": "竖屏硬核数据卡",
        "action_sop_card": "四步落地 SOP 卡",
        "comment_hook_outro": "评论区钩子尾卡",
    }

    douyin_payload: dict[str, Any] = {
        "campaign_id": int(campaign_id),
        "video_project_id": video_project_id,
        "title": douyin_title,
        "aspect_ratio": "9:16",
        "width": int(probed.get("width") or CANVAS_W),
        "height": int(probed.get("height") or CANVAS_H),
        "video_codec": str(probed.get("video_codec") or "h264"),
        "audio_codec": str(probed.get("audio_codec") or "aac"),
        "duration_sec": real_mp4_dur,
        "voice": voice,
        "bgm_style": "tech_pulse",
        "bgm_gain": 0.18,
        "shot_count": len(synthesized_shots),
        "hook_duration_sec": float(synthesized_shots[0]["duration_sec"]),
        "video_url": vid_urls["url"],
        "video_storage_url": vid_urls["storage_url"],
        "video_path": vid_urls["path"],
        "cover": {**cov_urls, "width": 1080, "height": 1440, "aspect_ratio": "3:4"},
        "cover_url": cov_urls["url"],
        "cover_storage_url": cov_urls["storage_url"],
        "cover_path": cov_urls["path"],
        "srt_url": srt_urls["url"],
        "srt_storage_url": srt_urls["storage_url"],
        "srt_path": srt_urls["path"],
        "caption": caption,
        "caption_with_hashtags": caption_with_hashtags,
        "hashtags": hashtags,
        "pinned_comment": pinned_comment,
        "safe_zone": {
            "canvas": [CANVAS_W, CANVAS_H],
            "right_rail_clear_pct": SAFE_RIGHT_CLEAR_PCT,
            "right_rail_clear_px": SAFE_RIGHT_CLEAR_PX,
            "bottom_caption_clear_pct": SAFE_BOTTOM_CLEAR_PCT,
            "bottom_caption_clear_px": SAFE_BOTTOM_CLEAR_PX,
            "subtitle_y_pct": SUBTITLE_Y_PCT,
            "subtitle_y_px": SUBTITLE_Y_PX,
            "max_chars_per_line_limit": 11,
            "max_observed_chars_per_line": max_line_len,
            "keyword_highlighted_cues": highlighted_cues,
            "total_cues": len(all_cues),
            "zero_collision": all(bool(c["safe_zone_ok"]) for c in all_cues) and max_line_len <= 11,
        },
        "shots": [
            {
                "shot_index": sh["shot_index"],
                "kind": sh["kind"],
                "role": role_labels.get(sh["kind"], sh["badge"]),
                "badge": sh["badge"],
                "title": sh["title"],
                "visual_title": sh["title"],
                "headline": sh["title"],
                "narration": sh["narration"],
                "start_sec": sh["start_sec"],
                "end_sec": sh["end_sec"],
                "duration_sec": sh["duration_sec"],
            }
            for sh in synthesized_shots
        ],
        "subtitle_cues": [
            {
                "index": c["index"],
                "start_sec": c["start_sec"],
                "end_sec": c["end_sec"],
                "text": c["text"],
                "char_count": c["char_count"],
                "highlighted_keywords": c["highlighted_keywords"],
            }
            for c in all_cues
        ],
        "jianying": jianying_info,
        "jianying_zip_url": jianying_info.get("url", ""),
        "jianying_zip_storage_url": jianying_info.get("storage_url", ""),
        "jianying_zip_path": jianying_info.get("path", ""),
        "generated_at": now,
    }

    new_status = "completed" if (camp["stages_ready"]["wechat"] and camp["stages_ready"]["bilibili"]) else "douyin_ready"
    updated_camp = update_trinity_campaign(
        int(campaign_id),
        douyin=douyin_payload,
        status=new_status,
    )
    return {
        **douyin_payload,
        "douyin": douyin_payload,
        "campaign": updated_camp,
    }
