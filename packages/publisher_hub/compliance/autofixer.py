"""Automated compliance fixer sanitizing forbidden words, titles, tags, covers, cards, and video aspect variants."""

from __future__ import annotations

import logging
import re
from copy import deepcopy
from pathlib import Path
from typing import Any

from packages.core.config import CARDS_DIR, COVERS_DIR, FORBIDDEN_WORDS, RENDERS_DIR
from packages.core.media_probe import media_url_for, probe_media
from packages.video_engine.cover_studio import generate_cover
from packages.video_engine.motion_effects import transcode_aspect_variant

from .specs import (
    FORBIDDEN_REPLACEMENTS,
    PLATFORM_ORDER,
    WECHAT_CHANNELS_FORBIDDEN_CHARS,
    get_platform_spec,
)
from .validator import _extract_aspect_label, _normalize_tags, validate_platform_payload

logger = logging.getLogger(__name__)


def sanitize_forbidden_words(text: str, extra_words: list[str] | None = None) -> tuple[str, list[str]]:
    """Replace China Advertising Law forbidden extreme words with compliant phrasing."""
    out = str(text or "")
    replaced: list[str] = []
    # Replace longer phrases first to avoid partial shadowing.
    all_keys = sorted(set(list(FORBIDDEN_REPLACEMENTS.keys()) + list(FORBIDDEN_WORDS) + list(extra_words or [])), key=len, reverse=True)
    for word in all_keys:
        if word and word in out:
            repl = FORBIDDEN_REPLACEMENTS.get(word, "更优质")
            out = out.replace(word, repl)
            replaced.append(word)
    return out, replaced


def fix_wechat_channels_short_title(raw_title: str, fallback: str = "深度拆解AI实战指南") -> str:
    """Guarantee a strictly 6-16 char short title containing zero forbidden punctuation."""
    cleaned = "".join(ch for ch in str(raw_title or "") if ch not in WECHAT_CHANNELS_FORBIDDEN_CHARS)
    cleaned = re.sub(r"[\s\r\n\t]+", "", cleaned)
    # Remove any extra decorative punctuation outside CJK/ASCII word characters.
    cleaned = re.sub(r"[^\w\u4e00-\u9fff]+", "", cleaned)
    if len(cleaned) > 16:
        cleaned = cleaned[:16]
    if len(cleaned) < 6:
        pad = "".join(ch for ch in fallback if ch not in WECHAT_CHANNELS_FORBIDDEN_CHARS)
        cleaned = (cleaned + pad)[:12]
        if len(cleaned) < 6:
            cleaned = "AI实战深度观察"
    return cleaned


def _ensure_html_compliant(html: str, title: str, summary: str) -> str:
    cleaned = re.sub(r"<script\b[^>]*>.*?</script>", "", str(html or ""), flags=re.I | re.S).strip()
    if not cleaned:
        safe_body = (summary or title or "本期深度观察正文已就绪。").replace("<", "&lt;").replace(">", "&gt;")
        cleaned = (
            '<section style="font-family:-apple-system,PingFang SC,sans-serif;color:#1B2028;'
            'line-height:1.8;font-size:15px;padding:12px;">'
            f'<h2 style="font-size:20px;font-weight:700;color:#1B2028;border-left:4px solid #E34D1C;'
            f'padding-left:10px;margin:0 0 14px;">{title}</h2>'
            f'<p style="margin:0 0 12px;color:#3A414E;">{safe_body}</p>'
            '</section>'
        )
    elif not re.search(r'style\s*=\s*["\'][^"\']+:[^"\']+["\']', cleaned, flags=re.I):
        cleaned = (
            '<section style="font-family:-apple-system,PingFang SC,sans-serif;color:#1B2028;'
            f'line-height:1.8;font-size:15px;padding:12px;">{cleaned}</section>'
        )
    return cleaned


def _ensure_cover(
    cover_path: str,
    title: str,
    subtitle: str,
    aspect: str,
    out_name: str,
    badge: str = "声浪精选",
) -> str:
    if cover_path and Path(cover_path).is_file():
        meta = probe_media(cover_path)
        w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
        if aspect == "2.35:1" and w > 0 and h > 0 and abs((w / h) - (900 / 383)) < 0.08:
            return cover_path
        if aspect in ("9:16", "3:4", "16:9", "xhs_3x4") and w > 0 and h > 0:
            target_ratio = {"9:16": 9 / 16, "3:4": 0.75, "xhs_3x4": 0.75, "16:9": 16 / 9}[aspect]
            if abs((w / h) - target_ratio) < 0.08:
                return cover_path

    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    target = COVERS_DIR / out_name
    return generate_cover(
        title=title or "AI 效率拆解",
        out_path=target,
        subtitle=subtitle[:42],
        badge=badge,
        aspect=aspect,
        theme="vermilion" if aspect in ("2.35:1", "9:16") else ("emerald" if aspect == "3:4" else "cinema"),
    )


def _ensure_xhs_cards(existing_cards: list[str], title: str, summary: str, slug: str) -> list[str]:
    valid = [p for p in existing_cards if isinstance(p, str) and Path(p).is_file()]
    if valid:
        meta = probe_media(valid[0])
        w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
        if w > 0 and h > 0 and abs((w / h) - 0.75) < 0.08:
            return valid

    CARDS_DIR.mkdir(parents=True, exist_ok=True)
    # Generate 3 crisp 1080x1440 (3:4) cards via cover_studio so zero external dependency fails.
    bullets = [s.strip() for s in re.split(r"[。！？\n]+", summary or "") if len(s.strip()) >= 6][:2]
    cards: list[str] = []
    specs = [
        (title[:20] or "AI 实战干货", summary[:60] or "一图看懂核心结论", "封面 01/03", "vermilion"),
        ("核心方法与关键判断", bullets[0][:68] if bullets else "拆解底层机制与实战避坑清单", "要点 02/03", "paper"),
        ("立刻可用的行动清单", bullets[1][:68] if len(bullets) > 1 else "跑通最小闭环，持续迭代真实体验", "清单 03/03", "emerald"),
    ]
    for i, (t, sub, b, th) in enumerate(specs, start=1):
        out = CARDS_DIR / f"autofix_{slug}_xhs_{i:02d}.png"
        generate_cover(title=t, out_path=out, subtitle=sub, badge=b, aspect="xhs_3x4", theme=th)
        cards.append(str(out))
    return cards


def _ensure_video_aspect(video_path: str, target_aspect: str, slug: str, fallback_source: str = "") -> str:
    candidate = video_path if (video_path and Path(video_path).is_file()) else fallback_source
    if not candidate or not Path(candidate).is_file():
        return video_path
    meta = probe_media(candidate)
    w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
    detected = _extract_aspect_label(w, h)
    if detected == target_aspect:
        return candidate

    out_dir = RENDERS_DIR / "variants"
    out_dir.mkdir(parents=True, exist_ok=True)
    safe_asp = target_aspect.replace(":", "x")
    out_path = out_dir / f"{slug}_{safe_asp}.mp4"
    res = transcode_aspect_variant(candidate, out_path, target_aspect=target_aspect)
    if res.get("ok") and Path(str(res["path"])).is_file():
        return str(res["path"])
    logger.warning("Aspect transcode %s -> %s failed: %s", candidate, target_aspect, res.get("error"))
    return candidate


def autofix_platform_payload(
    platform: str,
    payload: dict[str, Any],
    forbidden_words: list[str] | None = None,
    shared_video_source: str = "",
) -> dict[str, Any]:
    """Auto-fix compliance issues for a single platform and return updated payload + fix log + report."""
    spec = get_platform_spec(platform)
    fixed = deepcopy(payload or {})
    actions: list[str] = []
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", f"{platform}_{abs(hash(str(fixed.get('title', 'item')))) % 100000}").strip("_")

    # 1. Sanitize forbidden words across title/short_title/description/html/tags
    for field in ("title", "short_title", "description", "summary", "html", "wechat_html"):
        if fixed.get(field):
            clean_val, hits = sanitize_forbidden_words(str(fixed[field]), extra_words=forbidden_words)
            if hits:
                fixed[field] = clean_val
                actions.append(f"替换 {field} 中的违禁词：{', '.join(hits[:5])}")

    title = str(fixed.get("title") or "AI 效率工作流实战拆解").strip()
    desc = str(fixed.get("description") or fixed.get("summary") or "").strip()
    tags = _normalize_tags(fixed.get("hashtags") or fixed.get("tags") or [])
    if tags:
        clean_tags = []
        for t in tags:
            ct, _ = sanitize_forbidden_words(t, extra_words=forbidden_words)
            if ct and ct not in clean_tags:
                clean_tags.append(ct)
        tags = clean_tags

    default_tags = ["AI实战", "效率工具", "内容创作", "深度拆解", "自媒体运营"]

    if platform == "wechat_mp":
        t_max = int(spec.get("title_max", 64))
        if len(title) > t_max:
            title = title[:t_max]
            actions.append(f"截断公众号标题至 {t_max} 字")
        if len(title) < 4:
            title = (title + " 深度拆解")[:t_max]
            actions.append("补齐公众号标题至最小长度")
        fixed["title"] = title
        raw_html = str(fixed.get("html") or fixed.get("wechat_html") or "")
        new_html = _ensure_html_compliant(raw_html, title, desc)
        if new_html != raw_html:
            actions.append("清理 <script> 并补全 100% 内联 CSS 排版")
        fixed["html"] = new_html
        fixed["wechat_html"] = new_html
        cov = _ensure_cover(
            str(fixed.get("cover_path") or ""),
            title=title,
            subtitle=desc or "OmniMedia Studio 深度观察",
            aspect="2.35:1",
            out_name=f"autofix_{slug}_900x383.png",
            badge="公众号头条",
        )
        if cov != fixed.get("cover_path"):
            actions.append("自动生成 900×383 (2.35:1) 公众号首图封面")
        fixed["cover_path"] = cov
        fixed["cover_url"] = media_url_for(cov)

    elif platform == "xiaohongshu":
        t_max = int(spec.get("title_max", 20))
        if len(title) > t_max:
            title = title[:t_max].rstrip("，。、：；")
            actions.append(f"精简小红书标题至 ≤{t_max} 字")
        if len(title) < 2:
            title = "AI实战笔记"
            actions.append("补齐小红书标题")
        fixed["title"] = title

        for dt in default_tags:
            if len(tags) >= 3:
                break
            if dt not in tags:
                tags.append(dt)
        fixed["hashtags"] = tags[:10]
        fixed["tags"] = tags[:10]

        raw_cards = fixed.get("cards") or fixed.get("card_paths") or []
        if not isinstance(raw_cards, list):
            raw_cards = []
        video_path = str(fixed.get("video_path") or "").strip()
        if not raw_cards and video_path and Path(video_path).is_file():
            # Video mode: ensure 3:4 aspect variant
            v34 = _ensure_video_aspect(video_path, "3:4", slug, fallback_source=shared_video_source)
            if v34 != video_path:
                actions.append("转码生成 3:4 小红书竖屏视频")
            fixed["video_path"] = v34
            fixed["video_url"] = media_url_for(v34)
        else:
            new_cards = _ensure_xhs_cards(raw_cards, title, desc, slug)
            if new_cards != raw_cards:
                actions.append(f"自动生成 {len(new_cards)} 张 1080×1440 (3:4) 小红书图文卡片")
            fixed["cards"] = new_cards
            fixed["card_paths"] = new_cards
            fixed["card_urls"] = [media_url_for(c) for c in new_cards]
            if new_cards:
                fixed["cover_path"] = new_cards[0]
                fixed["cover_url"] = media_url_for(new_cards[0])

    elif platform == "douyin":
        t_max = int(spec.get("title_max", 30))
        if len(title) > t_max:
            title = title[:t_max]
            actions.append(f"截断抖音标题至 ≤{t_max} 字")
        fixed["title"] = title
        for dt in default_tags:
            if len(tags) >= 3:
                break
            if dt not in tags:
                tags.append(dt)
        if len(tags) > 5:
            tags = tags[:5]
            actions.append("收敛抖音话题标签至 5 个以内")
        fixed["hashtags"] = tags
        fixed["tags"] = tags
        v916 = _ensure_video_aspect(str(fixed.get("video_path") or ""), "9:16", slug, fallback_source=shared_video_source)
        if v916 and v916 != fixed.get("video_path"):
            actions.append("自动转码生成 9:16 抖音竖屏视频")
        fixed["video_path"] = v916
        fixed["video_url"] = media_url_for(v916)
        cov = _ensure_cover(str(fixed.get("cover_path") or ""), title, desc or "点赞收藏不迷路", "9:16", f"autofix_{slug}_9x16.png", "抖音精选")
        if cov != fixed.get("cover_path"):
            actions.append("自动生成 9:16 抖音封面")
        fixed["cover_path"] = cov
        fixed["cover_url"] = media_url_for(cov)

    elif platform == "wechat_channels":
        raw_short = str(fixed.get("short_title") or title)
        clean_short = fix_wechat_channels_short_title(raw_short, fallback="AI深度实战解析")
        if clean_short != raw_short:
            actions.append(f"修正视频号短标题为 6–16 字无标点：「{clean_short}」")
        fixed["short_title"] = clean_short
        fixed["title"] = title[:60]
        if not tags:
            tags = default_tags[:3]
        fixed["hashtags"] = tags[:6]
        fixed["tags"] = tags[:6]
        v34 = _ensure_video_aspect(str(fixed.get("video_path") or ""), "3:4", slug, fallback_source=shared_video_source)
        if v34 and v34 != fixed.get("video_path"):
            actions.append("自动转码生成 3:4 视频号画幅")
        fixed["video_path"] = v34
        fixed["video_url"] = media_url_for(v34)
        cov = _ensure_cover(str(fixed.get("cover_path") or ""), clean_short, desc or "视频号精选", "3:4", f"autofix_{slug}_3x4.png", "视频号")
        if cov != fixed.get("cover_path"):
            actions.append("自动生成 3:4 视频号封面")
        fixed["cover_path"] = cov
        fixed["cover_url"] = media_url_for(cov)

    elif platform == "bilibili":
        fixed["title"] = title[:80]
        if not fixed.get("tid"):
            fixed["tid"] = int(spec.get("default_tid", 231))
            actions.append(f"补全 B站默认分区 TID={fixed['tid']}（计算机技术）")
        for dt in default_tags:
            if len(tags) >= 4:
                break
            if dt not in tags:
                tags.append(dt)
        fixed["tags"] = tags[:10]
        fixed["hashtags"] = tags[:10]
        if "00:00" not in desc:
            chapters = fixed.get("chapters") or []
            if isinstance(chapters, list) and chapters:
                lines = [
                    f"{c.get('timestamp', '00:00')} {c.get('title', '核心章节')}"
                    for c in chapters
                    if isinstance(c, dict)
                ]
                chap_block = "\n".join(lines)
            else:
                chap_block = "00:00 开篇钩子与核心结论\n00:10 机制拆解与实战案例\n00:25 行动清单与总结"
            desc = (desc + ("\n\n" if desc else "") + "章节导航：\n" + chap_block).strip()
            actions.append("补全 00:00 起始章节时间戳简介")
        fixed["description"] = desc
        v169 = _ensure_video_aspect(str(fixed.get("video_path") or ""), "16:9", slug, fallback_source=shared_video_source)
        if v169 and v169 != fixed.get("video_path"):
            actions.append("自动转码生成 16:9 B站横屏视频")
        fixed["video_path"] = v169
        fixed["video_url"] = media_url_for(v169)
        cov = _ensure_cover(str(fixed.get("cover_path") or ""), title, "16:9 高清章节版", "16:9", f"autofix_{slug}_16x9.png", "B站深度版")
        if cov != fixed.get("cover_path"):
            actions.append("自动生成 16:9 B站封面")
        fixed["cover_path"] = cov
        fixed["cover_url"] = media_url_for(cov)

    report = validate_platform_payload(platform, fixed, forbidden_words=forbidden_words)
    return {
        "platform": platform,
        "payload": fixed,
        "actions": actions,
        "report": report,
    }


def autofix_all_platforms(
    payloads: dict[str, dict[str, Any]],
    platforms: list[str] | None = None,
    forbidden_words: list[str] | None = None,
) -> dict[str, Any]:
    """Auto-fix all selected platforms, sharing the first available video as transcode fallback."""
    targets = [p for p in (platforms or list(PLATFORM_ORDER)) if p in PLATFORM_ORDER]
    shared_video = ""
    for p in targets:
        vp = str((payloads.get(p) or {}).get("video_path") or "").strip()
        if vp and Path(vp).is_file():
            shared_video = vp
            break

    fixed_payloads: dict[str, dict[str, Any]] = {}
    reports: dict[str, dict[str, Any]] = {}
    all_actions: dict[str, list[str]] = {}
    for p in targets:
        res = autofix_platform_payload(
            p,
            payloads.get(p) or {},
            forbidden_words=forbidden_words,
            shared_video_source=shared_video,
        )
        fixed_payloads[p] = res["payload"]
        reports[p] = res["report"]
        all_actions[p] = res["actions"]

    return {
        "payloads": fixed_payloads,
        "reports": reports,
        "actions": all_actions,
        "all_passed": all(r["passed"] for r in reports.values()) if reports else False,
    }
