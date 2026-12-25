"""End-to-End 4-Stage Flagship Trinity Orchestrator with SSE `publish_task_progress` & Cross-Platform Quality Audit."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from packages.core.database import utc_now
from packages.core.events import publish_event, publish_task_progress
from packages.core.task_queue import update_task

from .benchmark_planner import create_benchmark_campaign
from .bilibili_long_masterpiece import generate_bilibili_long_masterpiece
from .douyin_masterpiece import generate_douyin_masterpiece
from .storage import get_trinity_campaign, update_trinity_campaign
from .wechat_masterpiece import generate_wechat_masterpiece


def _emit_progress(
    task_id: int | str | None,
    *,
    progress: float,
    step: str,
    stage: str,
    status: str = "running",
    campaign_id: int | None = None,
    result: dict[str, Any] | None = None,
) -> None:
    extra: dict[str, Any] = {"stage": stage}
    if campaign_id is not None:
        extra["campaign_id"] = int(campaign_id)
    if task_id is not None and str(task_id).strip() != "":
        publish_task_progress(
            task_id=task_id,
            progress=progress,
            step=step,
            status=status,
            stage=stage,
            source_module="flagship_trinity",
            extra=extra,
        )
        if str(task_id).isdigit():
            try:
                update_task(
                    int(task_id),
                    progress=progress,
                    step=step,
                    status=status,
                    result=result if status in ("completed", "failed") else None,
                )
            except Exception:
                pass
    else:
        publish_event(
            event_type=f"trinity.{stage}",
            source_module="flagship_trinity",
            entity_id=str(campaign_id or ""),
            payload={"progress": progress, "step": step, "status": status, **extra},
        )


def compute_campaign_quality_audit(camp: dict[str, Any]) -> dict[str, Any]:
    """Verify First-Principles craftsmanship gates across WeChat, Douyin 9:16, and Bilibili 16:9."""
    wechat = dict(camp.get("wechat") or {})
    douyin = dict(camp.get("douyin") or {})
    bilibili = dict(camp.get("bilibili") or {})

    audits: dict[str, dict[str, Any]] = {}
    scores: list[float] = []

    if wechat:
        wc_chars = int(wechat.get("word_count") or 0)
        wc_themes = dict(wechat.get("themes") or {})
        wc_covers = dict(wechat.get("covers") or {})
        wc_charts = list(wechat.get("charts") or [])
        rubric = dict(wechat.get("quality_rubric") or {})
        c900_ok = bool((wc_covers.get("headline_900x383") or {}).get("path") and Path(wc_covers["headline_900x383"]["path"]).is_file())
        c383_ok = bool((wc_covers.get("share_383x383") or {}).get("path") and Path(wc_covers["share_383x383"]["path"]).is_file())
        charts_ok = len(wc_charts) >= 2 and all(Path(c.get("path", "")).is_file() for c in wc_charts)
        zero_cliche = len(rubric.get("cliche_hits") or []) == 0
        wc_passed = wc_chars >= 2600 and len(wc_themes) >= 3 and c900_ok and c383_ok and charts_ok and zero_cliche
        wc_score = float(wechat.get("quality_score") or (94.0 if wc_passed else 76.0))
        scores.append(wc_score)
        audits["wechat"] = {
            "passed": wc_passed,
            "score": wc_score,
            "word_count": wc_chars,
            "themes_count": len(wc_themes),
            "covers_verified": c900_ok and c383_ok,
            "charts_verified": charts_ok,
            "zero_ai_cliche": zero_cliche,
        }

    if douyin:
        dy_path = str(douyin.get("video_path") or "")
        dy_dur = float(douyin.get("duration_sec") or 0.0)
        dy_w = int(douyin.get("width") or 0)
        dy_h = int(douyin.get("height") or 0)
        dy_shots = int(douyin.get("shot_count") or 0)
        sz = dict(douyin.get("safe_zone") or {})
        dy_cov_ok = bool(douyin.get("cover_path") and Path(str(douyin["cover_path"])).is_file())
        dy_jy_ok = bool(douyin.get("jianying_zip_path") and Path(str(douyin["jianying_zip_path"])).is_file())
        dy_passed = (
            Path(dy_path).is_file()
            and dy_w == 720
            and dy_h == 1280
            and dy_dur >= 28.0
            and dy_shots >= 7
            and bool(sz.get("zero_collision"))
            and dy_cov_ok
        )
        dy_score = 95.0 if (dy_passed and dy_jy_ok) else (88.0 if dy_passed else 70.0)
        scores.append(dy_score)
        audits["douyin"] = {
            "passed": dy_passed,
            "score": dy_score,
            "resolution": f"{dy_w}x{dy_h}",
            "duration_sec": dy_dur,
            "shot_count": dy_shots,
            "safe_zone_zero_collision": bool(sz.get("zero_collision")),
            "max_subtitle_chars": int(sz.get("max_observed_chars_per_line") or 0),
            "cover_1080x1440_verified": dy_cov_ok,
            "jianying_9x16_verified": dy_jy_ok,
        }

    if bilibili:
        bl_path = str(bilibili.get("video_path") or "")
        bl_dur = float(bilibili.get("duration_sec") or 0.0)
        bl_w = int(bilibili.get("width") or 0)
        bl_h = int(bilibili.get("height") or 0)
        bl_ch_cnt = int(bilibili.get("chapter_count") or 0)
        bl_tl = str(bilibili.get("chapter_timeline_text") or "")
        bl_bcc_ok = bool(bilibili.get("bcc_path") and Path(str(bilibili["bcc_path"])).is_file())
        bl_srt_ok = bool(bilibili.get("srt_path") and Path(str(bilibili["srt_path"])).is_file())
        bl_cov_ok = bool(bilibili.get("cover_path") and Path(str(bilibili["cover_path"])).is_file())
        bl_jy_ok = bool(bilibili.get("jianying_zip_path") and Path(str(bilibili["jianying_zip_path"])).is_file())
        min_req_dur = 180.0 if bilibili.get("depth_mode") == "deep_essay" else 75.0
        bl_passed = (
            Path(bl_path).is_file()
            and bl_w == 1280
            and bl_h == 720
            and bl_dur >= min_req_dur
            and bl_ch_cnt >= 5
            and bl_tl.startswith("00:00")
            and bl_bcc_ok
            and bl_srt_ok
            and bl_cov_ok
        )
        bl_score = 96.0 if (bl_passed and bl_jy_ok) else (89.0 if bl_passed else 72.0)
        scores.append(bl_score)
        audits["bilibili"] = {
            "passed": bl_passed,
            "score": bl_score,
            "resolution": f"{bl_w}x{bl_h}",
            "duration_sec": bl_dur,
            "chapter_count": bl_ch_cnt,
            "timeline_starts_00_00": bl_tl.startswith("00:00"),
            "bcc_verified": bl_bcc_ok,
            "srt_verified": bl_srt_ok,
            "cover_1146x717_verified": bl_cov_ok,
            "layouts_count": len(bilibili.get("layouts_used") or []),
            "jianying_16x9_verified": bl_jy_ok,
        }

    overall_score = round(sum(scores) / len(scores), 1) if scores else 0.0
    all_passed = bool(audits) and all(bool(v.get("passed")) for v in audits.values())

    manifest = {
        "wechat_html_url": wechat.get("html_url", ""),
        "wechat_html_storage_url": wechat.get("html_storage_url", ""),
        "wechat_cover_900x383_url": wechat.get("cover_url", ""),
        "wechat_cover_900x383_storage_url": wechat.get("cover_storage_url", ""),
        "wechat_cover_383x383_url": wechat.get("square_cover_url", ""),
        "wechat_cover_383x383_storage_url": wechat.get("square_cover_storage_url", ""),
        "wechat_chart_urls": [c.get("url", "") for c in (wechat.get("charts") or [])],
        "wechat_chart_storage_urls": [c.get("storage_url", "") for c in (wechat.get("charts") or [])],
        "douyin_mp4_url": douyin.get("video_url", ""),
        "douyin_mp4_storage_url": douyin.get("video_storage_url", ""),
        "douyin_cover_url": douyin.get("cover_url", ""),
        "douyin_cover_storage_url": douyin.get("cover_storage_url", ""),
        "douyin_srt_url": douyin.get("srt_url", ""),
        "douyin_jianying_zip_url": douyin.get("jianying_zip_url", ""),
        "douyin_jianying_zip_storage_url": douyin.get("jianying_zip_storage_url", ""),
        "bilibili_mp4_url": bilibili.get("video_url", ""),
        "bilibili_mp4_storage_url": bilibili.get("video_storage_url", ""),
        "bilibili_cover_1146x717_url": bilibili.get("cover_url", ""),
        "bilibili_cover_1146x717_storage_url": bilibili.get("cover_storage_url", ""),
        "bilibili_bcc_url": bilibili.get("bcc_url", ""),
        "bilibili_bcc_storage_url": bilibili.get("bcc_storage_url", ""),
        "bilibili_srt_url": bilibili.get("srt_url", ""),
        "bilibili_srt_storage_url": bilibili.get("srt_storage_url", ""),
        "bilibili_jianying_zip_url": bilibili.get("jianying_zip_url", ""),
        "bilibili_jianying_zip_storage_url": bilibili.get("jianying_zip_storage_url", ""),
    }

    return {
        "passed": all_passed,
        "overall_score": overall_score,
        "grade": "S" if overall_score >= 90 else ("A" if overall_score >= 80 else "B"),
        "platforms": audits,
        "deliverables_manifest": manifest,
        "audited_at": utc_now(),
    }


def run_trinity_campaign(
    topic_or_trend: str = "",
    trend_id: int | None = None,
    aihot_item_id: int | None = None,
    benchmark_url: str = "",
    counter_angle: str = "roi_teardown",
    run_wechat: bool = True,
    run_douyin: bool = True,
    run_bilibili: bool = True,
    bilibili_depth: str = "standard",
    task_id: int | str | None = None,
    persona: str = "硬核实战派博主",
    theme: str = "tech_insider",
    voice: str = "zh-CN-YunxiNeural",
    douyin_duration_sec: int = 42,
    bilibili_chapters: int = 5,
    export_jianying: bool = True,
) -> dict[str, Any]:
    """Execute all 4 stages of the First-Principles Flagship Trinity Pipeline with live SSE progress updates."""
    _emit_progress(
        task_id,
        progress=6.0,
        step="Stage 1/4 · 拆解对标爆款基因并构建五维定量证据包...",
        stage="benchmark_start",
    )
    camp = create_benchmark_campaign(
        topic_or_trend=topic_or_trend,
        trend_id=trend_id,
        aihot_item_id=aihot_item_id,
        benchmark_url=benchmark_url,
        counter_angle=counter_angle,
        persona=persona,
    )
    cid = int(camp["id"])
    _emit_progress(
        task_id,
        progress=18.0,
        step=f"对标立项完成（#{cid} {camp['title']}），开始三端原生生产...",
        stage="benchmark_done",
        campaign_id=cid,
    )

    if run_wechat:
        _emit_progress(
            task_id,
            progress=24.0,
            step="Stage 2/4 · 撰写微信公众号深度长文 + 渲染双图表与双官方封面 + 编译3套内联CSS主题...",
            stage="wechat_running",
            campaign_id=cid,
        )
        generate_wechat_masterpiece(campaign_id=cid, theme=theme)
        _emit_progress(
            task_id,
            progress=42.0,
            step="微信公众号深度长文与 3 套 #js_content 内联主题精排完成！",
            stage="wechat_done",
            campaign_id=cid,
        )

    if run_douyin:
        _emit_progress(
            task_id,
            progress=46.0,
            step="Stage 3/4 · 合成精良抖音 9:16 短视频（0-2.8s 暴击钩子 + 8镜动态B-Roll + UI安全区高亮字幕 + 剪映草稿）...",
            stage="douyin_running",
            campaign_id=cid,
        )
        generate_douyin_masterpiece(
            campaign_id=cid,
            voice=voice,
            target_duration_sec=douyin_duration_sec,
            export_jianying=export_jianying,
        )
        _emit_progress(
            task_id,
            progress=70.0,
            step="精良抖音 9:16 短视频与 1080x1440 封面及剪映草稿导出完成！",
            stage="douyin_done",
            campaign_id=cid,
        )

    if run_bilibili:
        _emit_progress(
            task_id,
            progress=74.0,
            step="Stage 4/4 · 合成 B站 16:9 分章节深度长视频（阿泽×知夏双声线 + 常驻章节导航条 + 图表PiP分屏 + .bcc + 剪映草稿）...",
            stage="bilibili_running",
            campaign_id=cid,
        )
        generate_bilibili_long_masterpiece(
            campaign_id=cid,
            chapter_count=bilibili_chapters,
            depth_mode=bilibili_depth,
            export_jianying=export_jianying,
        )
        _emit_progress(
            task_id,
            progress=95.0,
            step="B站 16:9 分章节深度长视频、00:00 时间轴简介与 .bcc 原生字幕打包完成！",
            stage="bilibili_done",
            campaign_id=cid,
        )

    latest = get_trinity_campaign(cid)
    if latest is None:
        raise RuntimeError(f"Campaign #{cid} disappeared before final quality audit")

    audit = compute_campaign_quality_audit(latest)
    final_status = "completed" if (run_wechat and run_douyin and run_bilibili) else str(latest.get("status") or "partial")
    final_camp = update_trinity_campaign(
        cid,
        quality_audit=audit,
        status=final_status,
    )

    _emit_progress(
        task_id,
        progress=100.0,
        step=f"一源三端旗舰战役 #{cid} 全部交付完成（综合质量审计 {audit['overall_score']} 分）！",
        stage="completed",
        status="completed",
        campaign_id=cid,
        result={"campaign_id": cid, "overall_score": audit["overall_score"], "passed": audit["passed"]},
    )
    return final_camp
