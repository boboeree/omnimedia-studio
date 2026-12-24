"""Editorial Studio router: agent-cast generation, 8 WeChat themes, HKR score, cover, 3:4 cards, multi-platform rewrites."""

from __future__ import annotations

import json
import uuid
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import (
    ArticleGenerateRequest,
    ArticleRenderRequest,
    ArticleUpdateRequest,
    RewriteRequest,
    SliceCardsRequest,
    hydrate_article,
)
from packages.core.config import COVERS_DIR
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from packages.editorial_studio import facade as ed
from packages.video_engine.facade import generate_cover

router = APIRouter(prefix="/api/editorial", tags=["editorial"])


def _load_article_or_404(article_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM articles WHERE id = ?", (int(article_id),)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"未找到文章 #{article_id}")
    return row_to_dict(row)


@router.get("/themes")
async def get_themes() -> dict[str, Any]:
    themes = ed.list_wechat_themes()
    return {"themes": themes, "items": themes, "count": len(themes)}


@router.get("/articles")
async def get_articles(limit: int = 40) -> dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM articles ORDER BY id DESC LIMIT ?",
            (max(1, min(200, limit)),),
        ).fetchall()
    items = [hydrate_article(r) for r in rows_to_dicts(rows)]
    return {"articles": items, "items": items, "count": len(items)}


@router.get("/articles/{article_id}")
async def get_article_detail(article_id: int) -> dict[str, Any]:
    art = hydrate_article(_load_article_or_404(article_id))
    return {"article": art, **art}


@router.post("/articles/generate")
async def generate_article(body: ArticleGenerateRequest) -> dict[str, Any]:
    if not body.topic.strip():
        raise HTTPException(status_code=400, detail="topic 不能为空")
    theme_id = body.theme_id or body.theme or "vermilion_editorial"
    res = ed.generate_article_with_cast(
        topic=body.topic.strip(),
        dossier_id=int(body.dossier_id or 0),
        notes=body.notes,
        theme_id=theme_id,
        link_footnotes_enabled=body.link_footnotes_enabled,
        use_llm=body.use_llm,
        save=True,
    )
    raw = res.get("article") if isinstance(res.get("article"), dict) else res
    art_id = int(raw.get("id") or res.get("id") or 0)
    if art_id:
        art = hydrate_article(_load_article_or_404(art_id))
    else:
        art = hydrate_article(raw)
    return {"ok": True, "article": art, **art}


@router.put("/articles/{article_id}")
async def update_article(article_id: int, body: ArticleUpdateRequest) -> dict[str, Any]:
    existing = _load_article_or_404(article_id)
    updates: dict[str, Any] = {}
    if body.title is not None:
        updates["title"] = body.title.strip()
    if body.subtitle is not None:
        updates["subtitle"] = body.subtitle.strip()
    if body.topic is not None:
        updates["topic"] = body.topic.strip()
    if body.markdown_content is not None:
        updates["markdown_content"] = body.markdown_content
        updates["word_count"] = len(body.markdown_content)
    if body.theme is not None:
        updates["theme"] = body.theme
    if body.link_footnotes_enabled is not None:
        updates["link_footnotes_enabled"] = 1 if body.link_footnotes_enabled else 0
    if body.status is not None:
        updates["status"] = body.status

    if body.markdown_content is not None or body.theme is not None or body.link_footnotes_enabled is not None:
        md = str(updates.get("markdown_content", existing.get("markdown_content") or ""))
        title = str(updates.get("title", existing.get("title") or ""))
        subtitle = str(updates.get("subtitle", existing.get("subtitle") or ""))
        theme_id = str(updates.get("theme", existing.get("theme") or "vermilion_editorial"))
        fn_enabled = bool(updates.get("link_footnotes_enabled", existing.get("link_footnotes_enabled", 1)))
        rendered = ed.render_wechat_article(
            markdown_content=md,
            title=title,
            subtitle=subtitle,
            theme_id=theme_id,
            link_footnotes_enabled=fn_enabled,
        )
        updates["wechat_html"] = rendered.get("html", "")

    updates["updated_at"] = utc_now()
    with get_conn() as conn:
        set_sql = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE articles SET {set_sql} WHERE id = ?", (*updates.values(), int(article_id)))
        conn.commit()
    art = hydrate_article(_load_article_or_404(article_id))
    return {"ok": True, "article": art, **art}


@router.delete("/articles/{article_id}")
async def delete_article(article_id: int) -> dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM articles WHERE id = ?", (int(article_id),))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"未找到文章 #{article_id}")
    return {"ok": True, "deleted": int(article_id)}


@router.post("/articles/{article_id}/render")
async def render_article(article_id: int, body: ArticleRenderRequest) -> dict[str, Any]:
    existing = _load_article_or_404(article_id)
    kwargs: dict[str, Any] = {
        "markdown_content": str(existing.get("markdown_content") or ""),
        "title": str(existing.get("title") or ""),
        "subtitle": str(existing.get("subtitle") or ""),
        "theme_id": body.theme,
        "link_footnotes_enabled": body.link_footnotes_enabled,
    }
    if body.cta_text is not None:
        kwargs["cta_text"] = body.cta_text
    rendered = ed.render_wechat_article(**kwargs)
    html = str(rendered.get("html") or "")
    with get_conn() as conn:
        conn.execute(
            "UPDATE articles SET wechat_html = ?, theme = ?, link_footnotes_enabled = ?, updated_at = ? WHERE id = ?",
            (html, body.theme, 1 if body.link_footnotes_enabled else 0, utc_now(), int(article_id)),
        )
        conn.commit()
    art = hydrate_article(_load_article_or_404(article_id))
    return {
        "ok": True,
        "html": html,
        "wechat_html": html,
        "footnotes": rendered.get("footnotes", []),
        "article": art,
        **art,
    }


@router.post("/articles/{article_id}/hkr")
async def evaluate_hkr(article_id: int) -> dict[str, Any]:
    existing = _load_article_or_404(article_id)
    hkr = ed.evaluate_article_hkr(
        markdown_content=str(existing.get("markdown_content") or ""),
        title=str(existing.get("title") or ""),
    )
    with get_conn() as conn:
        conn.execute(
            "UPDATE articles SET hkr_score_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(hkr, ensure_ascii=False), utc_now(), int(article_id)),
        )
        conn.commit()
    return {"ok": True, "hkr_score": hkr, "hkr": hkr, **hkr}


@router.post("/articles/{article_id}/cover")
async def generate_article_cover(article_id: int) -> dict[str, Any]:
    existing = _load_article_or_404(article_id)
    out_path = COVERS_DIR / f"article_{article_id}_{uuid.uuid4().hex[:6]}_2p35.png"
    cover_path = generate_cover(
        title=str(existing.get("title") or "深度观察")[:30],
        out_path=out_path,
        subtitle=str(existing.get("subtitle") or "")[:40],
        badge="公众号头条 · 深度拆解",
        aspect="2.35:1",
    )
    with get_conn() as conn:
        conn.execute(
            "UPDATE articles SET cover_path = ?, updated_at = ? WHERE id = ?",
            (cover_path, utc_now(), int(article_id)),
        )
        conn.commit()
    art = hydrate_article(_load_article_or_404(article_id))
    return {"ok": True, "cover_url": art["cover_url"], "url": art["cover_url"], "article": art}


@router.post("/articles/{article_id}/slice-cards")
async def slice_cards(article_id: int, body: SliceCardsRequest | None = None) -> dict[str, Any]:
    req = body or SliceCardsRequest()
    existing = _load_article_or_404(article_id)
    theme_id = req.theme or str(existing.get("theme") or "vermilion_editorial")
    result = ed.slice_social_cards(
        markdown_content=str(existing.get("markdown_content") or ""),
        title=str(existing.get("title") or ""),
        theme_id=theme_id,
        max_cards=max(1, min(12, req.max_cards)),
        brand=req.brand,
        prefix=f"art_{article_id}_{uuid.uuid4().hex[:6]}",
    )
    cards = result.get("cards", [])
    with get_conn() as conn:
        conn.execute(
            "UPDATE articles SET cards_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(cards, ensure_ascii=False), utc_now(), int(article_id)),
        )
        conn.commit()
    art = hydrate_article(_load_article_or_404(article_id))
    return {"ok": True, "cards": art["cards"], "social_cards": art["cards"], "count": len(art["cards"]), "article": art}


@router.post("/articles/{article_id}/rewrite")
async def rewrite_article(article_id: int, body: RewriteRequest | None = None) -> dict[str, Any]:
    req = body or RewriteRequest()
    existing = _load_article_or_404(article_id)
    rewrites = ed.rewrite_for_platforms(
        title=str(existing.get("title") or ""),
        markdown_content=str(existing.get("markdown_content") or ""),
        platforms=req.platforms,
        use_llm=req.use_llm,
    )
    with get_conn() as conn:
        conn.execute(
            "UPDATE articles SET rewrites_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(rewrites, ensure_ascii=False), utc_now(), int(article_id)),
        )
        conn.commit()
    return {"ok": True, "rewrites": rewrites}
