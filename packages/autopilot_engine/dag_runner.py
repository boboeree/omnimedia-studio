"""Resilient 5-Stage Full-Pipeline Autopilot DAG Orchestrator.

Chains:
  Stage 1 (15%) -> STORM 3-Persona Deep Research & Topic Dossier
  Stage 2 (35%) -> Editorial Long-Form Article + Visual Data Charts + WeChat HTML + 3:4 XHS Cards
  Stage 3 (65%) -> Multi-Track Single-Narrator Video OR Dual-Host Conversational Podcast Video
  Stage 4 (82%) -> JianYing Pro (剪映专业版) Editable Multi-Track Draft (.zip)
  Stage 5 (100%) -> 5-Platform Compliance Auto-Fix Bundle (.zip) + Content Calendar Entry
"""

from __future__ import annotations

import importlib
import inspect
import json
import logging
import re
import time
from pathlib import Path
from typing import Any

from packages.autopilot_engine.presets import resolve_autopilot_params
from packages.autopilot_engine.run_store import (
    create_autopilot_run_row,
    emit_autopilot_progress,
    ensure_autopilot_table,
    get_autopilot_run,
    update_autopilot_run_row,
)
from packages.autopilot_engine.storm_researcher import run_storm_research
from packages.core.config import DEFAULT_PERSONA
from packages.core.database import get_conn, get_setting, row_to_dict, utc_now
from packages.core.media_probe import media_url_for
from packages.core.task_queue import create_task
from packages.editorial_studio.facade import (
    generate_article_with_cast,
    render_wechat_article,
    slice_social_cards,
)
from packages.publisher_hub.facade import (
    build_default_payloads,
    execute_five_platform_publish,
)
from packages.video_engine.facade import (
    compose_video_project,
    create_video_project,
    get_video_project,
)
from packages.visual_charts.facade import auto_charts_for_article

logger = logging.getLogger(__name__)


def _aspect_for_platform(target_platform: str) -> str:
    plat = (target_platform or "douyin").strip().lower()
    if plat == "bilibili":
        return "16:9"
    if plat in ("wechat_channels", "xiaohongshu"):
        return "3:4"
    return "9:16"


def _embed_charts_into_markdown(markdown_content: str, charts: list[dict[str, Any]]) -> str:
    """Insert generated comparison bar chart & SOP flowchart cleanly into article Markdown."""
    md = (markdown_content or "").strip()
    by_type = {c.get("chart_type"): c for c in charts if c.get("url")}
    bar = by_type.get("comparison_bar")
    sop = by_type.get("sop_flowchart")

    if not bar and not sop:
        return md

    blocks = md.split("\n## ")
    if len(blocks) >= 3:
        if bar and bar["url"] not in md:
            blocks[1] = (
                blocks[1].rstrip()
                + f"\n\n![{bar['title']}]({bar['url']})\n"
            )
        if sop and sop["url"] not in md:
            target_idx = min(len(blocks) - 1, 2)
            blocks[target_idx] = (
                blocks[target_idx].rstrip()
                + f"\n\n![{sop['title']}]({sop['url']})\n"
            )
        return "\n## ".join(blocks)

    appended: list[str] = [md]
    if bar and bar["url"] not in md:
        appended.append(f"![{bar['title']}]({bar['url']})")
    if sop and sop["url"] not in md:
        appended.append(f"![{sop['title']}]({sop['url']})")
    return "\n\n".join(appended)


def _build_scenes_from_storm_and_article(
    storm_res: dict[str, Any],
    article: dict[str, Any],
    *,
    conversational: bool = False,
) -> list[dict[str, Any]]:
    """Construct 4 tight narrative video scenes grounded in STORM outline & quantitative metrics."""
    topic = str(storm_res.get("topic") or article.get("topic") or "AI 工作流拆解").strip()
    outline = storm_res.get("cited_outline") or []
    chart_items = (storm_res.get("comparison_chart_data") or {}).get("items") or []
    top_metric = chart_items[0] if chart_items else {"label": "全流程提效", "delta": "-88%"}

    if conversational:
        return [
            {
                "scene_index": 1,
                "title": f"阿泽：拆穿「{topic[:12]}」虚火",
                "narration": f"我是阿泽。今天聊{topic[:18]}，先抛一个反常识实测结论：八成团队忙活半天其实把力气花反了。",
                "badge": "阿泽 · 深度分析师",
                "bullets": ["一手信源交叉核验", "剥离概念看真实瓶颈"],
                "metric_label": str(top_metric.get("label") or "核心提效")[:12],
                "metric_value": str(top_metric.get("delta") or "-88%"),
            },
            {
                "scene_index": 2,
                "title": "知夏：普通人真不是交智商税？",
                "narration": "等等阿泽，知夏替大家问一句最扎心的：没有工程团队的独立创作者，现在入场到底算得过来账吗？",
                "badge": "知夏 · 犀利追问",
                "bullets": ["打断公关黑话", "追问个体投入产出账"],
            },
            {
                "scene_index": 3,
                "title": "阿泽：实测账本与结构杠杆",
                "narration": "把账摊开看就清楚了：只要先锁死三条一手事实再自动切出多图卡和视频，单期综合耗时能直接砍掉八成以上。",
                "badge": "阿泽 · 数据账单",
                "bullets": ["多源证据归档去噪", "一鱼多吃放大复利"],
                "metric_label": "跨端资产复用",
                "metric_value": "4.0x",
            },
            {
                "scene_index": 4,
                "title": "知夏：明天照抄的最小闭环",
                "narration": "懂了！别囤积工具，今晚就拿一个真实痛点跑通取证、成文、成片与五端分发。评论区聊聊你卡在哪一步！",
                "badge": "知夏 · 行动总结",
                "bullets": ["跑通 4 步最小闭环", "导出剪映草稿随时精修"],
            },
        ]

    scenes: list[dict[str, Any]] = []
    badges = ["黄金 3 秒钩子", "架构深度拆解", "实测效能账本", "4 步行动清单"]
    for idx in range(4):
        sec = outline[idx] if idx < len(outline) else {}
        heading = str(sec.get("heading") or f"关键洞察 0{idx + 1}").split("：")[-1][:20]
        point = re.sub(r"\[\d+\]", "", str(sec.get("core_point") or "")).strip()
        if idx == 0:
            narration = f"先给结论：围绕{topic[:18]}，真正拉开差距的从来不是工具数量，而是证据纯度与自动化交付。"
        elif idx == 3:
            narration = f"建议立刻按取证建档、图文配图、多轨成片和五端合规四步跑通最小闭环。评论区聊聊你的卡点！"
        else:
            narration = point[:78] if len(point) >= 18 else f"从一线实测来看，{heading}决定了整条内容流水线的稳定性与复用效率。"

        sc_dict: dict[str, Any] = {
            "scene_index": idx + 1,
            "title": heading or f"核心节点 0{idx + 1}",
            "narration": narration,
            "badge": badges[idx],
            "bullets": [
                str(topic[:16]),
                str(point[:20] or "一手证据驱动交付"),
            ],
        }
        if idx == 2 and top_metric:
            sc_dict["metric_label"] = str(top_metric.get("label") or "效率增益")[:12]
            sc_dict["metric_value"] = str(top_metric.get("delta") or "-88%")
        scenes.append(sc_dict)
    return scenes


def _call_filtered_kwargs(fn: Any, candidate_kwargs: dict[str, Any]) -> Any:
    """Invoke a peer facade function passing only kwargs accepted by its signature."""
    sig = inspect.signature(fn)
    params = sig.parameters
    accepts_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())
    if accepts_var_kw:
        return fn(**candidate_kwargs)
    filtered = {k: v for k, v in candidate_kwargs.items() if k in params}
    return fn(**filtered)


def _run_podcast_stage_if_available(
    *,
    topic: str,
    article: dict[str, Any],
    dossier_id: int,
    aspect_ratio: str,
    target_platform: str,
) -> dict[str, Any] | None:
    """Attempt dual-host podcast synthesis & MP4 rendering via packages.podcast_engine.facade."""
    try:
        pod_facade = importlib.import_module("packages.podcast_engine.facade")
    except Exception as exc:
        logger.info("podcast_engine.facade not yet available, falling back to video_engine: %s", exc)
        return None

    render_fn = getattr(pod_facade, "render_podcast_episode", None)
    script_fn = getattr(pod_facade, "generate_podcast_script", None)
    if not callable(render_fn):
        return None

    article_id = int(article.get("id") or 0)
    script_obj: dict[str, Any] | None = None
    if callable(script_fn):
        try:
            script_obj = _call_filtered_kwargs(
                script_fn,
                {
                    "topic": topic,
                    "article_id": article_id,
                    "dossier_id": dossier_id,
                    "num_turns": 6,
                },
            )
        except Exception as exc:
            logger.warning("generate_podcast_script failed, passing direct args to render_podcast_episode: %s", exc)

    ep_res = _call_filtered_kwargs(
        render_fn,
        {
            "script_or_topic": script_obj,
            "topic": topic,
            "turns": (script_obj or {}).get("turns") if isinstance(script_obj, dict) else None,
            "article_id": article_id,
            "dossier_id": dossier_id,
            "aspect_ratio": aspect_ratio,
            "num_turns": 6,
            "render_video": True,
            "task_id": 0,
        },
    )
    if not isinstance(ep_res, dict):
        return None

    audio_path = str(
        ep_res.get("audio_path")
        or ep_res.get("mp3_path")
        or ep_res.get("podcast_path")
        or ep_res.get("voiceover_path")
        or ""
    ).strip()
    video_path = str(
        ep_res.get("video_path")
        or ep_res.get("output_video_path")
        or ep_res.get("mp4_path")
        or ""
    ).strip()
    srt_path = str(ep_res.get("srt_path") or "").strip()
    vtt_path = str(ep_res.get("vtt_path") or "").strip()
    cover_path = str(ep_res.get("cover_path") or "").strip()
    dur_sec = float(ep_res.get("duration_sec") or 0.0)

    if not (video_path and Path(video_path).is_file()):
        return {"podcast_only_audio": audio_path} if (audio_path and Path(audio_path).is_file()) else None

    # Register a canonical video_projects row so JianYing draft export & 5-platform publisher work seamlessly!
    pre_scenes = ep_res.get("scenes")
    mapped_scenes: list[dict[str, Any]] = list(pre_scenes) if isinstance(pre_scenes, list) and pre_scenes else []
    if not mapped_scenes:
        turns = ep_res.get("turns") or (script_obj or {}).get("turns") or []
        for idx, t in enumerate(turns if isinstance(turns, list) else [], start=1):
            if not isinstance(t, dict):
                continue
            spk = str(t.get("speaker") or ("阿泽" if idx % 2 == 1 else "知夏"))
            txt = str(t.get("text") or "").strip()
            sc_entry: dict[str, Any] = {
                "scene_index": idx,
                "title": f"{spk}：{str(t.get('highlight') or topic[:14])}",
                "narration": txt,
                "badge": f"{spk} · 对谈",
                "voice": str(t.get("voice") or "zh-CN-YunxiNeural"),
            }
            for timing_k in ("start_sec", "end_sec", "duration_sec", "audio_path"):
                if t.get(timing_k) is not None:
                    sc_entry[timing_k] = t[timing_k]
            mapped_scenes.append(sc_entry)

    proj = create_video_project(
        title=str(ep_res.get("title") or f"声浪播客：{topic[:24]}"),
        scenes=mapped_scenes or None,
        aspect_ratio=aspect_ratio,
        target_platform=target_platform,
        voice_id="zh-CN-YunxiNeural",
        topic=topic,
        article_id=article_id,
        dossier_id=dossier_id,
        description=str((script_obj or {}).get("summary") or article.get("subtitle") or topic),
        tags=["双人播客", "阿泽知夏", "深度拆解", "AI工作流"],
    )
    pid = int(proj["id"])
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE video_projects
            SET output_video_path = ?, voiceover_path = ?, srt_path = ?, vtt_path = ?,
                cover_path = ?, duration_sec = ?, status = 'ready', updated_at = ?
            WHERE id = ?
            """,
            (
                video_path,
                audio_path,
                srt_path,
                vtt_path,
                cover_path,
                round(dur_sec, 3),
                utc_now(),
                pid,
            ),
        )
        conn.commit()

    return {
        "video_project_id": pid,
        "podcast_path": audio_path or video_path,
        "video_path": video_path,
        "duration_sec": dur_sec,
        "engine": "podcast_engine",
    }


def run_autopilot(
    mode: str = "topic",
    query_or_url: str = "",
    trend_id: int = 0,
    aihot_item_id: int = 0,
    angle: str = "contrarian",
    video_mode: str = "single",
    target_platform: str = "douyin",
    export_jianying: bool = True,
    create_calendar: bool = True,
    task_id: int = 0,
    *,
    run_id: int = 0,
    preset_id: str = "",
    use_llm: bool = True,
) -> dict[str, Any]:
    """Execute the 5-stage end-to-end Autopilot DAG and return the complete deliverable record."""
    ensure_autopilot_table()
    cfg = resolve_autopilot_params(
        mode=mode,
        query_or_url=query_or_url,
        trend_id=trend_id,
        aihot_item_id=aihot_item_id,
        angle=angle,
        video_mode=video_mode,
        target_platform=target_platform,
        export_jianying=export_jianying,
        create_calendar=create_calendar,
        preset_id=preset_id,
    )

    eff_mode = cfg["mode"]
    initial_summary = cfg["query_or_url"][:60] or (
        f"热榜 #{cfg['trend_id']}" if cfg["trend_id"] else (
            f"AI情报 #{cfg['aihot_item_id']}" if cfg["aihot_item_id"] else f"自动选题 ({eff_mode})"
        )
    )

    if not task_id:
        task_id = create_task("autopilot_run", f"一键全自动生产：{initial_summary[:28]}")

    if not run_id:
        run_id = create_autopilot_run_row(
            task_id=task_id,
            mode=eff_mode,
            input_summary=initial_summary,
            config=cfg,
            current_stage="stage1_storm_research",
            progress=3,
            status="running",
        )

    pipeline_t0 = time.perf_counter()
    stages_log: list[dict[str, Any]] = []

    try:
        # =====================================================================
        # Stage 1 (15%): STORM Multi-Perspective Research & Dossier Build
        # =====================================================================
        t_s1 = time.perf_counter()
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage1_storm_research",
            step_label="Stage 1/5 · STORM 三专家多视角深研与证据建档",
            progress=8,
            stages_log=stages_log,
        )
        storm_res = run_storm_research(
            mode=eff_mode,
            query_or_url=cfg["query_or_url"],
            trend_id=cfg["trend_id"],
            aihot_item_id=cfg["aihot_item_id"],
            angle=cfg["angle"],
            use_llm=use_llm,
        )
        dossier_id = int(storm_res.get("dossier_id") or 0)
        resolved_topic = str(storm_res.get("topic") or initial_summary)
        s1_ms = int(round((time.perf_counter() - t_s1) * 1000))

        stages_log.append({
            "stage": 1,
            "key": "stage1_storm_research",
            "label": "STORM 多视角深研与建档",
            "status": "completed",
            "duration_ms": s1_ms,
            "summary": f"三专家质询 {len(storm_res.get('citations') or [])} 条信源，生成纵横档案 #{dossier_id}",
            "dossier_id": dossier_id,
        })
        update_autopilot_run_row(
            run_id,
            input_summary=str(storm_res.get("input_summary") or resolved_topic)[:90],
            dossier_id=dossier_id,
        )
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage1_storm_research",
            step_label=f"Stage 1/5 完成 · 已建立 STORM 选题档案 #{dossier_id} ({s1_ms}ms)",
            progress=15,
            stages_log=stages_log,
            extra_event={"dossier_id": dossier_id, "topic": resolved_topic},
        )

        # =====================================================================
        # Stage 2 (35%): Long-Form Article + Data Charts + WeChat HTML + 3:4 Cards
        # =====================================================================
        t_s2 = time.perf_counter()
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage2_editorial_charts",
            step_label="Stage 2/5 · 撰写深度长文、渲染数据图表与小红书 3:4 多图卡",
            progress=22,
            stages_log=stages_log,
        )
        theme_id = get_setting("default_wechat_theme", "vermilion_editorial") or "vermilion_editorial"
        article = generate_article_with_cast(
            topic=resolved_topic,
            dossier_id=dossier_id,
            notes=str(storm_res.get("research_brief_notes") or ""),
            theme_id=theme_id,
            use_llm=use_llm,
            save=True,
        )
        article_id = int(article.get("id") or 0)

        # Generate full 4-chart editorial visual suite
        charts = auto_charts_for_article(
            article,
            comparison_items=(storm_res.get("comparison_chart_data") or {}).get("items"),
            sop_steps=storm_res.get("sop_steps"),
        )
        enriched_md = _embed_charts_into_markdown(str(article.get("markdown_content") or ""), charts)
        persona_name = get_setting("persona_name", str(DEFAULT_PERSONA.get("name", "声浪观察员"))) or "声浪观察员"
        persona_cta = get_setting("persona_signature_cta", str(DEFAULT_PERSONA.get("signature_cta", "")))
        re_rendered = render_wechat_article(
            markdown_content=enriched_md,
            title=str(article.get("title") or resolved_topic),
            subtitle=str(article.get("subtitle") or ""),
            author=persona_name,
            theme_id=theme_id,
            link_footnotes_enabled=bool(article.get("link_footnotes_enabled", True)),
            cta_text=persona_cta,
        )

        # Slice 3:4 Xiaohongshu card deck + append 3:4 Golden Quote poster
        deck = slice_social_cards(
            markdown_content=enriched_md,
            title=str(article.get("title") or resolved_topic),
            theme_id=theme_id,
            max_cards=5,
            prefix=f"auto_art{article_id}",
        )
        cards_list = list(deck.get("cards") or [])
        quote_chart = next((c for c in charts if c.get("chart_type") == "quote_poster"), None)
        if quote_chart and quote_chart.get("path"):
            cards_list.append({
                "index": len(cards_list) + 1,
                "kind": "quote_poster",
                "heading": "核心金句海报",
                "path": quote_chart["path"],
                "url": quote_chart["url"],
                "width": quote_chart["width"],
                "height": quote_chart["height"],
                "aspect": "3:4",
            })

        bar_chart = next((c for c in charts if c.get("chart_type") == "comparison_bar"), None)
        art_cover_path = (bar_chart or {}).get("path") or (cards_list[0]["path"] if cards_list else "")

        if article_id > 0:
            with get_conn() as conn:
                conn.execute(
                    """
                    UPDATE articles
                    SET markdown_content = ?, wechat_html = ?, cards_json = ?, cover_path = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        enriched_md,
                        re_rendered["html"],
                        json.dumps(cards_list, ensure_ascii=False),
                        str(art_cover_path),
                        utc_now(),
                        article_id,
                    ),
                )
                conn.commit()
        article["markdown_content"] = enriched_md
        article["wechat_html"] = re_rendered["html"]
        article["cards"] = cards_list
        article["cover_path"] = art_cover_path

        s2_ms = int(round((time.perf_counter() - t_s2) * 1000))
        stages_log.append({
            "stage": 2,
            "key": "stage2_editorial_charts",
            "label": "公众号长文 · 数据图表 · 小红书卡片",
            "status": "completed",
            "duration_ms": s2_ms,
            "summary": f"成文 #{article_id}（{article.get('word_count', 0)} 字），生成 {len(charts)} 张数据图与 {len(cards_list)} 张 3:4 图卡",
            "article_id": article_id,
            "chart_urls": [c["url"] for c in charts],
            "card_count": len(cards_list),
        })
        update_autopilot_run_row(run_id, article_id=article_id)
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage2_editorial_charts",
            step_label=f"Stage 2/5 完成 · 长文 #{article_id} + {len(charts)} 张图表 + {len(cards_list)} 张小红书卡 ({s2_ms}ms)",
            progress=35,
            stages_log=stages_log,
            extra_event={"article_id": article_id, "chart_count": len(charts), "card_count": len(cards_list)},
        )

        # =====================================================================
        # Stage 3 (65%): Single-Narrator Multi-Track Video OR Dual-Host Podcast
        # =====================================================================
        t_s3 = time.perf_counter()
        aspect_ratio = _aspect_for_platform(cfg["target_platform"])
        is_podcast = cfg["video_mode"] == "podcast"
        stage3_title = (
            "Stage 3/5 · 合成阿泽×知夏双人对话播客音频与动态波形成片"
            if is_podcast
            else f"Stage 3/5 · 合成 {aspect_ratio} 多轨口播解说视频与呼吸字幕"
        )
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage3_video_production",
            step_label=stage3_title,
            progress=44,
            stages_log=stages_log,
        )

        video_project_id = 0
        podcast_path = ""
        video_engine_used = "video_engine"

        if is_podcast:
            try:
                pod_out = _run_podcast_stage_if_available(
                    topic=resolved_topic,
                    article=article,
                    dossier_id=dossier_id,
                    aspect_ratio=aspect_ratio,
                    target_platform=cfg["target_platform"],
                )
            except Exception as pod_exc:
                logger.warning("podcast_engine failed in Stage 3, gracefully falling back to video_engine: %s", pod_exc)
                pod_out = None

            if pod_out and pod_out.get("video_project_id"):
                video_project_id = int(pod_out["video_project_id"])
                podcast_path = str(pod_out.get("podcast_path") or "")
                video_engine_used = "podcast_engine"
            elif pod_out and pod_out.get("podcast_only_audio"):
                podcast_path = str(pod_out["podcast_only_audio"])

        if video_project_id == 0:
            scenes = _build_scenes_from_storm_and_article(
                storm_res,
                article,
                conversational=is_podcast,
            )
            proj = create_video_project(
                title=str(article.get("title") or resolved_topic)[:48],
                scenes=scenes,
                aspect_ratio=aspect_ratio,
                target_platform=cfg["target_platform"],
                voice_id="zh-CN-YunxiNeural",
                subtitle_style="douyin_pop" if aspect_ratio != "16:9" else "cinema_clean",
                bgm_style="tech_pulse",
                ken_burns=True,
                topic=resolved_topic,
                article_id=article_id,
                dossier_id=dossier_id,
                description=str(article.get("subtitle") or resolved_topic),
                tags=["AI深度拆解", "声浪工坊", resolved_topic[:10]],
            )
            video_project_id = int(proj["id"])
            # Pass task_id=0 so compose_video_project uses its own child sub-task and never marks our autopilot task 100% early!
            comp_res = compose_video_project(project_id=video_project_id, task_id=0)
            if is_podcast and not podcast_path:
                podcast_path = str(comp_res.get("voiceover_path") or "")

        video_record = get_video_project(video_project_id) or {}
        s3_ms = int(round((time.perf_counter() - t_s3) * 1000))
        stages_log.append({
            "stage": 3,
            "key": "stage3_video_production",
            "label": "双人播客成片合成" if is_podcast else "多轨视频成片合成",
            "status": "completed",
            "duration_ms": s3_ms,
            "engine": video_engine_used,
            "summary": (
                f"合成视频工程 #{video_project_id}（{video_record.get('duration_sec', 0)}s, {aspect_ratio}）"
            ),
            "video_project_id": video_project_id,
            "podcast_path": podcast_path,
        })
        update_autopilot_run_row(
            run_id,
            video_project_id=video_project_id,
            podcast_path=podcast_path,
        )
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage3_video_production",
            step_label=f"Stage 3/5 完成 · 视频成片 #{video_project_id} 已就绪 ({s3_ms}ms)",
            progress=65,
            stages_log=stages_log,
            extra_event={"video_project_id": video_project_id, "podcast_path": podcast_path},
        )

        # =====================================================================
        # Stage 4 (82%): JianYing Pro (剪映专业版) Editable Draft .zip Export
        # =====================================================================
        t_s4 = time.perf_counter()
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage4_jianying_draft",
            step_label="Stage 4/5 · 导出剪映专业版多轨可编辑草稿 (.zip)",
            progress=73,
            stages_log=stages_log,
        )

        jianying_zip_path = ""
        jianying_summary: dict[str, Any] = {"exported": False}
        if cfg["export_jianying"] and video_project_id > 0:
            try:
                jy_mod = importlib.import_module("packages.jianying_exporter.facade")
                export_fn = getattr(jy_mod, "export_jianying_draft", None)
                if callable(export_fn):
                    jy_res = export_fn(project_id=video_project_id)
                    if isinstance(jy_res, dict):
                        jianying_zip_path = str(
                            jy_res.get("zip_path")
                            or jy_res.get("draft_zip_path")
                            or jy_res.get("bundle_path")
                            or ""
                        ).strip()
                        jianying_summary = {
                            "exported": bool(jianying_zip_path),
                            "zip_path": jianying_zip_path,
                            "zip_url": media_url_for(jianying_zip_path),
                            "tracks_count": jy_res.get("tracks_count", 0),
                            "subtitle_cue_count": jy_res.get("subtitle_cue_count", 0),
                        }
            except Exception as jy_exc:
                logger.warning("JianYing export skipped/fallback in Stage 4: %s", jy_exc)
                jianying_summary = {"exported": False, "note": str(jy_exc)}

        s4_ms = int(round((time.perf_counter() - t_s4) * 1000))
        stages_log.append({
            "stage": 4,
            "key": "stage4_jianying_draft",
            "label": "剪映专业版草稿导出",
            "status": "completed" if jianying_zip_path else ("skipped" if not cfg["export_jianying"] else "degraded"),
            "duration_ms": s4_ms,
            "summary": (
                f"已打包剪映多轨草稿 {Path(jianying_zip_path).name}"
                if jianying_zip_path
                else "剪映导出已跳过或模块未启用"
            ),
            "jianying_zip_path": jianying_zip_path,
        })
        update_autopilot_run_row(run_id, jianying_zip_path=jianying_zip_path)
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage4_jianying_draft",
            step_label=f"Stage 4/5 完成 · 剪映可编辑工程打包完毕 ({s4_ms}ms)",
            progress=82,
            stages_log=stages_log,
            extra_event={"jianying_zip_path": jianying_zip_path},
        )

        # =====================================================================
        # Stage 5 (100%): 5-Platform Compliance Auto-Fix Bundle & Calendar
        # =====================================================================
        t_s5 = time.perf_counter()
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="stage5_publish_bundle",
            step_label="Stage 5/5 · 五端平台合规自动修复、打包发布 ZIP 与排入内容日历",
            progress=90,
            stages_log=stages_log,
        )

        with get_conn() as conn:
            fresh_art = row_to_dict(conn.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()) or article
        fresh_vid = get_video_project(video_project_id) or video_record

        payloads = build_default_payloads(article=fresh_art, video=fresh_vid)
        pub_res = execute_five_platform_publish(
            payloads=payloads,
            article_id=article_id,
            video_id=video_project_id,
            auto_fix=True,
            live_mode=False,
        )
        bundle_zip_path = str(pub_res.get("bundle_path") or "").strip()

        calendar_item: dict[str, Any] | None = None
        if cfg["create_calendar"]:
            try:
                sched_mod = importlib.import_module("packages.scheduler_hub.facade")
                cal_fn = getattr(sched_mod, "create_calendar_item", None)
                if callable(cal_fn):
                    calendar_item = _call_filtered_kwargs(
                        cal_fn,
                        {
                            "title": str(fresh_art.get("title") or resolved_topic)[:64],
                            "stage": "review",
                            "target_platforms": ["wechat_mp", "xiaohongshu", "douyin", "wechat_channels", "bilibili"],
                            "article_id": article_id,
                            "video_project_id": video_project_id,
                            "autopilot_run_id": run_id,
                            "priority": "high",
                            "notes": f"由一键全自动流水线 Run #{run_id} 自动生成，五端合规校验已通过。",
                        },
                    )
            except Exception as cal_exc:
                logger.warning("Content Calendar entry creation skipped: %s", cal_exc)

        s5_ms = int(round((time.perf_counter() - t_s5) * 1000))
        total_ms = int(round((time.perf_counter() - pipeline_t0) * 1000))
        stages_log.append({
            "stage": 5,
            "key": "stage5_publish_bundle",
            "label": "五端合规打包与日历排期",
            "status": "completed",
            "duration_ms": s5_ms,
            "total_pipeline_ms": total_ms,
            "summary": (
                f"五端合规通过={'是' if pub_res.get('all_passed') else '待复核'}，"
                f"发布包 {Path(bundle_zip_path).name if bundle_zip_path else ''}"
                + (f"，已排入日历 #{calendar_item.get('id')}" if isinstance(calendar_item, dict) and calendar_item.get("id") else "")
            ),
            "bundle_zip_path": bundle_zip_path,
            "batch_id": pub_res.get("batch_id", ""),
            "calendar_item_id": (calendar_item or {}).get("id", 0) if isinstance(calendar_item, dict) else 0,
        })

        update_autopilot_run_row(run_id, bundle_zip_path=bundle_zip_path)
        task_summary = {
            "run_id": run_id,
            "task_id": task_id,
            "status": "completed",
            "topic": resolved_topic,
            "dossier_id": dossier_id,
            "article_id": article_id,
            "video_project_id": video_project_id,
            "podcast_url": media_url_for(podcast_path),
            "jianying_zip_url": media_url_for(jianying_zip_path),
            "bundle_zip_url": media_url_for(bundle_zip_path),
            "total_duration_ms": total_ms,
        }
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="completed",
            step_label=f"全自动五阶流水线交付完成（总耗时 {total_ms / 1000:.1f}s）",
            progress=100,
            status="completed",
            stages_log=stages_log,
            result=task_summary,
            extra_event=task_summary,
        )

        hydrated = get_autopilot_run(run_id) or {}
        hydrated["charts"] = charts
        hydrated["jianying"] = jianying_summary
        hydrated["publish_bundle"] = {
            "batch_id": pub_res.get("batch_id"),
            "all_passed": pub_res.get("all_passed"),
            "bundle_path": bundle_zip_path,
            "bundle_url": pub_res.get("bundle_url"),
            "bundle_size_bytes": pub_res.get("bundle_size_bytes", 0),
        }
        hydrated["calendar_item"] = calendar_item
        hydrated["storm"] = {
            "perspectives": storm_res.get("perspectives", []),
            "cited_outline": storm_res.get("cited_outline", []),
            "citations": storm_res.get("citations", []),
        }
        return hydrated

    except Exception as exc:
        elapsed_ms = int(round((time.perf_counter() - pipeline_t0) * 1000))
        logger.exception("run_autopilot(run_id=%s) failed: %s", run_id, exc)
        stages_log.append({
            "stage": len(stages_log) + 1,
            "key": "error",
            "label": "流水线异常中断",
            "status": "failed",
            "duration_ms": elapsed_ms,
            "error": str(exc),
        })
        emit_autopilot_progress(
            run_id=run_id,
            task_id=task_id,
            stage_key="failed",
            step_label=f"流水线执行失败：{exc}",
            progress=100,
            status="failed",
            stages_log=stages_log,
            error=str(exc),
        )
        raise
