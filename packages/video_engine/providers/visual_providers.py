"""Visual asset providers: Pexels/Pixabay stock video, Wikimedia search, AI image gen, Pillow scene cards, and local B-Roll."""

from __future__ import annotations

import base64
import logging
import re
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, ImageDraw, ImageFont

from packages.core.config import ASSETS_DIR, CARDS_DIR, resolve_cjk_font
from packages.core.database import get_conn, get_setting, row_to_dict, rows_to_dicts

logger = logging.getLogger(__name__)

# Editorial Broadcast Studio palette & cinema dark presets
CARD_THEMES: dict[str, dict[str, Any]] = {
    "editorial_dark": {
        "bg_top": (21, 24, 30),
        "bg_bot": (31, 36, 46),
        "surface": (36, 41, 52),
        "accent": (227, 77, 28),
        "accent_soft": (227, 77, 28, 42),
        "ink": (248, 246, 242),
        "muted": (176, 183, 195),
        "line": (60, 67, 82),
        "emerald": (29, 133, 89),
    },
    "warm_paper": {
        "bg_top": (250, 248, 245),
        "bg_bot": (242, 237, 229),
        "surface": (255, 255, 255),
        "accent": (227, 77, 28),
        "accent_soft": (227, 77, 28, 28),
        "ink": (27, 32, 40),
        "muted": (102, 109, 122),
        "line": (229, 223, 213),
        "emerald": (29, 133, 89),
    },
    "emerald_brief": {
        "bg_top": (18, 32, 28),
        "bg_bot": (24, 48, 40),
        "surface": (28, 56, 47),
        "accent": (46, 184, 126),
        "accent_soft": (46, 184, 126, 38),
        "ink": (244, 249, 246),
        "muted": (172, 198, 187),
        "line": (49, 88, 74),
        "emerald": (29, 133, 89),
    },
    "ink_newsroom": {
        "bg_top": (26, 26, 24),
        "bg_bot": (40, 38, 34),
        "surface": (48, 45, 41),
        "accent": (235, 138, 42),
        "accent_soft": (235, 138, 42, 40),
        "ink": (250, 247, 240),
        "muted": (190, 183, 170),
        "line": (76, 71, 64),
        "emerald": (29, 133, 89),
    },
}


def _load_font(size: int, prefer_serif: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    try:
        font_path = resolve_cjk_font(prefer_serif=prefer_serif)
        if font_path and Path(font_path).exists():
            return ImageFont.truetype(font_path, size=size)
    except Exception as exc:
        logger.debug("Font fallback triggered: %s", exc)
    for candidate in (
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    ):
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size=size)
    return ImageFont.load_default()


def _text_width(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> float:
    bbox = draw.textbbox((0, 0), text, font=font)
    return float(bbox[2] - bbox[0])


def wrap_cjk_pixels(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.ImageFont,
    max_width: int,
    max_lines: int = 4,
) -> list[str]:
    """Pixel-width aware CJK/English wrapper so lines never overflow or clip mid-glyph."""
    raw = re.sub(r"\s+", " ", (text or "").strip())
    if not raw:
        return []
    lines: list[str] = []
    # Tokenize keeping ASCII words intact while splitting CJK characters individually.
    tokens = re.findall(r"[A-Za-z0-9._%+\-]+|\s+|.", raw)
    current = ""
    for tok in tokens:
        if tok.isspace() and not current:
            continue
        candidate = current + tok
        if _text_width(draw, candidate, font) <= max_width or not current:
            current = candidate
        else:
            lines.append(current.rstrip())
            if len(lines) >= max_lines:
                break
            current = tok.lstrip()
    if current.strip() and len(lines) < max_lines:
        lines.append(current.strip())

    # If text was truncated at max_lines, append clean ellipsis within max_width.
    joined_len = sum(len(l) for l in lines)
    if len(lines) == max_lines and joined_len < len(raw.replace(" ", "")):
        last = lines[-1].rstrip("，。；、：,. ")
        while last and _text_width(draw, last + "…", font) > max_width:
            last = last[:-1]
        lines[-1] = (last + "…") if last else "…"
    return lines


def _draw_vertical_gradient(img: Image.Image, top_rgb: tuple[int, int, int], bot_rgb: tuple[int, int, int]) -> None:
    w, h = img.size
    draw = ImageDraw.Draw(img)
    for y in range(h):
        ratio = y / max(1, h - 1)
        r = int(top_rgb[0] + (bot_rgb[0] - top_rgb[0]) * ratio)
        g = int(top_rgb[1] + (bot_rgb[1] - top_rgb[1]) * ratio)
        b = int(top_rgb[2] + (bot_rgb[2] - top_rgb[2]) * ratio)
        draw.line([(0, y), (w, y)], fill=(r, g, b))


def _fit_background_image(bg_path: str | Path, width: int, height: int) -> Image.Image | None:
    p = Path(bg_path)
    if not p.exists():
        return None
    try:
        src = Image.open(p).convert("RGB")
        src_ratio = src.width / max(1, src.height)
        dst_ratio = width / max(1, height)
        if src_ratio > dst_ratio:
            new_h = height
            new_w = int(height * src_ratio)
        else:
            new_w = width
            new_h = int(width / src_ratio)
        resized = src.resize((max(width, new_w), max(height, new_h)), Image.Resampling.LANCZOS)
        left = (resized.width - width) // 2
        top = (resized.height - height) // 2
        return resized.crop((left, top, left + width, top + height))
    except Exception as exc:
        logger.debug("Background image load failed for %s: %s", bg_path, exc)
        return None


def generate_scene_card(
    title: str,
    body: str,
    out_path: str | Path,
    width: int = 720,
    height: int = 1280,
    scene_index: int = 1,
    total_scenes: int = 1,
    badge: str = "",
    bullets: list[str] | None = None,
    theme: str = "editorial_dark",
    background_image: str | None = None,
    metric_label: str = "",
    metric_value: str = "",
) -> str:
    """Render a crisp high-DPI editorial infographic / storyboard PNG card for a video scene."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    pal = CARD_THEMES.get(theme, CARD_THEMES["editorial_dark"])
    if theme not in CARD_THEMES and scene_index % 2 == 0:
        pal = CARD_THEMES["ink_newsroom"]

    is_landscape = width > height
    is_portrait_tall = height >= int(width * 1.6)
    base_scale = min(width, height) / 720.0
    pad_x = int(width * (0.07 if is_landscape else 0.08))
    pad_y = int(height * (0.09 if is_landscape else 0.075))

    canvas = Image.new("RGB", (width, height), pal["bg_top"])
    bg_img = _fit_background_image(background_image, width, height) if background_image else None
    if bg_img is not None:
        canvas.paste(bg_img, (0, 0))
        overlay = Image.new("RGBA", (width, height), (14, 17, 23, 188))
        canvas = Image.alpha_composite(canvas.convert("RGBA"), overlay).convert("RGB")
    else:
        _draw_vertical_gradient(canvas, pal["bg_top"], pal["bg_bot"])

    draw = ImageDraw.Draw(canvas, "RGBA")

    # Subtle architectural hairlines & broadcast accent bar (no neon glow or grid clutter).
    draw.rectangle([0, 0, width, max(6, int(8 * base_scale))], fill=pal["accent"])
    accent_bar_x = pad_x
    draw.rectangle(
        [accent_bar_x, pad_y, accent_bar_x + int(42 * base_scale), pad_y + max(5, int(6 * base_scale))],
        fill=pal["accent"],
    )

    # Top header row: scene badge + counter
    font_meta = _load_font(max(18, int(22 * base_scale)))
    font_badge = _load_font(max(16, int(20 * base_scale)))
    badge_text = (badge or f"SCENE {scene_index:02d}").strip()
    meta_y = pad_y + int(22 * base_scale)
    bw = int(_text_width(draw, badge_text, font_badge)) + int(28 * base_scale)
    bh = int(34 * base_scale)
    draw.rounded_rectangle([pad_x, meta_y, pad_x + bw, meta_y + bh], radius=6, fill=pal["accent"])
    draw.text((pad_x + int(14 * base_scale), meta_y + int(5 * base_scale)), badge_text, font=font_badge, fill=(255, 255, 255))

    counter_txt = f"{scene_index:02d} / {max(scene_index, total_scenes):02d}"
    cw = _text_width(draw, counter_txt, font_meta)
    draw.text((width - pad_x - cw, meta_y + int(4 * base_scale)), counter_txt, font=font_meta, fill=pal["muted"])

    # Content card container leaving generous bottom margin for subtitles.
    sub_safe_bottom = int(height * (0.21 if is_landscape else (0.22 if is_portrait_tall else 0.19)))
    card_top = meta_y + bh + int(28 * base_scale)
    card_bot = height - sub_safe_bottom
    card_w = width - 2 * pad_x

    draw.rounded_rectangle(
        [pad_x, card_top, pad_x + card_w, card_bot],
        radius=max(14, int(18 * base_scale)),
        fill=(*pal["surface"], 235),
        outline=pal["line"],
        width=2,
    )
    # Left editorial accent stripe inside card
    draw.rounded_rectangle(
        [pad_x, card_top + int(28 * base_scale), pad_x + max(5, int(6 * base_scale)), card_bot - int(28 * base_scale)],
        radius=3,
        fill=pal["accent"],
    )

    inner_x = pad_x + int(34 * base_scale)
    inner_w = card_w - int(68 * base_scale)
    cur_y = card_top + int(36 * base_scale)

    # Headline (serif for editorial authority)
    title_size = max(30, int((44 if is_landscape else 50) * base_scale))
    font_title = _load_font(title_size, prefer_serif=True)
    title_lines = wrap_cjk_pixels(draw, title or "核心观点拆解", font_title, inner_w, max_lines=3 if not is_landscape else 2)
    for line in title_lines:
        draw.text((inner_x, cur_y), line, font=font_title, fill=pal["ink"])
        cur_y += int(title_size * 1.28)

    cur_y += int(14 * base_scale)
    draw.line([(inner_x, cur_y), (inner_x + int(inner_w * 0.35), cur_y)], fill=pal["line"], width=2)
    cur_y += int(20 * base_scale)

    # Optional KPI metric callout
    if metric_value:
        font_val = _load_font(max(36, int(52 * base_scale)))
        font_lbl = _load_font(max(18, int(21 * base_scale)))
        draw.text((inner_x, cur_y), str(metric_value), font=font_val, fill=pal["accent"])
        vw = _text_width(draw, str(metric_value), font_val)
        if metric_label:
            draw.text((inner_x + vw + int(16 * base_scale), cur_y + int(18 * base_scale)), str(metric_label), font=font_lbl, fill=pal["muted"])
        cur_y += int(68 * base_scale)

    # Body text
    body_size = max(22, int((25 if is_landscape else 28) * base_scale))
    font_body = _load_font(body_size)
    remaining_h = card_bot - cur_y - int(28 * base_scale)
    max_body_lines = max(2, min(6 if not is_landscape else 3, int(remaining_h / (body_size * 1.55))))
    body_lines = wrap_cjk_pixels(draw, body or "", font_body, inner_w, max_lines=max_body_lines)
    for line in body_lines:
        if cur_y + body_size > card_bot - int(26 * base_scale):
            break
        draw.text((inner_x, cur_y), line, font=font_body, fill=pal["muted"])
        cur_y += int(body_size * 1.5)

    # Bullet chips (if room remains)
    if bullets:
        cur_y += int(14 * base_scale)
        chip_size = max(18, int(21 * base_scale))
        font_chip = _load_font(chip_size)
        for item in bullets[:3]:
            text_clean = str(item).strip()
            if not text_clean or cur_y + int(chip_size * 2.1) > card_bot - int(18 * base_scale):
                break
            lines_chip = wrap_cjk_pixels(draw, text_clean, font_chip, inner_w - int(44 * base_scale), max_lines=1)
            if not lines_chip:
                continue
            chip_h = int(chip_size * 1.78)
            draw.rounded_rectangle(
                [inner_x, cur_y, inner_x + inner_w, cur_y + chip_h],
                radius=8,
                fill=(*pal["bg_top"], 165),
                outline=pal["line"],
                width=1,
            )
            draw.ellipse([inner_x + 12, cur_y + chip_h // 2 - 5, inner_x + 22, cur_y + chip_h // 2 + 5], fill=pal["accent"])
            draw.text((inner_x + 32, cur_y + int((chip_h - chip_size) * 0.36)), lines_chip[0], font=font_chip, fill=pal["ink"])
            cur_y += chip_h + int(10 * base_scale)

    # Subtle bottom studio brand mark above subtitle zone
    brand_font = _load_font(max(14, int(17 * base_scale)))
    draw.text((pad_x, height - int(height * 0.045)), "OMNIMEDIA STUDIO · 声浪工坊", font=brand_font, fill=(*pal["muted"][:3], 150))

    canvas.save(str(target), format="PNG", optimize=True)
    return str(target)


def search_stock_videos(query: str, orientation: str = "portrait", per_page: int = 5) -> list[dict[str, Any]]:
    """Search Pexels and/or Pixabay stock videos when API keys are configured."""
    results: list[dict[str, Any]] = []
    q = (query or "").strip() or "technology"
    pexels_key = get_setting("pexels_api_key", "")
    pixabay_key = get_setting("pixabay_api_key", "")

    if pexels_key:
        try:
            with httpx.Client(timeout=15.0) as client:
                r = client.get(
                    "https://api.pexels.com/videos/search",
                    params={"query": q, "orientation": orientation, "per_page": per_page},
                    headers={"Authorization": pexels_key},
                )
                if r.status_code == 200:
                    for v in r.json().get("videos", [])[:per_page]:
                        files = v.get("video_files") or []
                        best = sorted(files, key=lambda f: abs((f.get("width") or 0) - 720))[0] if files else {}
                        if best.get("link"):
                            results.append(
                                {
                                    "provider": "pexels",
                                    "id": str(v.get("id", "")),
                                    "title": q,
                                    "duration_sec": v.get("duration", 0),
                                    "width": best.get("width", 0),
                                    "height": best.get("height", 0),
                                    "preview_image": v.get("image", ""),
                                    "download_url": best["link"],
                                }
                            )
        except Exception as exc:
            logger.warning("Pexels stock search failed: %s", exc)

    if pixabay_key:
        try:
            with httpx.Client(timeout=15.0) as client:
                r = client.get(
                    "https://pixabay.com/api/videos/",
                    params={"key": pixabay_key, "q": q, "per_page": max(3, per_page)},
                )
                if r.status_code == 200:
                    for hit in r.json().get("hits", [])[:per_page]:
                        videos = hit.get("videos") or {}
                        best = videos.get("medium") or videos.get("small") or videos.get("large") or {}
                        if best.get("url"):
                            results.append(
                                {
                                    "provider": "pixabay",
                                    "id": str(hit.get("id", "")),
                                    "title": hit.get("tags", q),
                                    "duration_sec": hit.get("duration", 0),
                                    "width": best.get("width", 0),
                                    "height": best.get("height", 0),
                                    "preview_image": hit.get("userImageURL", ""),
                                    "download_url": best["url"],
                                }
                            )
        except Exception as exc:
            logger.warning("Pixabay stock search failed: %s", exc)

    return results


def download_stock_video(download_url: str, out_path: str | Path) -> str | None:
    """Download a stock video clip safely into local storage."""
    if not download_url:
        return None
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        with httpx.Client(timeout=45.0, follow_redirects=True) as client:
            with client.stream("GET", download_url) as resp:
                if resp.status_code != 200:
                    return None
                with target.open("wb") as fh:
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        fh.write(chunk)
        return str(target) if target.exists() and target.stat().st_size > 1024 else None
    except Exception as exc:
        logger.warning("Stock video download error: %s", exc)
        return None


def search_wikimedia_images(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Search Wikimedia Commons public images via MediaWiki API (no key required)."""
    q = (query or "").strip()
    if not q:
        return []
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": q,
        "gsrnamespace": 6,
        "gsrlimit": max(1, min(12, limit)),
        "prop": "imageinfo",
        "iiprop": "url|size|mime",
        "iiurlwidth": 1080,
    }
    headers = {"User-Agent": "OmniMediaStudio/2.0 (Editorial Research Tool)"}
    results: list[dict[str, Any]] = []
    try:
        with httpx.Client(timeout=12.0, headers=headers) as client:
            r = client.get("https://commons.wikimedia.org/w/api.php", params=params)
            if r.status_code == 200:
                pages = (r.json().get("query") or {}).get("pages") or {}
                for page in pages.values():
                    infos = page.get("imageinfo") or []
                    if not infos:
                        continue
                    info = infos[0]
                    mime = str(info.get("mime") or "")
                    if not mime.startswith("image/"):
                        continue
                    results.append(
                        {
                            "provider": "wikimedia",
                            "title": page.get("title", ""),
                            "url": info.get("thumburl") or info.get("url", ""),
                            "original_url": info.get("url", ""),
                            "width": info.get("width", 0),
                            "height": info.get("height", 0),
                            "mime": mime,
                        }
                    )
    except Exception as exc:
        logger.warning("Wikimedia Commons search failed: %s", exc)
    return results


def generate_ai_image(
    prompt: str,
    out_path: str | Path,
    size: str = "1024x1024",
) -> str | None:
    """OpenAI / SiliconFlow compatible image generation adapter."""
    api_key = (
        get_setting("image_api_key", "")
        or get_setting("siliconflow_api_key", "")
        or get_setting("openai_api_key", "")
    )
    if not api_key or not prompt.strip():
        return None
    base_url = (
        get_setting("image_api_base_url", "")
        or get_setting("image_base_url", "")
        or get_setting("llm_base_url", "")
        or "https://api.siliconflow.cn/v1"
    ).rstrip("/")
    model = get_setting("image_model", "") or (
        "black-forest-labs/FLUX.1-schnell" if "siliconflow" in base_url else "dall-e-3"
    )
    payload: dict[str, Any] = {
        "model": model,
        "prompt": prompt.strip(),
        "size": size,
        "n": 1,
    }
    if "siliconflow" in base_url:
        payload["image_size"] = size
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        with httpx.Client(timeout=60.0, follow_redirects=True) as client:
            r = client.post(f"{base_url}/images/generations", json=payload, headers=headers)
            if r.status_code != 200:
                logger.warning("Image API returned %s: %s", r.status_code, r.text[:200])
                return None
            data = r.json().get("data") or r.json().get("images") or []
            if not data:
                return None
            item = data[0]
            if item.get("b64_json"):
                target.write_bytes(base64.b64decode(item["b64_json"]))
                return str(target)
            if item.get("url"):
                img_resp = client.get(item["url"])
                if img_resp.status_code == 200 and len(img_resp.content) > 512:
                    target.write_bytes(img_resp.content)
                    return str(target)
    except Exception as exc:
        logger.warning("AI image generation error: %s", exc)
    return None


def lookup_local_broll(asset_id: int | None = None, keyword: str = "", prefer_dewatermarked: bool = True) -> dict[str, Any] | None:
    """Find a local B-Roll video/image asset from SQLite media_assets."""
    try:
        with get_conn() as conn:
            if asset_id:
                row = conn.execute("SELECT * FROM media_assets WHERE id = ?", (int(asset_id),)).fetchone()
                if row:
                    item = row_to_dict(row)
                    fp = item.get("file_path") or ""
                    if fp and Path(fp).exists():
                        return item
            if keyword:
                like = f"%{keyword.strip()}%"
                order = "watermark_removed DESC, id DESC" if prefer_dewatermarked else "id DESC"
                rows = conn.execute(
                    f"SELECT * FROM media_assets WHERE title LIKE ? OR source_platform LIKE ? ORDER BY {order} LIMIT 10",
                    (like, like),
                ).fetchall()
                for item in rows_to_dicts(rows):
                    fp = item.get("file_path") or ""
                    if fp and Path(fp).exists():
                        return item
            # Fallback: latest existing asset in storage
            order = "watermark_removed DESC, id DESC" if prefer_dewatermarked else "id DESC"
            rows = conn.execute(f"SELECT * FROM media_assets ORDER BY {order} LIMIT 5").fetchall()
            for item in rows_to_dicts(rows):
                fp = item.get("file_path") or ""
                if fp and Path(fp).exists() and str(fp).lower().endswith((".mp4", ".mov", ".webm", ".mkv")):
                    return item
    except Exception as exc:
        logger.debug("lookup_local_broll error: %s", exc)
    return None


def ensure_card_path(prefix: str, index: int) -> Path:
    CARDS_DIR.mkdir(parents=True, exist_ok=True)
    return CARDS_DIR / f"{prefix}_{index:02d}.png"


def get_assets_dir() -> Path:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    return ASSETS_DIR
