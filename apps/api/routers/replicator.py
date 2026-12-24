"""Viral Replicator Lab router: dossiers, video/article disassembly, 拆骨换肉 cloning, and originality audit."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import (
    CloneArticleRequest,
    CloneVideoRequest,
    DisassembleArticleRequest,
    DisassembleVideoRequest,
    DossierCreateRequest,
    OriginalityAuditRequest,
    hydrate_article,
    hydrate_disassembly,
    hydrate_video_project,
)
from packages.core.database import get_conn
from packages.omni_crawlers.facade import extract_media, scrape_article
from packages.viral_replicator import facade as rep

router = APIRouter(prefix="/api/replicator", tags=["replicator"])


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
