"""v3 Creator Media Router: Visual Data Charts (/api/charts/*), Dual-Host Podcast (/api/podcast/*), and JianYing Pro Drafts (/api/jianying/*)."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel, resolve_storage_path
from packages.core.database import get_conn, row_to_dict
from packages.jianying_exporter import facade as jy
from packages.podcast_engine import facade as pod
from packages.visual_charts import facade as vc

router = APIRouter(tags=["media_v3"])


# ---------------- Request Models ----------------
class ComparisonChartRequest(FlexibleModel):
    title: str = "传统内容生产 vs AI 证据流效能对比"
    items: list[dict[str, Any]] | None = None
    labels: list[str] | None = None
    series_a: list[float] | None = None
    series_b: list[float] | None = None
    series_a_name: str = ""
    series_b_name: str = ""
    series_a_label: str = "传统手工作业"
    series_b_label: str = "AI 协同工作流"
    subtitle: str = ""
    orientation: str = "horizontal"
    aspect: str = "16:9"
    unit: str = ""
    theme_id: str = "vermilion_editorial"
    article_id: int | None = None


class RadarChartRequest(FlexibleModel):
    title: str = "内容资产多维竞争力与原创度雷达"
    dimensions: list[Any] | dict[str, Any] | None = None
    values: list[float] | None = None
    subtitle: str = ""
    aspect: str = "4:5"
    tier_badge: str = ""
    theme_id: str = "vermilion_editorial"
    article_id: int | None = None


class FlowchartRequest(FlexibleModel):
    title: str = "证据驱动多端内容生产标准 SOP"
    steps: list[Any] | None = None
    subtitle: str = ""
    orientation: str = "auto"
    aspect: str = "16:9"
    theme_id: str = "vermilion_editorial"
    article_id: int | None = None


class QuotePosterRequest(FlexibleModel):
    quote: str = ""
    author: str = ""
    source_title: str = ""
    article_title: str = ""
    markdown_content: str = ""
    role_or_source: str = "深度专栏 · 核心洞察"
    takeaway: str = ""
    theme_id: str = "vermilion_editorial"
    article_id: int | None = None


class AutoChartsRequest(FlexibleModel):
    chart_types: list[str] | None = None
    comparison_items: list[dict[str, Any]] | None = None
    sop_steps: list[Any] | None = None


class PodcastScriptRequest(FlexibleModel):
    topic: str = ""
    article_id: int | None = None
    periodical_id: int | None = None
    dossier_id: int | None = None
    source_text: str = ""
    num_turns: int | None = None
    turns: int | None = None


class PodcastRenderRequest(FlexibleModel):
    title: str = ""
    topic: str = ""
    turns: list[dict[str, Any]] | None = None
    script: list[dict[str, Any]] | dict[str, Any] | None = None
    article_id: int | None = None
    periodical_id: int | None = None
    dossier_id: int | None = None
    source_text: str = ""
    num_turns: int = 6
    aspect_ratio: str = "9:16"
    render_video: bool = True
    include_bgm: bool = True
    bgm_style: str = "deep_narrative"
    pause_sec: float = 0.28


class JianyingExportRequest(FlexibleModel):
    title: str = ""
    aspect_ratio: str = ""
    scenes: list[dict[str, Any]] | None = None
    bgm_style: str = ""
    voice_id: str = ""


class JianyingInspectRequest(FlexibleModel):
    zip_path: str = ""
    zip_url: str = ""
    url: str = ""
    draft_content: dict[str, Any] | None = None


# ---------------- 1. Visual Data Charts & Posters (/api/charts/*) ----------------
@router.get("/api/charts")
async def get_charts(article_id: int | None = None, limit: int = 50) -> dict[str, Any]:
    charts = vc.list_generated_charts(limit=limit)
    if article_id:
        with get_conn() as conn:
            row = conn.execute("SELECT title, topic FROM articles WHERE id = ?", (int(article_id),)).fetchone()
            art = row_to_dict(row) if row else None
        if art:
            needle_t = str(art.get("title") or "")[:12]
            needle_top = str(art.get("topic") or "")[:12]
            matched = [
                c
                for c in charts
                if (needle_t and needle_t in (c.get("title", "") + c.get("subtitle", "")))
                or (needle_top and needle_top in (c.get("title", "") + c.get("subtitle", "")))
            ]
            if matched:
                charts = matched
    return {"ok": True, "charts": charts, "items": charts, "count": len(charts)}


@router.post("/api/charts/comparison")
async def create_comparison_chart(body: ComparisonChartRequest) -> dict[str, Any]:
    items = body.items
    if not items and body.labels:
        sa = list(body.series_a or [])
        sb = list(body.series_b or [])
        built: list[dict[str, Any]] = []
        for idx, lbl in enumerate(body.labels):
            entry: dict[str, Any] = {
                "label": str(lbl),
                "value_a": float(sa[idx]) if idx < len(sa) else 0.0,
            }
            if sb:
                entry["value_b"] = float(sb[idx]) if idx < len(sb) else 0.0
            built.append(entry)
        items = built

    label_a = body.series_a_name.strip() or body.series_a_label
    label_b = body.series_b_name.strip() or body.series_b_label

    chart = await asyncio.to_thread(
        vc.generate_comparison_chart,
        title=body.title,
        items=items,
        subtitle=body.subtitle,
        orientation=body.orientation,
        aspect=body.aspect,
        unit=body.unit,
        series_a_label=label_a,
        series_b_label=label_b,
        theme_id=body.theme_id,
    )
    return {"ok": True, "chart": chart, **chart}


@router.post("/api/charts/radar")
async def create_radar_chart(body: RadarChartRequest) -> dict[str, Any]:
    dims: Any = body.dimensions
    if isinstance(dims, list) and dims and isinstance(dims[0], str):
        vals = list(body.values or [])
        dims = [
            {
                "key": f"dim_{idx + 1}",
                "label": str(lbl),
                "value": float(vals[idx]) if idx < len(vals) else 82.0,
            }
            for idx, lbl in enumerate(dims)
        ]

    chart = await asyncio.to_thread(
        vc.generate_radar_chart,
        title=body.title,
        dimensions=dims,
        subtitle=body.subtitle,
        tier_badge=body.tier_badge,
        aspect=body.aspect,
        theme_id=body.theme_id,
    )
    return {"ok": True, "chart": chart, **chart}


@router.post("/api/charts/flowchart")
async def create_flowchart(body: FlowchartRequest) -> dict[str, Any]:
    chart = await asyncio.to_thread(
        vc.generate_sop_flowchart,
        title=body.title,
        steps=body.steps,
        subtitle=body.subtitle,
        orientation=body.orientation,
        aspect=body.aspect,
        theme_id=body.theme_id,
    )
    return {"ok": True, "chart": chart, **chart}


@router.post("/api/charts/quote-poster")
async def create_quote_poster(body: QuotePosterRequest) -> dict[str, Any]:
    eff_md = body.markdown_content
    eff_art_title = body.article_title or body.source_title
    if body.article_id and (not eff_md or not eff_art_title):
        with get_conn() as conn:
            row = conn.execute("SELECT title, markdown_content FROM articles WHERE id = ?", (int(body.article_id),)).fetchone()
            art = row_to_dict(row) if row else None
            if art:
                eff_art_title = eff_art_title or str(art.get("title") or "")
                eff_md = eff_md or str(art.get("markdown_content") or "")

    chart = await asyncio.to_thread(
        vc.generate_quote_poster,
        quote=body.quote,
        markdown_content=eff_md,
        article_title=eff_art_title,
        author=body.author,
        role_or_source=body.role_or_source,
        takeaway=body.takeaway,
        theme_id=body.theme_id,
    )
    return {"ok": True, "chart": chart, **chart}


@router.post("/api/charts/auto-for-article/{article_id}")
async def generate_auto_charts(article_id: int, body: AutoChartsRequest | None = None) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM articles WHERE id = ?", (int(article_id),)).fetchone()
        art = row_to_dict(row) if row else None
    if not art:
        raise HTTPException(status_code=404, detail=f"未找到文章 #{article_id}")

    req = body or AutoChartsRequest()
    charts = await asyncio.to_thread(
        vc.auto_charts_for_article,
        art,
        comparison_items=req.comparison_items,
        sop_steps=req.sop_steps,
        chart_types=req.chart_types,
    )
    return {
        "ok": True,
        "article_id": article_id,
        "charts": charts,
        "items": charts,
        "count": len(charts),
    }


# ---------------- 2. Dual-Host Conversational Podcast (/api/podcast/*) ----------------
@router.get("/api/podcast/episodes")
async def get_podcast_episodes(limit: int = 30) -> dict[str, Any]:
    episodes = pod.list_podcasts(limit=limit)
    hosts = pod.get_podcast_hosts()
    return {
        "ok": True,
        "episodes": episodes,
        "podcasts": episodes,
        "items": episodes,
        "count": len(episodes),
        "hosts": hosts,
    }


@router.post("/api/podcast/script")
async def create_podcast_script(body: PodcastScriptRequest) -> dict[str, Any]:
    n_turns = int(body.num_turns or body.turns or 6)
    script = await asyncio.to_thread(
        pod.generate_podcast_script,
        topic=body.topic,
        article_id=int(body.article_id or 0),
        periodical_id=int(body.periodical_id or 0),
        dossier_id=int(body.dossier_id or 0),
        source_text=body.source_text,
        num_turns=n_turns,
    )
    turns = script.get("turns", [])
    return {
        "ok": True,
        **script,
        "script": turns,
        "dialogue": turns,
        "items": turns,
    }


@router.post("/api/podcast/render")
async def create_podcast_episode(body: PodcastRenderRequest) -> dict[str, Any]:
    turns_list = body.turns
    script_arg: dict[str, Any] | str | None = None
    if isinstance(body.script, dict):
        script_arg = body.script
    elif isinstance(body.script, list) and not turns_list:
        turns_list = body.script

    episode = await asyncio.to_thread(
        pod.render_podcast_episode,
        script_arg,
        topic=body.topic,
        title=body.title,
        turns=turns_list,
        article_id=int(body.article_id or 0),
        periodical_id=int(body.periodical_id or 0),
        dossier_id=int(body.dossier_id or 0),
        source_text=body.source_text,
        num_turns=int(body.num_turns or 6),
        aspect_ratio=body.aspect_ratio or "9:16",
        render_video=body.render_video,
        include_bgm=body.include_bgm,
        bgm_style=body.bgm_style,
        pause_sec=body.pause_sec,
    )
    return {
        "ok": True,
        "episode": episode,
        "podcast": episode,
        **episode,
    }


# ---------------- 3. JianYing Pro / CapCut Draft Exporter (/api/jianying/*) ----------------
@router.get("/api/jianying/exports")
async def get_jianying_exports(limit: int = 50) -> dict[str, Any]:
    exports = jy.list_jianying_exports(limit=limit)
    return {"ok": True, "exports": exports, "items": exports, "count": len(exports)}


@router.post("/api/jianying/export/{project_id}")
async def export_project_to_jianying(project_id: int, body: JianyingExportRequest | None = None) -> dict[str, Any]:
    if project_id > 0:
        with get_conn() as conn:
            row = conn.execute("SELECT id FROM video_projects WHERE id = ?", (int(project_id),)).fetchone()
        if not row and (body is None or not body.scenes):
            raise HTTPException(status_code=404, detail=f"未找到视频工程 #{project_id}")

    req = body or JianyingExportRequest()
    kwargs: dict[str, Any] = {}
    if req.scenes:
        kwargs["scenes"] = req.scenes
    if req.title:
        kwargs["title"] = req.title
    if req.aspect_ratio:
        kwargs["aspect_ratio"] = req.aspect_ratio
    if req.bgm_style:
        kwargs["bgm_style"] = req.bgm_style
    if req.voice_id:
        kwargs["voice_id"] = req.voice_id

    res = await asyncio.to_thread(jy.export_jianying_draft, int(project_id), **kwargs)
    return {"ok": True, **res}


@router.post("/api/jianying/inspect")
async def inspect_jianying_package(body: JianyingInspectRequest) -> dict[str, Any]:
    if isinstance(body.draft_content, dict):
        report = jy.inspect_draft_content(body.draft_content)
        return {"ok": bool(report.get("valid")), "inspection": report, **report}

    raw_ref = (body.zip_path or body.zip_url or body.url or "").strip()
    if not raw_ref:
        exports = jy.list_jianying_exports(limit=1)
        if not exports:
            raise HTTPException(status_code=400, detail="请提供 zip_path 或 zip_url 进行剪映草稿结构校验")
        raw_ref = str(exports[0]["zip_path"])

    resolved = resolve_storage_path(raw_ref)
    if not Path(resolved).is_file():
        raise HTTPException(status_code=404, detail=f"未找到剪映草稿包: {raw_ref}")

    report = await asyncio.to_thread(jy.inspect_jianying_zip, resolved)
    return {"ok": bool(report.get("valid")), "inspection": report, **report}
