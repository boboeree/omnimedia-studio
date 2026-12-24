"""Four-platform format compliance validator, auto-fixer, aspect-ratio adapter & bundle publisher."""
from __future__ import annotations

import json
import re
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from backend.config import COVERS_DIR, EXPORTS_DIR, FORBIDDEN_WORDS, PLATFORM_SPECS
from backend.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from backend.services.playwright_publishers import (
    cookie_status,
    generate_local_uploader_script,
    publish_wechat_draft_live,
)
from backend.services.video_composer import transcode_aspect_variant
from backend.services.video_extractor import probe_media
from backend.services.visual_generator import generate_cover


def _sanitize_forbidden(text: str) -> str:
    out = text or ""
    for bad, good in FORBIDDEN_WORDS.items():
        out = out.replace(bad, good)
    return out


def _find_forbidden(text: str) -> List[str]:
    return [w for w in FORBIDDEN_WORDS if w in (text or "")]


def _fix_channels_short_title(raw: str) -> str:
    clean = re.sub(r"[^\u4e00-\u9fffa-zA-Z0-9\s]", "", raw or "")
    clean = re.sub(r"\s+", "", clean)
    if len(clean) > 16:
        clean = clean[:16]
    if len(clean) < 6:
        clean = (clean + "深度避坑拆解")[:12]
    return clean


def _ratio_matches(width: int, height: int, target_ratio: str) -> bool:
    if width <= 0 or height <= 0:
        return False
    actual = width / height
    expected_map = {"9:16": 9 / 16, "3:4": 3 / 4, "16:9": 16 / 9, "2.35:1": 2.35}
    exp = expected_map.get(target_ratio, actual)
    return abs(actual - exp) <= 0.14


def build_default_payloads(article: Dict[str, Any] | None, video: Dict[str, Any] | None) -> Dict[str, Dict[str, Any]]:
    base_title = (article or {}).get("title") or (video or {}).get("title") or "AI 热点深度拆解与避坑实操"
    short_title = (video or {}).get("short_title") or _fix_channels_short_title(base_title)
    base_digest = (article or {}).get("digest") or "跳出二手洗稿，用一手信源与算账视角讲清底层逻辑。"
    v_path = (video or {}).get("video_path") or ""
    srt_path = (video or {}).get("srt_path") or ""
    a_cover = (article or {}).get("cover_path") or ""
    v_cover = (video or {}).get("cover_path") or ""

    return {
        "wechat_mp": {
            "title": base_title[:64],
            "digest": base_digest[:120],
            "author": "声浪观察局",
            "cover_path": a_cover,
            "html": (article or {}).get("wechat_html") or "",
            "markdown": (article or {}).get("markdown_content") or "",
        },
        "douyin": {
            "title": base_title[:52],
            "description": f"{base_digest} 你怎么看？评论区聊聊 👇",
            "tags": ["AI前沿", "效率工具", "认知升级", "自媒体运营"],
            "video_path": v_path,
            "cover_path": v_cover,
        },
        "wechat_channels": {
            "short_title": short_title,
            "description": f"{base_digest} 收藏备用，转给正在关注这件事的朋友。",
            "tags": ["干货分享", "趋势洞察", "实操指南"],
            "video_path": v_path,
            "cover_path": v_cover,
        },
        "bilibili": {
            "title": base_title[:75],
            "partition_tid": 95,
            "partition_name": "数码科技",
            "tags": ["AI", "热点解读", "工具效率", "职场成长", "深度拆解"],
            "description": (
                f"{base_digest}\n\n【章节时间轴】\n00:00 黄金钩子与问题提出\n00:08 一手信源事实还原\n"
                "00:18 差异化视角深度拆解\n00:28 普通人避坑与行动清单"
            ),
            "video_path": v_path,
            "cover_path": v_cover,
            "srt_path": srt_path,
        },
    }


def validate_platform(platform: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    spec = PLATFORM_SPECS.get(platform, {})
    checks: List[Dict[str, Any]] = []

    def add_check(name: str, ok: bool, detail: str, fixable: bool = True) -> None:
        checks.append({"name": name, "passed": bool(ok), "detail": detail, "fixable": fixable})

    if platform == "wechat_mp":
        title = str(payload.get("title") or "")
        digest = str(payload.get("digest") or "")
        html_str = str(payload.get("html") or "")
        cover = str(payload.get("cover_path") or "")
        add_check("标题字数 (1-64字)", 1 <= len(title) <= 64, f"当前 {len(title)} 字")
        add_check("摘要字数 (≤120字)", 1 <= len(digest) <= 120, f"当前 {len(digest)} 字")
        add_check("微信内联 CSS 样式", ('style="' in html_str) and ("<script" not in html_str.lower()), "已注入纯内联样式且无脚本" if 'style="' in html_str else "缺少内联 HTML 排版")
        forb = _find_forbidden(title + digest + html_str)
        add_check("广告法违禁词扫描", len(forb) == 0, "未检出极限词" if not forb else f"检出：{', '.join(forb)}")
        if cover and Path(cover).exists():
            info = probe_media(cover)
            add_check("首图尺寸 (2.35:1 · 900×383)", _ratio_matches(info["width"], info["height"], "2.35:1"), f"当前 {info['width']}×{info['height']}")
        else:
            add_check("首图存在性 (900×383)", False, "尚未生成公众号首图")

    elif platform == "douyin":
        title = str(payload.get("title") or "")
        desc = str(payload.get("description") or "")
        tags = payload.get("tags") or []
        vp = str(payload.get("video_path") or "")
        add_check("标题长度 (≤55字)", 1 <= len(title) <= 55, f"当前 {len(title)} 字")
        add_check("话题标签数 (3-5个)", 3 <= len(tags) <= 5, f"当前 {len(tags)} 个")
        forb = _find_forbidden(title + desc)
        add_check("违禁极限词扫描", len(forb) == 0, "合规通过" if not forb else f"检出：{', '.join(forb)}")
        if vp and Path(vp).exists():
            vi = probe_media(vp)
            add_check("视频编码 (H.264/AAC)", vi.get("video_codec") == "h264" and vi.get("has_audio"), f"{vi.get('video_codec')}/{vi.get('audio_codec')} {vi.get('duration')}s")
            add_check("视频画幅 (9:16 竖屏)", _ratio_matches(vi["width"], vi["height"], "9:16"), f"实测 {vi['width']}×{vi['height']}")
        else:
            add_check("视频文件就绪", False, "未绑定已合成视频", fixable=False)

    elif platform == "wechat_channels":
        st = str(payload.get("short_title") or "")
        desc = str(payload.get("description") or "")
        vp = str(payload.get("video_path") or "")
        cp = str(payload.get("cover_path") or "")
        bad_punc = bool(re.search(r"[!！?？@#$%^&*()\[\]{}<>~]", st))
        add_check("短标题规范 (6-16字且无敏感标点)", 6 <= len(st) <= 16 and not bad_punc, f"当前「{st}」({len(st)}字)")
        add_check("描述字数 (≤1000字)", len(desc) <= 1000, f"当前 {len(desc)} 字")
        forb = _find_forbidden(st + desc)
        add_check("夸大营销词拦截", len(forb) == 0, "合规通过" if not forb else f"检出：{', '.join(forb)}")
        if vp and Path(vp).exists():
            vi = probe_media(vp)
            add_check("视频画幅 (3:4 或 9:16)", _ratio_matches(vi["width"], vi["height"], "3:4") or _ratio_matches(vi["width"], vi["height"], "9:16"), f"实测 {vi['width']}×{vi['height']}")
            add_check("视频编码 (H.264/AAC)", vi.get("video_codec") == "h264" and vi.get("has_audio"), f"{vi.get('video_codec')}/{vi.get('audio_codec')}")
        else:
            add_check("视频文件就绪", False, "未绑定已合成视频", fixable=False)
        if cp and Path(cp).exists():
            sz_mb = Path(cp).stat().st_size / (1024 * 1024)
            add_check("封面体积 (≤2MB)", sz_mb <= 2.0, f"当前 {sz_mb:.2f} MB")
        else:
            add_check("封面就绪 (3:4)", False, "待生成视频号封面")

    elif platform == "bilibili":
        title = str(payload.get("title") or "")
        desc = str(payload.get("description") or "")
        tags = payload.get("tags") or []
        tid = int(payload.get("partition_tid") or 0)
        vp = str(payload.get("video_path") or "")
        add_check("标题字数 (≤80字)", 1 <= len(title) <= 80, f"当前 {len(title)} 字")
        add_check("必选投稿分区 TID", tid > 0, f"分区 TID: {tid}" if tid > 0 else "未选择分区")
        add_check("标签规范 (3-10个且≤20字)", 3 <= len(tags) <= 10 and all(len(t) <= 20 for t in tags), f"当前 {len(tags)} 个标签")
        add_check("简介含章节时间轴 (00:00)", "00:00" in desc, "已包含章节导航" if "00:00" in desc else "建议补充 00:00 章节")
        if vp and Path(vp).exists():
            vi = probe_media(vp)
            add_check("视频画幅 (16:9 横屏)", _ratio_matches(vi["width"], vi["height"], "16:9"), f"实测 {vi['width']}×{vi['height']}")
            add_check("视频编码 (H.264/AAC)", vi.get("video_codec") == "h264" and vi.get("has_audio"), f"{vi.get('video_codec')}/{vi.get('audio_codec')}")
        else:
            add_check("视频文件就绪", False, "未绑定已合成视频", fixable=False)

    passed = all(c["passed"] for c in checks)
    return {
        "platform": platform,
        "platform_name": spec.get("name", platform),
        "passed": passed,
        "checks": checks,
        "passed_count": sum(1 for c in checks if c["passed"]),
        "total_checks": len(checks),
    }


def autofix_platform(platform: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Automatically repair forbidden words, lengths, tags, cover ratios, and video aspect variants."""
    fixed = dict(payload)
    uid = uuid.uuid4().hex[:6]

    if platform == "wechat_mp":
        fixed["title"] = _sanitize_forbidden(str(fixed.get("title") or "AI热点深度拆解"))[:64]
        fixed["digest"] = _sanitize_forbidden(str(fixed.get("digest") or "跳出二手洗稿，看清一手趋势与实操清单。"))[:120]
        fixed["html"] = _sanitize_forbidden(str(fixed.get("html") or ""))
        if not fixed["html"]:
            fixed["html"] = f'<section style="font-size:15px;line-height:1.8;"><p style="margin:0 0 12px;">{fixed["digest"]}</p></section>'
        cp = str(fixed.get("cover_path") or "")
        need_cover = not cp or not Path(cp).exists()
        if not need_cover:
            ci = probe_media(cp)
            need_cover = not _ratio_matches(ci["width"], ci["height"], "2.35:1")
        if need_cover:
            out_c = COVERS_DIR / f"autofix_wechat_{uid}.png"
            generate_cover(fixed["title"], fixed["digest"][:34], "公众号首图", ratio="2.35:1", theme="vermilion", out_path=out_c)
            fixed["cover_path"] = str(out_c)

    elif platform == "douyin":
        fixed["title"] = _sanitize_forbidden(str(fixed.get("title") or ""))[:55]
        fixed["description"] = _sanitize_forbidden(str(fixed.get("description") or ""))[:990]
        tags = [str(t).strip()[:16] for t in (fixed.get("tags") or []) if str(t).strip()]
        while len(tags) < 3:
            tags.append(["AI热点", "效率工具", "认知提升"][len(tags)])
        fixed["tags"] = tags[:5]
        vp = str(fixed.get("video_path") or "")
        if vp and Path(vp).exists():
            vi = probe_media(vp)
            if not _ratio_matches(vi["width"], vi["height"], "9:16"):
                out_v = EXPORTS_DIR / f"douyin_9x16_{uid}.mp4"
                transcode_aspect_variant(Path(vp), "9:16", out_v)
                fixed["video_path"] = str(out_v)
        out_c = COVERS_DIR / f"autofix_douyin_{uid}.png"
        generate_cover(fixed["title"], "抖音竖版 · 反同质化快评", "9:16 封面", ratio="9:16", theme="vermilion", out_path=out_c)
        fixed["cover_path"] = str(out_c)

    elif platform == "wechat_channels":
        fixed["short_title"] = _fix_channels_short_title(_sanitize_forbidden(str(fixed.get("short_title") or fixed.get("title") or "")))
        fixed["description"] = _sanitize_forbidden(str(fixed.get("description") or ""))[:990]
        vp = str(fixed.get("video_path") or "")
        if vp and Path(vp).exists():
            vi = probe_media(vp)
            if not _ratio_matches(vi["width"], vi["height"], "3:4"):
                out_v = EXPORTS_DIR / f"channels_3x4_{uid}.mp4"
                transcode_aspect_variant(Path(vp), "3:4", out_v)
                fixed["video_path"] = str(out_v)
        out_c = COVERS_DIR / f"autofix_channels_{uid}.png"
        generate_cover(fixed["short_title"], "视频号 3:4 原创精选", "视频号封面", ratio="3:4", theme="emerald", out_path=out_c)
        fixed["cover_path"] = str(out_c)

    elif platform == "bilibili":
        fixed["title"] = _sanitize_forbidden(str(fixed.get("title") or ""))[:80]
        if not fixed.get("partition_tid"):
            fixed["partition_tid"] = 95
            fixed["partition_name"] = "数码科技"
        tags = [str(t).strip()[:20] for t in (fixed.get("tags") or []) if str(t).strip()]
        while len(tags) < 3:
            tags.append(["AI", "深度解读", "干货分享"][len(tags)])
        fixed["tags"] = tags[:10]
        desc = _sanitize_forbidden(str(fixed.get("description") or ""))
        if "00:00" not in desc:
            desc += "\n\n【章节时间轴】\n00:00 开场钩子\n00:10 核心拆解\n00:25 总结与建议"
        fixed["description"] = desc[:1990]
        vp = str(fixed.get("video_path") or "")
        if vp and Path(vp).exists():
            vi = probe_media(vp)
            if not _ratio_matches(vi["width"], vi["height"], "16:9"):
                out_v = EXPORTS_DIR / f"bilibili_16x9_{uid}.mp4"
                transcode_aspect_variant(Path(vp), "16:9", out_v)
                fixed["video_path"] = str(out_v)
        out_c = COVERS_DIR / f"autofix_bilibili_{uid}.png"
        generate_cover(fixed["title"], "B站横版 · 深度算账与避坑", "16:9 封面", ratio="16:9", theme="slate", out_path=out_c)
        fixed["cover_path"] = str(out_c)

    return fixed


async def execute_omni_publish(
    payloads: Dict[str, Dict[str, Any]],
    platforms: List[str] | None = None,
    article_id: int = 0,
    video_id: int = 0,
    auto_fix_before_publish: bool = True,
) -> Dict[str, Any]:
    """Validate, auto-adapt variants, optionally push live APIs, and package a complete omni-platform ZIP."""
    targets = platforms or ["wechat_mp", "douyin", "wechat_channels", "bilibili"]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    zip_path = EXPORTS_DIR / f"omnimedia_publish_bundle_{stamp}.zip"

    manifest: Dict[str, Any] = {"generated_at": utc_now(), "platforms": {}}
    reports: Dict[str, Dict[str, Any]] = {}
    job_records: List[Dict[str, Any]] = []
    cookies = cookie_status()

    with zipfile.ZipFile(str(zip_path), "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for pf in targets:
            pl = dict(payloads.get(pf) or {})
            if auto_fix_before_publish:
                pl = autofix_platform(pf, pl)
            rep = validate_platform(pf, pl)
            reports[pf] = rep

            logs = [f"[{utc_now()}] 完成 {PLATFORM_SPECS.get(pf, {}).get('name', pf)} 规范校验 ({rep['passed_count']}/{rep['total_checks']})"]
            mode = "sandbox_bundle"
            status = "packaged_ready" if rep["passed"] else "needs_review"

            if pf == "wechat_mp":
                if pl.get("html"):
                    zf.writestr("wechat_mp/article.html", pl["html"])
                if pl.get("markdown"):
                    zf.writestr("wechat_mp/article.md", pl["markdown"])
                cp = str(pl.get("cover_path") or "")
                if cp and Path(cp).exists():
                    zf.write(cp, "wechat_mp/cover_900x383.png")
                live_res = await publish_wechat_draft_live(pl.get("title", ""), pl.get("digest", ""), pl.get("html", ""))
                if live_res.get("live"):
                    mode = "live_api"
                    status = "published_draft"
                    logs.append(f"[LIVE] {live_res['message']} media_id={live_res.get('media_id')}")
                else:
                    logs.append(f"[BUNDLE] {live_res.get('reason')}")
                manifest["platforms"][pf] = {
                    "title": pl.get("title", ""),
                    "digest": pl.get("digest", ""),
                    "article_file": "wechat_mp/article.html",
                    "cover_file": "wechat_mp/cover_900x383.png",
                }
            else:
                vp = str(pl.get("video_path") or "")
                cp = str(pl.get("cover_path") or "")
                sp = str(pl.get("srt_path") or "")
                v_arc = f"{pf}/video.mp4"
                c_arc = f"{pf}/cover.png"
                if vp and Path(vp).exists():
                    zf.write(vp, v_arc)
                    logs.append(f"[MEDIA] 已封装平台专属视频 {v_arc}")
                if cp and Path(cp).exists():
                    zf.write(cp, c_arc)
                if sp and Path(sp).exists():
                    zf.write(sp, f"{pf}/subtitles.srt")
                if cookies.get(pf):
                    mode = "playwright_cookie"
                    logs.append(f"[COOKIE] 检测到已保存 {pf} Cookie，可运行 run_local_upload.py 直接上传")
                manifest["platforms"][pf] = {
                    "title": pl.get("title") or pl.get("short_title", ""),
                    "short_title": pl.get("short_title", ""),
                    "description": pl.get("description", ""),
                    "tags": pl.get("tags", []),
                    "partition_tid": pl.get("partition_tid"),
                    "video_file": v_arc,
                    "cover_file": c_arc,
                }

            with get_conn() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO publish_jobs (content_type, content_id, platform, mode, adapted_payload_json, compliance_passed, compliance_report_json, bundle_path, status, log_text, created_at)
                    VALUES ('omni', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        video_id or article_id,
                        pf,
                        mode,
                        json.dumps({k: v for k, v in pl.items() if k not in ("html", "markdown")}, ensure_ascii=False),
                        1 if rep["passed"] else 0,
                        json.dumps(rep, ensure_ascii=False),
                        str(zip_path),
                        status,
                        "\n".join(logs),
                        utc_now(),
                    ),
                )
                job_records.append(row_to_dict(conn.execute("SELECT * FROM publish_jobs WHERE id = ?", (cur.lastrowid,)).fetchone()) or {})

        zf.writestr("publish_manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        zf.writestr("run_local_upload.py", generate_local_uploader_script(manifest))

    return {
        "bundle_url": f"/media/exports/{zip_path.name}",
        "bundle_path": str(zip_path),
        "bundle_size_bytes": zip_path.stat().st_size,
        "all_passed": all(r["passed"] for r in reports.values()),
        "reports": reports,
        "jobs": job_records,
    }


def list_publish_jobs(limit: int = 20) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = rows_to_dicts(conn.execute("SELECT * FROM publish_jobs ORDER BY id DESC LIMIT ?", (limit,)).fetchall())
    for r in rows:
        bp = r.get("bundle_path") or ""
        if bp and Path(bp).exists():
            r["bundle_url"] = f"/media/exports/{Path(bp).name}"
    return rows
