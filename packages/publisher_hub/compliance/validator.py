"""Strict compliance validator for WeChat MP, Xiaohongshu, Douyin, WeChat Channels, and Bilibili."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from packages.core.config import FORBIDDEN_WORDS
from packages.core.media_probe import probe_media

from .specs import (
    BILIBILI_PARTITIONS,
    PLATFORM_ORDER,
    WECHAT_CHANNELS_FORBIDDEN_CHARS,
    get_platform_spec,
)


def _check_item(rule: str, passed: bool, message: str, severity: str = "error") -> dict[str, Any]:
    return {
        "rule": rule,
        "passed": bool(passed),
        "severity": "pass" if passed else severity,
        "message": message,
    }


def _find_forbidden_words(texts: list[str], extra_words: list[str] | None = None) -> list[str]:
    joined = "\n".join(str(t or "") for t in texts)
    if not joined:
        return []
    words = list(FORBIDDEN_WORDS) + list(extra_words or [])
    hits: list[str] = []
    for w in words:
        if w and w in joined and w not in hits:
            hits.append(w)
    return hits


def _normalize_tags(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(t).strip().lstrip("#") for t in raw if str(t).strip().lstrip("#")]
    if isinstance(raw, str):
        # Support #tag1 #tag2 or comma-separated lists
        if "#" in raw:
            found = re.findall(r"#([^\s#,，；;]+)", raw)
            if found:
                return [f.strip() for f in found if f.strip()]
        return [t.strip().lstrip("#") for t in re.split(r"[,，;；\n]+", raw) if t.strip().lstrip("#")]
    return []


def _extract_aspect_label(width: int, height: int) -> str:
    if width <= 0 or height <= 0:
        return "unknown"
    ratio = width / height
    if abs(ratio - (9 / 16)) < 0.08:
        return "9:16"
    if abs(ratio - (3 / 4)) < 0.09:
        return "3:4"
    if abs(ratio - (16 / 9)) < 0.14:
        return "16:9"
    if abs(ratio - (900 / 383)) < 0.18:
        return "2.35:1"
    return f"{width}x{height}"


def validate_platform_payload(
    platform: str,
    payload: dict[str, Any],
    forbidden_words: list[str] | None = None,
) -> dict[str, Any]:
    """Validate a single platform publishing payload and return structured compliance checks."""
    spec = get_platform_spec(platform)
    checks: list[dict[str, Any]] = []
    title = str(payload.get("title") or "").strip()
    desc = str(payload.get("description") or payload.get("summary") or payload.get("content") or "").strip()
    html = str(payload.get("html") or payload.get("wechat_html") or "").strip()
    short_title = str(payload.get("short_title") or "").strip()
    tags = _normalize_tags(payload.get("hashtags") or payload.get("tags") or [])
    cover_path = str(payload.get("cover_path") or "").strip()
    video_path = str(payload.get("video_path") or "").strip()
    cards = payload.get("cards") or payload.get("card_paths") or []
    if not isinstance(cards, list):
        cards = []

    # 1. Global China Advertising Law forbidden words scan
    word_hits = _find_forbidden_words([title, short_title, desc, html[:4000], " ".join(tags)], forbidden_words)
    checks.append(
        _check_item(
            "forbidden_words",
            len(word_hits) == 0,
            "未检测到广告法违禁词/极限词" if not word_hits else f"检测到违禁词：{', '.join(word_hits[:6])}",
        )
    )

    # 2. Platform-specific rules
    if platform == "wechat_mp":
        t_min, t_max = int(spec.get("title_min", 4)), int(spec.get("title_max", 64))
        checks.append(
            _check_item(
                "title_length",
                t_min <= len(title) <= t_max,
                f"标题长度 {len(title)} 字（要求 {t_min}–{t_max} 字）",
            )
        )
        has_script = bool(re.search(r"<script\b", html, flags=re.I))
        checks.append(
            _check_item(
                "no_script",
                not has_script,
                "无 <script> 脚本标签，安全合规" if not has_script else "正文 HTML 含禁止的 <script> 标签",
            )
        )
        has_inline_css = bool(re.search(r'style\s*=\s*["\'][^"\']+:[^"\']+["\']', html, flags=re.I))
        checks.append(
            _check_item(
                "inline_css",
                has_inline_css and len(html) >= 40,
                "已使用 100% 内联 CSS 排版" if (has_inline_css and len(html) >= 40) else "缺少内联 CSS 样式或正文 HTML 过短",
            )
        )
        cover_ok = False
        cover_msg = "缺少 900×383 (2.35:1) 首图封面"
        if cover_path and Path(cover_path).is_file():
            meta = probe_media(cover_path)
            w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
            cover_ok = (w == 900 and h == 383) or (w > 0 and h > 0 and abs((w / h) - (900 / 383)) < 0.08)
            cover_msg = f"封面尺寸 {w}×{h}（要求 900×383）"
        checks.append(_check_item("cover_900x383", cover_ok, cover_msg))

    elif platform == "xiaohongshu":
        t_max = int(spec.get("title_max", 20))
        checks.append(
            _check_item(
                "title_length",
                1 <= len(title) <= t_max,
                f"小红书标题 {len(title)} 字（严格要求 ≤{t_max} 字）",
            )
        )
        valid_cards = [p for p in cards if isinstance(p, str) and Path(p).is_file()]
        has_3x4_cards = False
        card_msg = "缺少 3:4 图文卡片（1080×1440 / 720×960）或 3:4 视频"
        if valid_cards:
            meta = probe_media(valid_cards[0])
            w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
            has_3x4_cards = w > 0 and h > 0 and abs((w / h) - 0.75) < 0.08
            card_msg = f"已就绪 {len(valid_cards)} 张卡片，首图 {w}×{h}（3:4）" if has_3x4_cards else f"首张卡片比例非 3:4：{w}×{h}"
        elif video_path and Path(video_path).is_file():
            meta = probe_media(video_path)
            w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
            has_3x4_cards = w > 0 and h > 0 and abs((w / h) - 0.75) < 0.09
            card_msg = f"视频模式 {w}×{h}（要求 3:4）"
        checks.append(_check_item("cards_3x4", has_3x4_cards, card_msg))

        h_min, h_max = int(spec.get("hashtags_min", 2)), int(spec.get("hashtags_max", 10))
        checks.append(
            _check_item(
                "hashtags",
                h_min <= len(tags) <= h_max,
                f"话题标签 {len(tags)} 个（建议 {h_min}–{h_max} 个）",
                severity="warning",
            )
        )

    elif platform == "douyin":
        t_max = int(spec.get("title_max", 30))
        checks.append(
            _check_item(
                "title_length",
                2 <= len(title) <= t_max,
                f"抖音标题 {len(title)} 字（要求 ≤{t_max} 字）",
            )
        )
        vid_ok = False
        vid_msg = "缺少 9:16 竖屏成片视频"
        if video_path and Path(video_path).is_file():
            meta = probe_media(video_path)
            w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
            aspect = _extract_aspect_label(w, h)
            vid_ok = aspect == "9:16"
            vid_msg = f"成片画幅 {w}×{h}（识别为 {aspect}，要求 9:16）"
        checks.append(_check_item("video_9x16", vid_ok, vid_msg))

        h_min, h_max = int(spec.get("hashtags_min", 3)), int(spec.get("hashtags_max", 5))
        checks.append(
            _check_item(
                "hashtags_3_to_5",
                h_min <= len(tags) <= h_max,
                f"话题标签 {len(tags)} 个（严格要求 {h_min}–{h_max} 个）",
            )
        )

    elif platform == "wechat_channels":
        st_min = int(spec.get("short_title_min", 6))
        st_max = int(spec.get("short_title_max", 16))
        bad_chars = [ch for ch in short_title if ch in WECHAT_CHANNELS_FORBIDDEN_CHARS]
        st_len_ok = st_min <= len(short_title) <= st_max
        checks.append(
            _check_item(
                "short_title_length",
                st_len_ok,
                f"视频号短标题「{short_title}」共 {len(short_title)} 字（要求 {st_min}–{st_max} 字）",
            )
        )
        checks.append(
            _check_item(
                "short_title_punctuation",
                len(bad_chars) == 0 and bool(short_title),
                "短标题无禁用标点符号"
                if (len(bad_chars) == 0 and short_title)
                else f"短标题含禁用标点：{''.join(sorted(set(bad_chars)))}",
            )
        )
        vid_ok = False
        vid_msg = "缺少 3:4 或 9:16 视频成片"
        if video_path and Path(video_path).is_file():
            meta = probe_media(video_path)
            w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
            aspect = _extract_aspect_label(w, h)
            vid_ok = aspect in ("3:4", "9:16")
            vid_msg = f"视频号画幅 {w}×{h}（{aspect}，推荐 3:4 或 9:16）"
        checks.append(_check_item("video_aspect", vid_ok, vid_msg))

    elif platform == "bilibili":
        t_max = int(spec.get("title_max", 80))
        checks.append(
            _check_item(
                "title_length",
                2 <= len(title) <= t_max,
                f"B站标题 {len(title)} 字（要求 ≤{t_max} 字）",
            )
        )
        vid_ok = False
        vid_msg = "缺少 16:9 横屏视频成片"
        if video_path and Path(video_path).is_file():
            meta = probe_media(video_path)
            w, h = int(meta.get("width") or 0), int(meta.get("height") or 0)
            aspect = _extract_aspect_label(w, h)
            vid_ok = aspect == "16:9"
            vid_msg = f"B站成片画幅 {w}×{h}（识别为 {aspect}，要求 16:9）"
        checks.append(_check_item("video_16x9", vid_ok, vid_msg))

        tid_raw = payload.get("tid")
        try:
            tid_val = int(tid_raw or 0)
        except (TypeError, ValueError):
            tid_val = 0
        tid_ok = tid_val > 0 and (tid_val in BILIBILI_PARTITIONS or tid_val >= 1)
        tid_name = BILIBILI_PARTITIONS.get(tid_val, "自定义分区")
        checks.append(
            _check_item(
                "partition_tid",
                tid_ok,
                f"分区 TID={tid_val}（{tid_name}）" if tid_ok else "缺少有效的 B站分区 TID（推荐 231 计算机技术）",
            )
        )

        tag_min, tag_max = int(spec.get("tags_min", 3)), int(spec.get("tags_max", 10))
        checks.append(
            _check_item(
                "tags_3_to_10",
                tag_min <= len(tags) <= tag_max,
                f"B站标签 {len(tags)} 个（要求 {tag_min}–{tag_max} 个）",
            )
        )

        has_chapters = "00:00" in desc or any(
            isinstance(c, dict) and str(c.get("timestamp", "")).startswith("00:00")
            for c in (payload.get("chapters") or [])
        )
        checks.append(
            _check_item(
                "chapters_00_00",
                has_chapters,
                "简介已包含 00:00 章节时间戳" if has_chapters else "简介缺少 00:00 起始章节时间戳",
            )
        )

    errors = [c for c in checks if not c["passed"] and c["severity"] == "error"]
    warnings = [c for c in checks if not c["passed"] and c["severity"] == "warning"]
    passed = len(errors) == 0
    return {
        "platform": platform,
        "name": spec.get("name", platform),
        "passed": passed,
        "error_count": len(errors),
        "warning_count": len(warnings),
        "forbidden_hits": word_hits,
        "checks": checks,
    }


def validate_all_platforms(
    payloads: dict[str, dict[str, Any]],
    platforms: list[str] | None = None,
    forbidden_words: list[str] | None = None,
) -> dict[str, Any]:
    """Validate payloads for all requested platforms and return aggregated compliance report."""
    targets = [p for p in (platforms or list(PLATFORM_ORDER)) if p in PLATFORM_ORDER]
    reports: dict[str, dict[str, Any]] = {}
    for plat in targets:
        reports[plat] = validate_platform_payload(plat, payloads.get(plat) or {}, forbidden_words=forbidden_words)
    all_passed = all(r["passed"] for r in reports.values()) if reports else False
    return {
        "all_passed": all_passed,
        "passed_count": sum(1 for r in reports.values() if r["passed"]),
        "total_count": len(reports),
        "reports": reports,
    }
