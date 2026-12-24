"""FastAPI application entrypoint for OmniMedia Studio (声浪工坊)."""
from __future__ import annotations

import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend.config import (
    AIHOT_CATEGORIES,
    AIHOT_THRESHOLDS,
    COOKIES_DIR,
    COVERS_DIR,
    DEFAULT_VOICE_OPTIONS,
    FRONTEND_DIR,
    OSS_RESEARCH_MATRIX,
    PLATFORM_SPECS,
    STORAGE_DIR,
)
from backend.database import get_all_settings, get_conn, get_setting, init_db, row_to_dict, rows_to_dicts, set_setting, utc_now
from backend.services.aihot_engine import (
    add_ai_source,
    compile_daily_digest,
    get_digest,
    list_ai_clusters,
    list_ai_items,
    list_ai_sources,
    list_digests,
    refresh_aihot_feeds,
    toggle_ai_source,
)
from backend.services.compliance_and_publisher import (
    autofix_platform,
    build_default_payloads,
    execute_omni_publish,
    list_publish_jobs,
    validate_platform,
)
from backend.services.ideation_agent import (
    ANGLES_META,
    analyze_topic,
    clean_ai_cliches,
    evaluate_originality,
    generate_article,
    generate_video_script,
)
from backend.services.playwright_publishers import cookie_status
from backend.services.trend_radar import list_trends, refresh_all_trends, search_benchmarks
from backend.services.video_composer import compose_video_project, decorate_video_project
from backend.services.video_extractor import (
    dewatermark_video,
    extract_video,
    get_asset,
    list_assets,
    save_uploaded_video,
)
from backend.services.visual_generator import generate_cover
from backend.services.wechat_formatter import WECHAT_THEMES, render_wechat_html


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    # Warm-start live data only when tables are empty so first load is rich without blocking restarts
    try:
        if not list_trends(limit=1):
            await refresh_all_trends()
    except Exception:
        pass
    try:
        if not list_ai_items(limit=1):
            await refresh_aihot_feeds(limit_per_source=5)
    except Exception:
        pass
    yield


app = FastAPI(title="OmniMedia Studio 声浪工坊 API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/media", StaticFiles(directory=str(STORAGE_DIR)), name="media")
if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


# ── Pydantic Request Models ────────────────────────────────────────────────────

class AISourceCreate(BaseModel):
    name: str
    feed_url: str
    kind: str = "rss"
    tier: str = "T2"
    first_party: bool = False


class AISourceToggle(BaseModel):
    enabled: bool


class DigestConvertReq(BaseModel):
    digest_id: int = 0
    theme: str = "vermilion_editorial"
    target_platform: str = "douyin"
    voice_id: str = "zh-CN-XiaoxiaoNeural"


class AnalyzeReq(BaseModel):
    topic_title: str
    topic_summary: str = ""
    platform: str = "综合"
    persona: str = ""


class ExtractReq(BaseModel):
    raw_input: str
    max_seconds: int = 15


class DewatermarkReq(BaseModel):
    asset_id: int
    region: str = "top_right"
    crop_bars: bool = False
    flip_horizontal: bool = False
    color_boost: bool = True
    speed_factor: float = 1.02


class ArticleGenerateReq(BaseModel):
    trend_id: int = 0
    source_type: str = "trend"
    topic_title: str
    topic_summary: str = ""
    angle_key: str = "contrarian"
    theme: str = "vermilion_editorial"
    persona: str = ""


class ArticleRenderReq(BaseModel):
    article_id: int = 0
    title: str = ""
    digest: str = ""
    markdown_content: str
    theme: str = "vermilion_editorial"
    auto_clean_cliches: bool = False


class VideoScriptReq(BaseModel):
    trend_id: int = 0
    topic_title: str
    topic_summary: str = ""
    angle_key: str = "contrarian"
    target_platform: str = "douyin"
    voice_id: str = "zh-CN-YunxiNeural"
    speech_rate: str = "+6%"
    bgm_style: str = "tech_pulse"
    theme: str = "vermilion"
    preferred_asset_id: int = 0


class VideoUpdateReq(BaseModel):
    title: Optional[str] = None
    short_title: Optional[str] = None
    target_platform: Optional[str] = None
    aspect_ratio: Optional[str] = None
    voice_id: Optional[str] = None
    speech_rate: Optional[str] = None
    bgm_style: Optional[str] = None
    theme: Optional[str] = None
    scenes: Optional[List[Dict[str, Any]]] = None


class CoverReq(BaseModel):
    title: str
    subtitle: str = "反同质化原创深度"
    badge: str = "精选解读"
    ratio: str = "2.35:1"
    theme: str = "vermilion"
    article_id: int = 0


class PublishAdaptReq(BaseModel):
    article_id: int = 0
    video_id: int = 0


class PublishValidateReq(BaseModel):
    payloads: Dict[str, Dict[str, Any]]
    platforms: Optional[List[str]] = None


class PublishExecuteReq(BaseModel):
    payloads: Dict[str, Dict[str, Any]]
    platforms: Optional[List[str]] = None
    article_id: int = 0
    video_id: int = 0
    auto_fix_before_publish: bool = True


class SettingsUpdateReq(BaseModel):
    persona: Optional[str] = None
    author_name: Optional[str] = None
    llm_base_url: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    wechat_app_id: Optional[str] = None
    wechat_app_secret: Optional[str] = None


# ── Helpers ────────────────────────────────────────────────────────────────────

def _decorate_article(a: Dict[str, Any]) -> Dict[str, Any]:
    if not a:
        return a
    cp = a.get("cover_path") or ""
    if cp and Path(cp).exists():
        a["cover_url"] = f"/media/covers/{Path(cp).name}"
    return a


# ── Frontend Entry ─────────────────────────────────────────────────────────────

@app.get("/")
def serve_index():
    return FileResponse(str(FRONTEND_DIR / "index.html"))


# ── Dashboard & Metadata ───────────────────────────────────────────────────────

@app.get("/api/dashboard")
def api_dashboard():
    with get_conn() as conn:
        counts = {
            "ai_items": conn.execute("SELECT COUNT(*) FROM ai_items").fetchone()[0],
            "ai_selected": conn.execute("SELECT COUNT(*) FROM ai_items WHERE selected = 1").fetchone()[0],
            "ai_clusters": conn.execute("SELECT COUNT(*) FROM ai_clusters").fetchone()[0],
            "ai_digests": conn.execute("SELECT COUNT(*) FROM ai_digests").fetchone()[0],
            "trends": conn.execute("SELECT COUNT(*) FROM trends").fetchone()[0],
            "assets": conn.execute("SELECT COUNT(*) FROM assets").fetchone()[0],
            "articles": conn.execute("SELECT COUNT(*) FROM articles").fetchone()[0],
            "videos": conn.execute("SELECT COUNT(*) FROM video_projects").fetchone()[0],
            "publish_jobs": conn.execute("SELECT COUNT(*) FROM publish_jobs").fetchone()[0],
        }
    return {
        "counts": counts,
        "categories": AIHOT_CATEGORIES,
        "thresholds": AIHOT_THRESHOLDS,
        "angles": ANGLES_META,
        "voices": DEFAULT_VOICE_OPTIONS,
        "wechat_themes": WECHAT_THEMES,
        "platform_specs": PLATFORM_SPECS,
        "cookies": cookie_status(),
    }


@app.get("/api/oss-research")
def api_oss_research():
    return {"items": OSS_RESEARCH_MATRIX}


# ── AIHOT Intelligence Feed & Daily Digest Endpoints ───────────────────────────

@app.post("/api/aihot/refresh")
async def api_aihot_refresh(limit_per_source: int = Query(6, ge=1, le=20)):
    return await refresh_aihot_feeds(limit_per_source=limit_per_source)


@app.get("/api/aihot/items")
def api_aihot_items(
    selected_only: bool = False,
    category: str = "all",
    entity: str = "",
    limit: int = 40,
):
    return {"items": list_ai_items(selected_only=selected_only, category=category, entity=entity, limit=limit)}


@app.get("/api/aihot/clusters")
def api_aihot_clusters(limit: int = 12):
    return {"clusters": list_ai_clusters(limit=limit)}


@app.get("/api/aihot/sources")
def api_aihot_sources():
    return {"sources": list_ai_sources(), "thresholds": AIHOT_THRESHOLDS}


@app.post("/api/aihot/sources")
def api_aihot_add_source(req: AISourceCreate):
    return {"source": add_ai_source(req.name, req.feed_url, req.kind, req.tier, req.first_party)}


@app.patch("/api/aihot/sources/{source_id}")
def api_aihot_toggle_source(source_id: str, req: AISourceToggle):
    return {"source": toggle_ai_source(source_id, req.enabled)}


@app.get("/api/aihot/digests")
def api_aihot_digests(limit: int = 10):
    return {"digests": list_digests(limit=limit)}


@app.post("/api/aihot/digest/compile")
def api_aihot_compile_digest(max_items: int = Query(10, ge=3, le=20)):
    return {"digest": compile_daily_digest(max_items=max_items)}


@app.post("/api/aihot/digest/to-article")
def api_aihot_digest_to_article(req: DigestConvertReq):
    digest = get_digest(req.digest_id) if req.digest_id else (list_digests(limit=1)[0] if list_digests(limit=1) else compile_daily_digest())
    author = str(get_setting("author_name", "声浪观察局"))
    md, _ = clean_ai_cliches(digest["markdown_content"])
    cover_path = COVERS_DIR / f"digest_cover_{digest['id']}.png"
    generate_cover(
        title=digest["title"][:30],
        subtitle=digest["lead_summary"][:36],
        badge="AI 前沿日报",
        ratio="2.35:1",
        theme="vermilion",
        out_path=cover_path,
    )
    cover_url = f"/media/covers/{cover_path.name}"
    html = render_wechat_html(md, title=digest["title"], author=author, digest=digest["lead_summary"], theme=req.theme, cover_url=cover_url)
    orig = evaluate_originality(md, "")
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO articles (trend_id, source_type, title, subtitle, digest, angle_type, persona, markdown_content, wechat_html, theme, cover_path, originality_score, compliance_json, created_at, updated_at)
            VALUES (?, 'aihot_digest', ?, 'AIHOT 精选早报', ?, 'playbook', ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                digest["id"],
                digest["title"][:62],
                digest["lead_summary"][:118],
                str(get_setting("persona", "")),
                md,
                html,
                req.theme,
                str(cover_path),
                orig["score"],
                json.dumps(orig, ensure_ascii=False),
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM articles WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"article": _decorate_article(row_to_dict(row) or {}), "digest": digest}


@app.post("/api/aihot/digest/to-video")
def api_aihot_digest_to_video(req: DigestConvertReq):
    digest = get_digest(req.digest_id) if req.digest_id else (list_digests(limit=1)[0] if list_digests(limit=1) else compile_daily_digest())
    flat_items: List[Dict[str, Any]] = []
    for sec in digest.get("sections") or []:
        flat_items.extend(sec.get("items") or [])
    top3 = flat_items[:3]

    scenes: List[Dict[str, Any]] = [
        {
            "scene_no": 1,
            "chapter": "01 AI早报开场",
            "visual_title": f"AI 前沿日报 · {digest['issue_date']}",
            "visual_bullets": [f"一手双评精选 {digest['item_count']} 条动态", "过滤营销噪音，只看高信噪比情报"],
            "narration": f"早上好，今天是{digest['issue_date']}。我从全球一手 AI 信源里帮你筛完了噪声，直接带你看今天最值得盯的{len(top3)}件大事。",
            "subtitle_highlight": f"一手双评筛选今日 {len(top3)} 件 AI 大事",
            "duration_hint": 6.5,
            "asset_id": 0,
        }
    ]
    for i, it in enumerate(top3, 2):
        short_t = str(it["zh_title"])[:22]
        scenes.append(
            {
                "scene_no": i,
                "chapter": f"0{i} {it['source_name'][:12]}",
                "visual_title": short_t,
                "visual_bullets": [f"分级：{it['tier']} · 双评均值 {it['final_score']} 分", str(it["recommend_reason"])[:28]],
                "narration": f"第{i - 1}条来自{it['source_name']}。{short_t}。{str(it['answer_summary'])[:65]}。",
                "subtitle_highlight": short_t,
                "duration_hint": 8.0,
                "asset_id": 0,
            }
        )
    scenes.append(
        {
            "scene_no": len(scenes) + 1,
            "chapter": "05 行动总结",
            "visual_title": "普通人怎么跟进？",
            "visual_bullets": ["挑 1 条实测做成对比图文", "关注获取每日一手 AIHOT 精选"],
            "narration": "信息差越来越短，把一条情报变成你的实测记录才算资产。评论区回复日报，明天同一时间继续为你过滤噪音。",
            "subtitle_highlight": "关注我，每天过滤 90% 的 AI 噪音",
            "duration_hint": 6.5,
            "asset_id": 0,
        }
    )

    ratio_map = {"douyin": "9:16", "wechat_channels": "3:4", "bilibili": "16:9"}
    short_title = f"{digest['issue_date'][5:].replace('-', '月')}日AI精选早报"[:16]
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO video_projects (trend_id, title, short_title, target_platform, aspect_ratio, angle_type, voice_id, speech_rate, bgm_style, theme, scenes_json, status, created_at)
            VALUES (?, ?, ?, ?, ?, 'playbook', ?, '+8%', 'tech_pulse', 'vermilion', ?, 'draft', ?)
            """,
            (
                digest["id"],
                f"60秒看懂今日 AI 圈 {len(top3)} 件大事（{digest['issue_date']}）",
                short_title,
                req.target_platform,
                ratio_map.get(req.target_platform, "9:16"),
                req.voice_id,
                json.dumps(scenes, ensure_ascii=False),
                utc_now(),
            ),
        )
        row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"video": decorate_video_project(row_to_dict(row) or {})}


# ── General Trend Radar & Ideation ─────────────────────────────────────────────

@app.get("/api/trends")
def api_trends(platform: str = "all", keyword: str = "", limit: int = 80):
    return {"trends": list_trends(platform=platform, keyword=keyword, limit=limit)}


@app.post("/api/trends/refresh")
async def api_trends_refresh():
    return await refresh_all_trends()


@app.get("/api/benchmarks/search")
def api_benchmarks_search(keyword: str = ""):
    return search_benchmarks(keyword)


@app.post("/api/ideation/analyze")
def api_ideation_analyze(req: AnalyzeReq):
    return analyze_topic(req.topic_title, req.topic_summary, req.platform, req.persona)


# ── Video Extractor & Dewatermarking ───────────────────────────────────────────

@app.get("/api/assets")
def api_assets():
    return {"assets": list_assets(limit=40)}


@app.post("/api/extractor/extract")
def api_extract_video(req: ExtractReq):
    try:
        asset = extract_video(req.raw_input, max_seconds=max(5, min(30, req.max_seconds)))
        return {"asset": asset}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/extractor/upload")
async def api_upload_video(file: UploadFile = File(...)):
    content = await file.read()
    if len(content) > 60 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="上传文件超过 60MB 限制")
    asset = save_uploaded_video(file.filename or "upload.mp4", content)
    return {"asset": asset}


@app.post("/api/extractor/dewatermark")
def api_dewatermark(req: DewatermarkReq):
    try:
        asset = dewatermark_video(
            asset_id=req.asset_id,
            region=req.region,
            crop_bars=req.crop_bars,
            flip_horizontal=req.flip_horizontal,
            color_boost=req.color_boost,
            speed_factor=req.speed_factor,
        )
        return {"asset": asset}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ── WeChat Article Studio ──────────────────────────────────────────────────────

@app.get("/api/articles")
def api_list_articles():
    with get_conn() as conn:
        rows = rows_to_dicts(conn.execute("SELECT * FROM articles ORDER BY id DESC LIMIT 30").fetchall())
    return {"articles": [_decorate_article(r) for r in rows]}


@app.post("/api/articles/generate")
def api_generate_article(req: ArticleGenerateReq):
    gen = generate_article(req.topic_title, req.topic_summary, req.angle_key, req.persona)
    author = str(get_setting("author_name", "声浪观察局"))
    cover_path = COVERS_DIR / f"article_cover_{abs(hash(gen['title'])) % 999999}.png"
    generate_cover(
        title=gen["title"][:28],
        subtitle=gen["digest"][:34],
        badge="公众号原创深度",
        ratio="2.35:1",
        theme="vermilion" if "vermilion" in req.theme else ("emerald" if "emerald" in req.theme else "paper"),
        out_path=cover_path,
    )
    cover_url = f"/media/covers/{cover_path.name}"
    html = render_wechat_html(gen["markdown_content"], gen["title"], author, gen["digest"], req.theme, cover_url=cover_url)
    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO articles (trend_id, source_type, title, subtitle, digest, angle_type, persona, markdown_content, wechat_html, theme, cover_path, originality_score, compliance_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                req.trend_id,
                req.source_type,
                gen["title"],
                gen["subtitle"],
                gen["digest"],
                gen["angle_type"],
                gen["persona"],
                gen["markdown_content"],
                html,
                req.theme,
                str(cover_path),
                gen["originality"]["score"],
                json.dumps(gen["originality"], ensure_ascii=False),
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM articles WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"article": _decorate_article(row_to_dict(row) or {}), "originality": gen["originality"]}


@app.post("/api/articles/render-wechat")
def api_render_wechat(req: ArticleRenderReq):
    md = req.markdown_content
    cleaned_notes: List[str] = []
    if req.auto_clean_cliches:
        md, cleaned_notes = clean_ai_cliches(md)
    author = str(get_setting("author_name", "声浪观察局"))
    cover_url = ""
    if req.article_id:
        with get_conn() as conn:
            old = conn.execute("SELECT cover_path FROM articles WHERE id = ?", (req.article_id,)).fetchone()
        if old and old["cover_path"] and Path(old["cover_path"]).exists():
            cover_url = f"/media/covers/{Path(old['cover_path']).name}"
    html = render_wechat_html(md, req.title, author, req.digest, req.theme, cover_url=cover_url)
    orig = evaluate_originality(md, "")
    if req.article_id:
        with get_conn() as conn:
            conn.execute(
                """
                UPDATE articles SET title=?, digest=?, markdown_content=?, wechat_html=?, theme=?, originality_score=?, compliance_json=?, updated_at=?
                WHERE id=?
                """,
                (req.title[:64], req.digest[:120], md, html, req.theme, orig["score"], json.dumps(orig, ensure_ascii=False), utc_now(), req.article_id),
            )
    return {"markdown_content": md, "wechat_html": html, "originality": orig, "cleaned_notes": cleaned_notes}


@app.post("/api/videos/cover")
def api_generate_cover(req: CoverReq):
    path = generate_cover(req.title, req.subtitle, req.badge, ratio=req.ratio, theme=req.theme)
    url = f"/media/covers/{path.name}"
    if req.article_id:
        with get_conn() as conn:
            conn.execute("UPDATE articles SET cover_path=?, updated_at=? WHERE id=?", (str(path), utc_now(), req.article_id))
    return {"cover_path": str(path), "cover_url": url}


# ── AI Video Studio Endpoints ──────────────────────────────────────────────────

@app.get("/api/videos")
def api_list_videos():
    with get_conn() as conn:
        rows = rows_to_dicts(conn.execute("SELECT * FROM video_projects ORDER BY id DESC LIMIT 30").fetchall())
    return {"videos": [decorate_video_project(r) for r in rows]}


@app.post("/api/videos/script")
def api_create_video_script(req: VideoScriptReq):
    script = generate_video_script(
        req.topic_title,
        req.topic_summary,
        req.angle_key,
        req.target_platform,
        preferred_asset_id=req.preferred_asset_id,
    )
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO video_projects (trend_id, title, short_title, target_platform, aspect_ratio, angle_type, voice_id, speech_rate, bgm_style, theme, scenes_json, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)
            """,
            (
                req.trend_id,
                script["title"],
                script["short_title"],
                req.target_platform,
                script["aspect_ratio"],
                req.angle_key,
                req.voice_id,
                req.speech_rate,
                req.bgm_style,
                req.theme,
                json.dumps(script["scenes"], ensure_ascii=False),
                utc_now(),
            ),
        )
        row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (cur.lastrowid,)).fetchone()
    return {"video": decorate_video_project(row_to_dict(row) or {})}


@app.patch("/api/videos/{project_id}")
def api_update_video(project_id: int, req: VideoUpdateReq):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="视频项目不存在")
        updates: Dict[str, Any] = {}
        for field in ("title", "short_title", "target_platform", "aspect_ratio", "voice_id", "speech_rate", "bgm_style", "theme"):
            val = getattr(req, field)
            if val is not None:
                updates[field] = val
        if req.scenes is not None:
            updates["scenes_json"] = json.dumps(req.scenes, ensure_ascii=False)
        if updates:
            cols = ", ".join(f"{k}=?" for k in updates)
            conn.execute(f"UPDATE video_projects SET {cols} WHERE id=?", (*updates.values(), project_id))
        updated = conn.execute("SELECT * FROM video_projects WHERE id = ?", (project_id,)).fetchone()
    return {"video": decorate_video_project(row_to_dict(updated) or {})}


@app.post("/api/videos/render/{project_id}")
async def api_render_video(project_id: int):
    try:
        video = await compose_video_project(project_id)
        return {"video": video}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


# ── Multi-Platform Compliance & Publisher ──────────────────────────────────────

@app.post("/api/publish/adapt")
def api_publish_adapt(req: PublishAdaptReq):
    article = video = None
    with get_conn() as conn:
        if req.article_id:
            article = row_to_dict(conn.execute("SELECT * FROM articles WHERE id = ?", (req.article_id,)).fetchone())
        else:
            article = row_to_dict(conn.execute("SELECT * FROM articles ORDER BY id DESC LIMIT 1").fetchone())
        if req.video_id:
            video = row_to_dict(conn.execute("SELECT * FROM video_projects WHERE id = ?", (req.video_id,)).fetchone())
        else:
            video = row_to_dict(conn.execute("SELECT * FROM video_projects WHERE status='rendered' ORDER BY id DESC LIMIT 1").fetchone())
            if not video:
                video = row_to_dict(conn.execute("SELECT * FROM video_projects ORDER BY id DESC LIMIT 1").fetchone())

    payloads = build_default_payloads(article, video)
    reports = {pf: validate_platform(pf, pl) for pf, pl in payloads.items()}
    return {"payloads": payloads, "reports": reports, "article_id": (article or {}).get("id", 0), "video_id": (video or {}).get("id", 0)}


@app.post("/api/publish/validate")
def api_publish_validate(req: PublishValidateReq):
    targets = req.platforms or list(req.payloads.keys())
    reports = {pf: validate_platform(pf, req.payloads.get(pf, {})) for pf in targets}
    return {"reports": reports, "all_passed": all(r["passed"] for r in reports.values())}


@app.post("/api/publish/autofix")
def api_publish_autofix(req: PublishValidateReq):
    targets = req.platforms or list(req.payloads.keys())
    fixed_payloads = {pf: autofix_platform(pf, req.payloads.get(pf, {})) for pf in targets}
    reports = {pf: validate_platform(pf, fixed_payloads[pf]) for pf in targets}
    return {"payloads": fixed_payloads, "reports": reports, "all_passed": all(r["passed"] for r in reports.values())}


@app.post("/api/publish/execute")
async def api_publish_execute(req: PublishExecuteReq):
    return await execute_omni_publish(
        payloads=req.payloads,
        platforms=req.platforms,
        article_id=req.article_id,
        video_id=req.video_id,
        auto_fix_before_publish=req.auto_fix_before_publish,
    )


@app.get("/api/publish/jobs")
def api_publish_jobs():
    return {"jobs": list_publish_jobs(limit=25)}


# ── Settings & Cookies ─────────────────────────────────────────────────────────

@app.get("/api/settings")
def api_get_settings():
    return {"settings": get_all_settings(mask_secrets=True), "cookies": cookie_status()}


@app.post("/api/settings")
def api_save_settings(req: SettingsUpdateReq):
    for field in ("persona", "author_name", "llm_base_url", "llm_model", "wechat_app_id"):
        val = getattr(req, field)
        if val is not None:
            set_setting(field, val.strip())
    for sec in ("llm_api_key", "wechat_app_secret"):
        val = getattr(req, sec)
        if val is not None and "****" not in val:
            set_setting(sec, val.strip())
    return {"settings": get_all_settings(mask_secrets=True), "saved": True}


@app.post("/api/settings/cookies/{platform}")
async def api_upload_cookie(platform: str, file: UploadFile = File(...)):
    if platform not in ("douyin", "wechat_channels", "bilibili"):
        raise HTTPException(status_code=400, detail="不支持的平台标识")
    raw = await file.read()
    try:
        json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="请上传合法的 Playwright storage_state.json 文件")
    target = COOKIES_DIR / f"{platform}_storage_state.json"
    target.write_bytes(raw)
    return {"saved": True, "cookies": cookie_status()}
