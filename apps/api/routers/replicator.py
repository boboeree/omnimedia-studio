"""Viral Replicator Lab router: dossiers, video/article disassembly, 拆骨换肉 cloning, and originality audit."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import Field

from apps.api.schemas import (
    CloneArticleRequest,
    CloneVideoRequest,
    DisassembleArticleRequest,
    DisassembleVideoRequest,
    DossierCreateRequest,
    FlexibleModel,
    OriginalityAuditRequest,
    hydrate_article,
    hydrate_disassembly,
    hydrate_video_project,
)
from packages.core.database import get_conn
from packages.omni_crawlers.facade import extract_media, scrape_article
from packages.viral_replicator import facade as rep

router = APIRouter(prefix="/api/replicator", tags=["replicator"])


class OmniAnalyzeRequest(FlexibleModel):
    source_url: str = ""
    raw_text: str = ""
    source_text: str = ""
    source_platform: str = "auto"
    title: str = ""
    source_title: str = ""


class OmniCloneRequest(FlexibleModel):
    source_url: str = ""
    source_text: str = ""
    raw_text: str = ""
    source_title: str = ""
    new_topic: str = ""
    angle_id: str = "first_hand_test"
    style_persona: str = "khazix_live"
    personal_experience: str = ""
    target_platforms: list[str] = Field(
        default_factory=lambda: ["wechat", "xiaohongshu", "douyin", "bilibili"]
    )
    xhs_card_count: int = 6
    xhs_template: str = "cream_magazine"
    wechat_theme: str = "wenyan_lapis"


class XhsRenderCardsRequest(FlexibleModel):
    clone_id: int | None = None
    template_id: str = "cream_magazine"
    cards: list[dict[str, Any]] = Field(default_factory=list)
    instruction: str | None = None


class OmniHandoffRequest(FlexibleModel):
    clone_id: int
    target: str = "editorial"
    platform: str | None = None


@router.get("/dossiers")
async def get_dossiers(limit: int = 40) -> dict[str, Any]:
    items = rep.list_dossiers(limit=limit)
    return {"dossiers": items, "items": items, "count": len(items)}


@router.get("/dossiers/{dossier_id}")
async def get_dossier_detail(dossier_id: int) -> dict[str, Any]:
    d = rep.get_dossier(dossier_id)
    if not d:
        raise HTTPException(status_code=404, detail=f"未找到选题档案 #{dossier_id}")
    return {"dossier": d, **d}


@router.post("/dossiers")
async def create_dossier(body: DossierCreateRequest) -> dict[str, Any]:
    if not body.topic.strip():
        raise HTTPException(status_code=400, detail="topic 不能为空")
    dossier = rep.build_topic_dossier(
        topic=body.topic.strip(),
        keywords=body.keywords or None,
        ai_item_ids=body.ai_item_ids or None,
        core_angle=body.core_angle,
        use_llm=body.use_llm,
    )
    return {"ok": True, "dossier": dossier, **dossier}


@router.delete("/dossiers/{dossier_id}")
async def delete_dossier(dossier_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM topic_dossiers WHERE id = ?", (int(dossier_id),))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"未找到选题档案 #{dossier_id}")
    return {"ok": True, "deleted": int(dossier_id)}


@router.get("/disassemblies")
async def get_disassemblies(kind: str = "", limit: int = 40) -> dict[str, Any]:
    raw = rep.list_disassemblies(target_type=kind, limit=limit)
    items = [hydrate_disassembly(r) for r in raw]
    return {"disassemblies": items, "items": items, "count": len(items)}


@router.post("/disassemble/video")
async def disassemble_video_route(body: DisassembleVideoRequest) -> dict[str, Any]:
    asset_id = int(body.asset_id or 0)
    source_url = (body.source_url or "").strip()
    if not asset_id and not body.file_path and source_url:
        try:
            extracted = extract_media(source_url, max_seconds=25)
            asset_id = int(extracted.get("id") or 0)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"拉取视频失败，请先在「去水印」模块导入或上传本地视频：{exc}") from exc
    if not asset_id and not body.file_path:
        raise HTTPException(status_code=400, detail="请提供 asset_id、file_path 或可解析的视频 source_url")
    try:
        res = rep.disassemble_video(
            asset_id=asset_id,
            file_path=body.file_path or "",
            source_url=source_url,
            title=body.title or "",
            platform=body.platform or "",
            scene_threshold=body.scene_threshold,
            notes=body.notes,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"视频拆解失败：{exc}") from exc
    dis = hydrate_disassembly(res)
    return {"ok": True, "disassembly": dis, **dis}


@router.post("/disassemble/article")
async def disassemble_article_route(body: DisassembleArticleRequest) -> dict[str, Any]:
    scraped_id = int(body.scraped_id or body.scraped_article_id or 0)
    url = (body.url or body.source_url or "").strip()
    raw_text = (body.raw_text or "").strip()
    if not scraped_id and not raw_text and url:
        try:
            art = await scrape_article(url)
            scraped_id = int(art.get("id") or 0)
            raw_text = str(art.get("markdown_content") or art.get("plain_text") or "")
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"抓取文章失败：{exc}") from exc
    if not scraped_id and not raw_text:
        raise HTTPException(status_code=400, detail="请提供文章链接 url、scraped_id 或正文 raw_text")
    res = rep.disassemble_article(
        scraped_article_id=scraped_id,
        source_url=url,
        raw_text=raw_text,
        title=body.title or "",
        platform=body.platform or "",
        notes=body.notes,
        use_llm=body.use_llm,
    )
    dis = hydrate_disassembly(res)
    return {"ok": True, "disassembly": dis, **dis}


@router.post("/clone/video")
async def clone_video_route(body: CloneVideoRequest) -> dict[str, Any]:
    try:
        res = rep.clone_video_from_disassembly(
            disassembly_id=body.disassembly_id,
            dossier_id=int(body.dossier_id or 0),
            topic=(body.topic or body.topic_prompt or "").strip(),
            target_platform=body.target_platform,
            aspect_ratio=body.aspect_ratio,
            voice_id=body.voice_id,
            subtitle_style=body.subtitle_style,
            bgm_style=body.bgm_style,
            use_llm=body.use_llm,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"借骨换肉克隆视频失败：{exc}") from exc
    proj = hydrate_video_project(res.get("project") if isinstance(res.get("project"), dict) else res)
    return {"ok": True, "project": proj, "video": proj, "originality": res.get("originality", {}), **proj}


@router.post("/clone/article")
async def clone_article_route(body: CloneArticleRequest) -> dict[str, Any]:
    try:
        res = rep.clone_article_from_disassembly(
            disassembly_id=body.disassembly_id,
            dossier_id=int(body.dossier_id or 0),
            topic=(body.topic or body.topic_prompt or "").strip(),
            theme_id=body.theme_id,
            link_footnotes_enabled=body.link_footnotes_enabled,
            use_llm=body.use_llm,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"借骨换肉仿写文章失败：{exc}") from exc
    art = hydrate_article(res.get("article") if isinstance(res.get("article"), dict) else res)
    return {"ok": True, "article": art, "originality": res.get("originality", {}), **art}


@router.post("/audit")
async def audit_originality_route(body: OriginalityAuditRequest) -> dict[str, Any]:
    report = rep.audit_originality(
        candidate_text=body.draft_text,
        source_text=body.source_text,
        source_dhash=body.source_dhash,
        candidate_dhash=body.candidate_dhash,
    )
    return {"ok": True, "audit": report, **report}


async def _try_hydrate_url_source(
    source_url: str,
    raw_text: str,
    title: str,
) -> tuple[str, str]:
    """Attempt `scrape_article` when `source_url` is given and `raw_text` is empty, degrading gracefully offline."""
    url = (source_url or "").strip()
    txt = (raw_text or "").strip()
    ttl = (title or "").strip()
    if not url or txt:
        return (txt, ttl)

    # Fast-path curated benchmark preset URLs
    for preset in rep.OMNI_BENCHMARK_PRESETS:
        if url == preset["source_url"] or preset["id"] in url:
            return (preset["raw_text"], ttl or preset["source_title"])

    try:
        scraped = await scrape_article(url, timeout_sec=5.0)
        if isinstance(scraped, dict):
            extracted_txt = str(scraped.get("markdown_content") or scraped.get("plain_text") or "").strip()
            extracted_ttl = str(scraped.get("title") or "").strip()
            if extracted_txt:
                txt = extracted_txt
            if extracted_ttl and not ttl:
                ttl = extracted_ttl
    except Exception:
        # Cleanly fall back to `analyze_omni_source` platform-aware metadata/sample resolution
        pass

    return (txt, ttl)


@router.get("/omni-presets")
async def get_omni_presets_route(limit: int = 20) -> dict[str, Any]:
    return rep.get_omni_presets(history_limit=limit)


@router.get("/omni-clones/{clone_id}")
async def get_omni_clone_detail_route(clone_id: int) -> dict[str, Any]:
    item = rep.get_omni_clone(clone_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"未找到爆款复制记录 #{clone_id}")
    return {"ok": True, "clone": item, **item}


@router.post("/omni-analyze")
async def omni_analyze_route(body: OmniAnalyzeRequest) -> dict[str, Any]:
    source_url = (body.source_url or "").strip()
    raw_text = (body.raw_text or body.source_text or "").strip()
    title = (body.title or body.source_title or "").strip()

    raw_text, title = await _try_hydrate_url_source(source_url, raw_text, title)
    analysis = rep.analyze_omni_source(
        source_url=source_url,
        raw_text=raw_text,
        source_platform=body.source_platform or "auto",
        title=title,
    )
    return {"ok": True, "analysis": analysis}


@router.post("/omni-clone")
async def omni_clone_route(body: OmniCloneRequest) -> dict[str, Any]:
    source_url = (body.source_url or "").strip()
    source_text = (body.source_text or body.raw_text or "").strip()
    source_title = (body.source_title or "").strip()

    source_text, source_title = await _try_hydrate_url_source(source_url, source_text, source_title)
    res = rep.run_omni_clone(
        source_url=source_url,
        source_text=source_text,
        source_title=source_title,
        new_topic=(body.new_topic or "").strip(),
        angle_id=body.angle_id or "first_hand_test",
        style_persona=body.style_persona or "khazix_live",
        personal_experience=body.personal_experience or "",
        target_platforms=body.target_platforms,
        xhs_card_count=int(body.xhs_card_count or 6),
        xhs_template=body.xhs_template or "cream_magazine",
        wechat_theme=body.wechat_theme or "wenyan_lapis",
    )
    return res


@router.post("/xhs-render-cards")
async def xhs_render_cards_route(body: XhsRenderCardsRequest) -> dict[str, Any]:
    return rep.rerender_xhs_cards(
        clone_id=body.clone_id,
        template_id=body.template_id or "cream_magazine",
        cards=body.cards or None,
        instruction=body.instruction,
    )


@router.post("/handoff")
async def omni_handoff_route(body: OmniHandoffRequest) -> dict[str, Any]:
    try:
        return rep.handoff_omni_clone(
            clone_id=int(body.clone_id),
            target=body.target,
            platform=body.platform,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

