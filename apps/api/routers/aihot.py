"""AIHOT intelligence router: feed, ingest, clusters, periodicals, leaderboard, prompts, SelectBench, sources, RSS/llms.txt."""

from __future__ import annotations

import json
import re
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response

from apps.api.schemas import (
    AihotIngestRequest,
    ClusterLockRequest,
    PeriodicalCompileRequest,
    PromptSaveRequest,
    SelectBenchRunRequest,
    SourceCreateRequest,
    SourceUpdateRequest,
    hydrate_ai_item,
    hydrate_article,
    hydrate_cluster,
    hydrate_source,
    hydrate_video_project,
)
from packages.aihot_engine import facade as aihot
from packages.core.config import COVERS_DIR
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from packages.editorial_studio.facade import evaluate_article_hkr, render_wechat_article
from packages.video_engine.facade import create_video_project, generate_cover

router = APIRouter(prefix="/api/aihot", tags=["aihot"])


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", str(text or "").lower()).strip("-")
    return slug[:36] or uuid.uuid4().hex[:8]


@router.get("/items")
async def get_items(
    selected_only: bool = False,
    category: str = "",
    channel: str = "",
    tier: str = "",
    prefilter_status: str = "",
    q: str = "",
    min_score: int = 0,
    ordering: str = "timeline",
    limit: int = 80,
    offset: int = 0,
) -> dict[str, Any]:
    eff_cat = "firstParty" if channel == "firstParty" else category
    raw = aihot.list_items(
        selected_only=selected_only,
        category=eff_cat or None,
        prefilter_status=prefilter_status or None,
        query=q or None,
        min_score=min_score,
        limit=max(1, min(300, limit * 2 if (tier or eff_cat == "firstParty") else limit)),
        offset=offset,
        ordering=ordering,
    )
    if tier and tier.lower() != "all":
        t_norm = tier.upper().replace(".", "_")
        raw = [it for it in raw if str(it.get("tier") or "").upper().replace(".", "_") == t_norm]
    items = [hydrate_ai_item(r) for r in raw[:limit]]
    return {"items": items, "count": len(items)}


@router.get("/overview")
async def get_aihot_overview(
    mode: str = "selected",
    category: str = "",
    channel: str = "",
    tag: str = "",
    q: str = "",
    limit: int = 80,
) -> dict[str, Any]:
    from packages.aihot_engine.ingest.aihot_upstream_sync import get_aihot_overview_bundle

    bundle = get_aihot_overview_bundle(
        mode=mode,
        category=category,
        channel=channel,
        tag=tag,
        q=q,
        limit=limit,
    )
    items = [hydrate_ai_item(r) for r in bundle["items"]]
    hot_raw = aihot.list_clusters(limit=12, rising_only=False)
    hot_clusters = [hydrate_cluster(c) for c in hot_raw]
    periodicals = aihot.list_periodicals(limit=12)
    return {
        "ok": True,
        "items": items,
        "count": len(items),
        "hot_topics": hot_clusters,
        "periodicals": periodicals,
        "river_stats": bundle["river_stats"],
    }


@router.post("/ingest")
async def trigger_ingest(body: AihotIngestRequest | None = None) -> dict[str, Any]:
    from packages.aihot_engine.ingest.aihot_upstream_sync import sync_aihot_upstream

    req = body or AihotIngestRequest()
    upstream_sync = await sync_aihot_upstream(timeout_sec=10.0)
    ingest_stats = await aihot.run_ingest(per_source_limit=req.per_source_limit)
    editorial_stats = aihot.process_pending_items(
        limit=80,
        use_llm=req.use_llm,
        fetch_fulltext=req.fetch_fulltext,
    )
    from packages.aihot_engine.ingest.aihot_upstream_sync import cleanup_legacy_raw_english_picks

    cleanup_legacy_raw_english_picks()
    cluster_stats = aihot.recluster_events(window_days=14)
    periodical_id = upstream_sync.get("daily_id")
    if not periodical_id and (req.compile_daily or req.full_pipeline):
        periodical = aihot.compile_periodical("daily")
        periodical_id = periodical["id"] if periodical else None
    fetched_total = (
        int(upstream_sync.get("selected_inserted", 0))
        + int(upstream_sync.get("all_inserted", 0))
        + int(ingest_stats.get("inserted", ingest_stats.get("total_fetched", 0)))
    )
    return {
        "ok": True,
        "upstream_sync": upstream_sync,
        "ingest": ingest_stats,
        "editorial": editorial_stats,
        "clusters": cluster_stats,
        "daily_periodical_id": periodical_id,
        "fetched": fetched_total,
    }


@router.get("/clusters")
async def get_clusters(hours: int = 168, limit: int = 40, rising_only: bool = False) -> dict[str, Any]:
    raw = aihot.list_clusters(limit=limit, rising_only=rising_only)
    clusters: list[dict[str, Any]] = []
    with get_conn() as conn:
        for row in raw:
            cl = hydrate_cluster(row)
            members = conn.execute(
                "SELECT id, zh_title, original_title, source_name, url, final_score, published_at "
                "FROM ai_items WHERE cluster_id = ? ORDER BY final_score DESC LIMIT 6",
                (int(cl["id"]),),
            ).fetchall()
            cl["items"] = rows_to_dicts(members)
            cl["members"] = cl["items"]
            clusters.append(cl)
    return {"clusters": clusters, "items": clusters, "count": len(clusters), "hours": hours}


@router.post("/clusters/rebuild")
async def rebuild_clusters() -> dict[str, Any]:
    stats = aihot.recluster_events(window_days=14)
    return {"ok": True, **stats}


@router.patch("/clusters/{cluster_id}/lock")
async def lock_cluster(cluster_id: int, body: ClusterLockRequest) -> dict[str, Any]:
    val = 1 if body.locked else 0
    with get_conn() as conn:
        cur = conn.execute(
            "UPDATE ai_clusters SET manual_locked = ?, updated_at = ? WHERE id = ?",
            (val, utc_now(), int(cluster_id)),
        )
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"未找到事件簇 #{cluster_id}")
        row = conn.execute("SELECT * FROM ai_clusters WHERE id = ?", (int(cluster_id),)).fetchone()
    cl = hydrate_cluster(row_to_dict(row))
    return {"ok": True, "cluster": cl, **cl}


@router.get("/periodicals")
async def get_periodicals(period_type: str = "", limit: int = 20) -> dict[str, Any]:
    items = aihot.list_periodicals(period_type=period_type or None, limit=limit)
    return {"periodicals": items, "items": items, "count": len(items)}


@router.post("/periodicals/compile")
async def compile_periodical_route(body: PeriodicalCompileRequest) -> dict[str, Any]:
    ptype = (body.period_type or "daily").lower()
    if ptype not in ("daily", "weekly", "monthly"):
        raise HTTPException(status_code=400, detail="period_type 仅支持 daily / weekly / monthly")
    periodical = aihot.compile_periodical(period_type=ptype, issue_key=body.issue_key)
    return {"ok": True, "periodical": periodical, **periodical}


def _load_periodical_or_404(periodical_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM ai_periodicals WHERE id = ?", (int(periodical_id),)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"未找到期刊 #{periodical_id}")
    return row_to_dict(row)


@router.post("/periodicals/{periodical_id}/to-article")
async def periodical_to_article(periodical_id: int) -> dict[str, Any]:
    p = _load_periodical_or_404(periodical_id)
    title = str(p.get("title") or f"AI {p.get('period_type', 'daily')} 精选速读")
    subtitle = str(p.get("lead_summary") or "本期精选高信号动态与落地观察。")
    md = str(p.get("markdown_content") or f"# {title}\n\n{subtitle}")
    rendered = render_wechat_article(
        markdown_content=md,
        title=title,
        subtitle=subtitle,
        theme_id="vermilion_editorial",
        link_footnotes_enabled=True,
    )
    hkr = evaluate_article_hkr(md, title=title)
    cover_path = ""
    try:
        cover_path = generate_cover(
            title=title[:28],
            out_path=COVERS_DIR / f"period_{periodical_id}_{uuid.uuid4().hex[:6]}_2p35.png",
            subtitle=subtitle[:36],
            badge=f"{str(p.get('period_type', 'daily')).upper()} · {p.get('issue_key', '')}",
            aspect="2.35:1",
        )
    except Exception:
        cover_path = ""

    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO articles (
                title, subtitle, topic, markdown_content, wechat_html, theme,
                link_footnotes_enabled, cover_path, hkr_score_json, word_count,
                status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'vermilion_editorial', 1, ?, ?, ?, 'draft', ?, ?)
            """,
            (
                title,
                subtitle,
                title,
                md,
                rendered.get("html", ""),
                cover_path,
                json.dumps(hkr, ensure_ascii=False),
                len(md),
                now,
                now,
            ),
        )
        art_id = int(cur.lastrowid)
        conn.commit()
        row = conn.execute("SELECT * FROM articles WHERE id = ?", (art_id,)).fetchone()
    art = hydrate_article(row_to_dict(row))
    return {"ok": True, "article": art, **art}


@router.post("/periodicals/{periodical_id}/to-video")
async def periodical_to_video(periodical_id: int) -> dict[str, Any]:
    p = _load_periodical_or_404(periodical_id)
    title = str(p.get("title") or "AI 早报 60 秒速览")[:40]
    sections = p.get("sections") or []
    scenes: list[dict[str, Any]] = [
        {
            "scene_index": 1,
            "title": f"{p.get('issue_key', '今日')} AI 情报速览",
            "badge": "AI 早报开场",
            "narration": f"欢迎收看本期 {title}。今天帮你把最值得关注的几条高信号动态浓缩在一分钟内。",
            "bullets": ["剔除公关水文", "保留一手信号"],
        }
    ]
    idx = 2
    for sec in sections if isinstance(sections, list) else []:
        items = sec.get("items") or [] if isinstance(sec, dict) else []
        for it in items[:2]:
            if idx > 4:
                break
            it_title = str(it.get("zh_title") or it.get("title") or it.get("original_title") or "重点更新")[:22]
            it_sum = str(it.get("answer_summary") or it.get("summary") or it_title)[:56]
            scenes.append(
                {
                    "scene_index": idx,
                    "title": it_title,
                    "badge": str(sec.get("label") or sec.get("name") or f"要点 {idx - 1}")[:12],
                    "narration": f"第{idx - 1}条：{it_title}。{it_sum}",
                    "bullets": [str(it.get("source_name") or "精选信源"), "高分入选"],
                }
            )
            idx += 1
        if idx > 4:
            break
    if len(scenes) < 3:
        scenes.append(
            {
                "scene_index": 2,
                "title": "核心趋势判断",
                "badge": "行业信号",
                "narration": str(p.get("lead_summary") or "本期集中反映了模型能力迭代与落地成本继续下探的趋势。")[:60],
                "bullets": ["成本下探", "工程化加速"],
            }
        )
    scenes.append(
        {
            "scene_index": len(scenes) + 1,
            "title": "关注获取每日精选",
            "badge": "行动清单",
            "narration": "完整链接与文字版已同步到公众号日报。关注声浪工坊，明天继续为你筛掉噪音。",
            "bullets": ["订阅 RSS", "关注不迷路"],
        }
    )
    proj = create_video_project(
        title=title,
        topic=title,
        scenes=scenes,
        aspect_ratio="9:16",
        target_platform="douyin",
        subtitle_style="finance_dual",
        bgm_style="news_beat",
        description=str(p.get("lead_summary") or title),
        tags=["AI早报", "科技热点", "大模型", "效率工具"],
    )
    hydrated = hydrate_video_project(proj)
    return {"ok": True, "project": hydrated, "video": hydrated, **hydrated}


@router.get("/leaderboard")
async def get_leaderboard(
    category: str = "",
    sort_by: str = "priced_first",
    limit: int = 200,
    q: str = "",
) -> dict[str, Any]:
    lb = aihot.build_leaderboard(category=category or None, sort_by=sort_by, limit=limit, query=q or None)
    norm_models: list[dict[str, Any]] = []
    for m in lb.get("models", []):
        item = dict(m)
        item["name"] = item.get("model") or item.get("name") or item.get("slug") or ""
        item["category"] = item.get("category") or item.get("family") or "general"
        item["input_price"] = item.get("input_price_per_1m")
        item["output_price"] = item.get("output_price_per_1m")
        item["context_window"] = item.get("context_window") or item.get("context") or "—"
        norm_models.append(item)
    lb["models"] = norm_models
    lb["entries"] = norm_models
    lb["items"] = norm_models
    return lb


@router.get("/prompts")
async def list_prompts_route() -> dict[str, Any]:
    raw = aihot.list_prompts()
    prompts = []
    for p in raw:
        item = dict(p)
        item["hash"] = item.get("sha256", "")
        item["size"] = item.get("size_bytes", 0)
        prompts.append(item)
    return {"prompts": prompts, "items": prompts, "count": len(prompts)}


@router.get("/prompts/{name}")
async def get_prompt_route(name: str) -> dict[str, Any]:
    try:
        detail = aihot.get_prompt(name)
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    out = dict(detail)
    out["hash"] = out.get("sha256", "")
    out["size"] = out.get("size_bytes", 0)
    return out


@router.put("/prompts/{name}")
async def save_prompt_route(name: str, body: PromptSaveRequest) -> dict[str, Any]:
    try:
        saved = aihot.save_prompt(name, body.content)
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    out = dict(saved)
    out["hash"] = out.get("sha256", "")
    out["size"] = out.get("size_bytes", 0)
    return {"ok": True, **out}


@router.get("/selectbench/runs")
async def get_selectbench_runs(limit: int = 20) -> dict[str, Any]:
    runs = aihot.list_selectbench_runs(limit=limit)
    return {"runs": runs, "items": runs, "count": len(runs)}


@router.post("/selectbench/run")
async def run_selectbench_route(body: SelectBenchRunRequest | None = None) -> dict[str, Any]:
    req = body or SelectBenchRunRequest()
    result = aihot.run_selectbench(use_llm=req.use_llm, run_name=req.run_name)
    return {"ok": True, "run": result, **result}


@router.get("/sources")
async def get_sources() -> dict[str, Any]:
    sources = [hydrate_source(s) for s in aihot.list_sources(enabled_only=False)]
    return {"sources": sources, "items": sources, "count": len(sources)}


@router.post("/sources")
async def add_source(body: SourceCreateRequest) -> dict[str, Any]:
    source_id = f"{body.kind}-{_slugify(body.name)}-{uuid.uuid4().hex[:4]}"
    cfg = dict(body.config or {})
    if body.url:
        if body.kind in ("json_api",):
            cfg.setdefault("apiUrl", body.url)
        elif body.kind in ("web_list",):
            cfg.setdefault("listUrl", body.url)
        else:
            cfg.setdefault("feedUrl", body.url)
        cfg.setdefault("url", body.url)
    now = utc_now()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO ai_sources (
                id, name, kind, config_json, tier, first_party, owner_entity_id,
                interval_minutes, tags_json, enabled, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                source_id,
                body.name.strip(),
                body.kind.strip(),
                json.dumps(cfg, ensure_ascii=False),
                body.tier.strip(),
                1 if body.first_party else 0,
                body.owner_entity_id.strip(),
                int(body.interval_minutes),
                json.dumps(body.tags, ensure_ascii=False),
                1 if body.enabled else 0,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM ai_sources WHERE id = ?", (source_id,)).fetchone()
    src = hydrate_source(row_to_dict(row))
    return {"ok": True, "source": src, **src}


@router.patch("/sources/{source_id}")
async def update_source(source_id: str, body: SourceUpdateRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM ai_sources WHERE id = ?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"未找到信源 {source_id}")
        cur_data = row_to_dict(row)
        updates: dict[str, Any] = {}
        if body.name is not None:
            updates["name"] = body.name.strip()
        if body.kind is not None:
            updates["kind"] = body.kind.strip()
        if body.tier is not None:
            updates["tier"] = body.tier.strip()
        if body.enabled is not None:
            updates["enabled"] = 1 if body.enabled else 0
        if body.interval_minutes is not None:
            updates["interval_minutes"] = int(body.interval_minutes)
        if body.tags is not None:
            updates["tags_json"] = json.dumps(body.tags, ensure_ascii=False)
        if body.config is not None or body.url is not None:
            cfg = dict(cur_data.get("config") or {})
            if body.config:
                cfg.update(body.config)
            if body.url is not None:
                cfg["url"] = body.url
                cfg["feedUrl"] = body.url
            updates["config_json"] = json.dumps(cfg, ensure_ascii=False)
        if updates:
            set_sql = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(f"UPDATE ai_sources SET {set_sql} WHERE id = ?", (*updates.values(), source_id))
            conn.commit()
        row2 = conn.execute("SELECT * FROM ai_sources WHERE id = ?", (source_id,)).fetchone()
    src = hydrate_source(row_to_dict(row2))
    return {"ok": True, "source": src, **src}


@router.delete("/sources/{source_id}")
async def delete_source(source_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM ai_sources WHERE id = ?", (source_id,))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"未找到信源 {source_id}")
    return {"ok": True, "deleted": source_id}


def _req_base_url(request: Request) -> str:
    return str(request.base_url).rstrip("/")


@router.get("/feeds/selected.xml")
async def feed_selected_xml(request: Request, limit: int = 40) -> Response:
    xml_text = aihot.get_selected_rss(base_url=_req_base_url(request), limit=limit)
    return Response(content=xml_text, media_type="application/rss+xml; charset=utf-8")


@router.get("/feeds/daily.xml")
async def feed_daily_xml(request: Request, limit: int = 20) -> Response:
    xml_text = aihot.get_digest_xml(base_url=_req_base_url(request), limit=limit)
    return Response(content=xml_text, media_type="application/rss+xml; charset=utf-8")


@router.get("/llms.txt")
async def feed_llms_txt(request: Request, limit: int = 25) -> Response:
    txt = aihot.get_llms_txt(base_url=_req_base_url(request), limit=limit)
    return Response(content=txt, media_type="text/plain; charset=utf-8")
