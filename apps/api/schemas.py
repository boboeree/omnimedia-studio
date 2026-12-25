"""Shared Pydantic request schemas and response serialization helpers for OmniMedia Studio v2 API."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from packages.core.config import STORAGE_DIR
from packages.core.media_probe import media_url_for


class FlexibleModel(BaseModel):
    """Base schema permitting extra keys from progressive UI payloads."""

    model_config = ConfigDict(extra="allow")


# ---------------- System ----------------
class SettingsUpdate(FlexibleModel):
    settings: dict[str, Any] | None = None


class PersonaUpdate(FlexibleModel):
    name: str | None = None
    handle: str | None = None
    positioning: str | None = None
    audience: str | None = None
    tone: str | None = None
    experience_bank: str | None = None
    experience_notes: list[str] | str | None = None
    experiences: list[str] | str | None = None
    signature_cta: str | None = None
    signature_view: str | None = None
    signature: str | None = None
    forbidden_topics: str | None = None


# ---------------- AIHOT ----------------
class AihotIngestRequest(FlexibleModel):
    per_source_limit: int = 8
    use_llm: bool = True
    fetch_fulltext: bool = False
    compile_daily: bool = False
    full_pipeline: bool = False


class ClusterLockRequest(FlexibleModel):
    locked: bool = True


class PeriodicalCompileRequest(FlexibleModel):
    period_type: str = "daily"
    issue_key: str | None = None


class PromptSaveRequest(FlexibleModel):
    content: str


class SelectBenchRunRequest(FlexibleModel):
    threshold_min: int = 40
    threshold_max: int = 90
    step: int = 2
    use_llm: bool = False
    run_name: str = ""


class SourceCreateRequest(FlexibleModel):
    name: str
    kind: str = "rss"
    url: str = ""
    config: dict[str, Any] = Field(default_factory=dict)
    tier: str = "T2"
    first_party: bool = False
    owner_entity_id: str = ""
    interval_minutes: int = 120
    tags: list[str] = Field(default_factory=list)
    enabled: bool = True


class SourceUpdateRequest(FlexibleModel):
    name: str | None = None
    kind: str | None = None
    url: str | None = None
    config: dict[str, Any] | None = None
    tier: str | None = None
    enabled: bool | None = None
    interval_minutes: int | None = None
    tags: list[str] | None = None


# ---------------- Crawlers ----------------
class CrawlerRefreshRequest(FlexibleModel):
    platforms: list[str] | None = None
    per_platform_limit: int = 15
    timeout_sec: float = 10.0


class ScrapeUrlRequest(FlexibleModel):
    url: str
    timeout_sec: float = 15.0


# ---------------- Replicator ----------------
class DossierCreateRequest(FlexibleModel):
    topic: str
    keywords: list[str] = Field(default_factory=list)
    ai_item_ids: list[int] = Field(default_factory=list)
    trend_ids: list[int] = Field(default_factory=list)
    scraped_ids: list[int] = Field(default_factory=list)
    core_angle: str = ""
    use_llm: bool = True


class DisassembleVideoRequest(FlexibleModel):
    asset_id: int | None = None
    source_url: str | None = None
    file_path: str | None = None
    title: str | None = None
    platform: str | None = None
    scene_threshold: float = 0.28
    notes: str = ""
    use_llm: bool = True


class DisassembleArticleRequest(FlexibleModel):
    url: str | None = None
    source_url: str | None = None
    scraped_id: int | None = None
    scraped_article_id: int | None = None
    raw_text: str | None = None
    title: str | None = None
    platform: str | None = None
    notes: str = ""
    use_llm: bool = True


class CloneVideoRequest(FlexibleModel):
    disassembly_id: int
    dossier_id: int | None = None
    topic_prompt: str | None = None
    topic: str | None = None
    target_platform: str = "douyin"
    aspect_ratio: str = ""
    voice_id: str = "zh-CN-YunxiNeural"
    subtitle_style: str = "douyin_pop"
    bgm_style: str = "tech_pulse"
    use_llm: bool = True


class CloneArticleRequest(FlexibleModel):
    disassembly_id: int
    dossier_id: int | None = None
    topic_prompt: str | None = None
    topic: str | None = None
    theme_id: str = "vermilion_editorial"
    link_footnotes_enabled: bool = True
    use_llm: bool = True


class OriginalityAuditRequest(FlexibleModel):
    draft_text: str
    source_text: str = ""
    source_dhash: str = ""
    candidate_dhash: str = ""


# ---------------- Extractor ----------------
class ExtractMediaRequest(FlexibleModel):
    url: str
    max_seconds: int = 25


class CleanAssetRequest(FlexibleModel):
    delogo_preset: str = "corners"
    delogo_regions: list[dict[str, Any]] | None = None
    crop_black_bars: bool = True
    hflip: bool = False
    color_tweak: bool = True
    speed: float = 1.02
    strip_metadata: bool = True


# ---------------- Editorial ----------------
class ArticleGenerateRequest(FlexibleModel):
    topic: str
    dossier_id: int | None = None
    theme: str = "vermilion_editorial"
    theme_id: str | None = None
    link_footnotes_enabled: bool = True
    notes: str = ""
    use_llm: bool = True


class ArticleUpdateRequest(FlexibleModel):
    title: str | None = None
    subtitle: str | None = None
    topic: str | None = None
    markdown_content: str | None = None
    theme: str | None = None
    link_footnotes_enabled: bool | None = None
    status: str | None = None


class ArticleRenderRequest(FlexibleModel):
    theme: str = "vermilion_editorial"
    link_footnotes_enabled: bool = True
    cta_text: str | None = None


class SliceCardsRequest(FlexibleModel):
    max_cards: int = 6
    theme: str | None = None
    brand: str = "声浪工坊 · OmniMedia"


class RewriteRequest(FlexibleModel):
    platforms: list[str] | None = None
    use_llm: bool = True


# ---------------- Video Studio ----------------
class VideoProjectCreateRequest(FlexibleModel):
    title: str
    topic: str = ""
    article_id: int = 0
    dossier_id: int = 0
    disassembly_id: int = 0
    aspect_ratio: str = "9:16"
    target_platform: str = "douyin"
    voice_id: str = "zh-CN-YunxiNeural"
    subtitle_style: str = "douyin_pop"
    bgm_style: str = "tech_pulse"
    ken_burns: bool = True
    show_chapters: bool | None = None
    scenes: list[dict[str, Any]] | None = None
    chapters: list[dict[str, Any]] | None = None
    short_title: str = ""
    description: str = ""
    tags: list[str] | None = None


class VideoProjectUpdateRequest(FlexibleModel):
    title: str | None = None
    topic: str | None = None
    aspect_ratio: str | None = None
    target_platform: str | None = None
    voice_id: str | None = None
    subtitle_style: str | None = None
    bgm_style: str | None = None
    ken_burns: bool | None = None
    show_chapters: bool | None = None
    scenes: list[dict[str, Any]] | None = None
    chapters: list[dict[str, Any]] | None = None
    short_title: str | None = None
    description: str | None = None
    tags: list[str] | None = None


# ---------------- Publisher ----------------
class CookieJsonRequest(FlexibleModel):
    storage_state_json: Any


class PublishActionRequest(FlexibleModel):
    article_id: int | None = None
    video_id: int | None = None
    platforms: list[str] | None = None
    payloads: dict[str, dict[str, Any]] | None = None
    auto_fix: bool = True
    live_mode: bool = False


# ---------------- Normalizers / Hydrators ----------------
def parse_json_safe(val: Any, fallback: Any) -> Any:
    if isinstance(val, (list, dict)):
        return val
    if isinstance(val, str) and val.strip():
        try:
            return json.loads(val)
        except json.JSONDecodeError:
            return fallback
    return fallback


def hydrate_asset(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    fp = str(out.get("file_path") or "")
    cp = str(out.get("cover_path") or "")
    m_url = out.get("media_url") or (media_url_for(fp) if fp else "")
    c_url = out.get("cover_url") or (media_url_for(cp) if cp else "")
    out["media_url"] = m_url
    out["video_url"] = m_url
    out["cover_url"] = c_url
    out["dewatermarked"] = bool(out.get("watermark_removed"))
    out["cc_subtitles"] = parse_json_safe(out.get("cc_subtitles") or out.get("cc_subtitles_json"), [])
    out["top_comments"] = parse_json_safe(out.get("top_comments") or out.get("top_comments_json"), [])
    out["metadata"] = parse_json_safe(out.get("metadata") or out.get("metadata_json"), {})
    return out


def hydrate_disassembly(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    target_type = str(out.get("target_type") or out.get("kind") or "video")
    out["kind"] = target_type
    out["source_kind"] = target_type
    shots = parse_json_safe(out.get("shots") or out.get("shots_json"), [])
    norm_shots: list[dict[str, Any]] = []
    for s in shots if isinstance(shots, list) else []:
        if not isinstance(s, dict):
            continue
        sc = dict(s)
        kf = str(sc.get("keyframe_path") or "")
        if not sc.get("keyframe_url") and kf:
            sc["keyframe_url"] = media_url_for(kf)
        norm_shots.append(sc)
    out["shots"] = norm_shots
    out["transcript"] = parse_json_safe(out.get("transcript") or out.get("transcript_json"), [])
    pacing = parse_json_safe(out.get("pacing_dna") or out.get("pacing_dna_json"), {})
    if isinstance(pacing, dict) and "total_duration" not in pacing:
        pacing["total_duration"] = out.get("total_duration_sec", 0)
    out["pacing_dna"] = pacing
    out["duration_sec"] = out.get("total_duration_sec", 0)
    out["skeleton"] = parse_json_safe(out.get("skeleton") or out.get("skeleton_json"), {})
    return out


def _normalize_card_list(raw: Any) -> list[dict[str, Any]]:
    items = parse_json_safe(raw, [])
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(items if isinstance(items, list) else [], start=1):
        if isinstance(item, str):
            url = media_url_for(item) if not item.startswith(("/media/", "http")) else item
            out.append({"index": idx, "path": item, "url": url, "image_url": url, "media_url": url})
        elif isinstance(item, dict):
            d = dict(item)
            path = str(d.get("path") or d.get("file_path") or "")
            url = str(d.get("url") or d.get("image_url") or d.get("media_url") or (media_url_for(path) if path else ""))
            d.setdefault("index", idx)
            d["url"] = url
            d["image_url"] = url
            d["media_url"] = url
            out.append(d)
    return out


def hydrate_article(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    cp = str(out.get("cover_path") or "")
    c_url = out.get("cover_url") or (media_url_for(cp) if cp else "")
    out["cover_url"] = c_url
    out["cover_2p35_url"] = c_url
    cards = _normalize_card_list(out.get("cards") if out.get("cards") is not None else out.get("cards_json"))
    out["cards"] = cards
    out["social_cards"] = cards
    hkr = parse_json_safe(out.get("hkr_score") if out.get("hkr_score") is not None else out.get("hkr_score_json"), {})
    out["hkr_score"] = hkr
    out["hkr"] = hkr
    out["originality"] = parse_json_safe(out.get("originality") if out.get("originality") is not None else out.get("originality_json"), {})
    out["agent_cast_log"] = parse_json_safe(out.get("agent_cast_log") if out.get("agent_cast_log") is not None else out.get("agent_cast_log_json"), [])
    out["rewrites"] = parse_json_safe(out.get("rewrites") if out.get("rewrites") is not None else out.get("rewrites_json"), {})
    out["link_footnotes_enabled"] = bool(out.get("link_footnotes_enabled", 1))
    return out


def hydrate_video_project(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    vp = str(out.get("output_video_path") or "")
    ap = str(out.get("voiceover_path") or "")
    sp = str(out.get("srt_path") or "")
    vtp = str(out.get("vtt_path") or "")
    cp = str(out.get("cover_path") or "")
    v_url = out.get("video_url") or out.get("output_video_url") or (media_url_for(vp) if vp else "")
    a_url = out.get("voiceover_url") or out.get("audio_url") or (media_url_for(ap) if ap else "")
    s_url = out.get("srt_url") or out.get("subtitle_srt_url") or (media_url_for(sp) if sp else "")
    vt_url = out.get("vtt_url") or out.get("subtitle_vtt_url") or (media_url_for(vtp) if vtp else "")
    c_url = out.get("cover_url") or (media_url_for(cp) if cp else "")
    out["output_video_url"] = v_url
    out["video_url"] = v_url
    out["voiceover_url"] = a_url
    out["audio_url"] = a_url
    out["subtitle_srt_url"] = s_url
    out["srt_url"] = s_url
    out["subtitle_vtt_url"] = vt_url
    out["vtt_url"] = vt_url
    out["cover_url"] = c_url
    out["ken_burns"] = bool(out.get("ken_burns", 1))
    out["show_chapters"] = bool(out.get("show_chapters", 0))
    out["scenes"] = parse_json_safe(out.get("scenes") if out.get("scenes") is not None else out.get("scenes_json"), [])
    out["chapters"] = parse_json_safe(out.get("chapters") if out.get("chapters") is not None else out.get("chapters_json"), [])
    out["tags"] = parse_json_safe(out.get("tags") if out.get("tags") is not None else out.get("tags_json"), [])
    out["originality"] = parse_json_safe(out.get("originality") if out.get("originality") is not None else out.get("originality_json"), {})
    return out


def hydrate_source(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    cfg = parse_json_safe(out.get("config") if out.get("config") is not None else out.get("config_json"), {})
    out["config"] = cfg if isinstance(cfg, dict) else {}
    url = str(
        out["config"].get("feedUrl")
        or out["config"].get("apiUrl")
        or out["config"].get("url")
        or out["config"].get("listUrl")
        or out["config"].get("accountUrl")
        or out["config"].get("rssUrl")
        or ""
    )
    out["url"] = url
    out["enabled"] = bool(out.get("enabled", 1))
    out["first_party"] = bool(out.get("first_party", 0))
    out["tags"] = parse_json_safe(out.get("tags") if out.get("tags") is not None else out.get("tags_json"), [])
    return out


def hydrate_ai_item(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    out["selected"] = bool(out.get("selected"))
    out["tags"] = parse_json_safe(out.get("tags") if out.get("tags") is not None else out.get("tags_json"), [])
    out["entities"] = parse_json_safe(out.get("entities") if out.get("entities") is not None else out.get("entities_json"), [])
    out["facts"] = parse_json_safe(out.get("facts") if out.get("facts") is not None else out.get("facts_json"), {})
    dims = parse_json_safe(out.get("dim_scores") if out.get("dim_scores") is not None else out.get("dim_scores_json"), {})
    if isinstance(dims, dict) and isinstance(dims.get("avg"), dict):
        merged_dims = dict(dims)
        for k, v in dims["avg"].items():
            merged_dims.setdefault(k, v)
        out["dim_scores"] = merged_dims
    else:
        out["dim_scores"] = dims if isinstance(dims, dict) else {}
    return out


def hydrate_cluster(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    out["manual_locked"] = bool(out.get("manual_locked"))
    out["is_rising"] = bool(out.get("is_rising"))
    out["is_new"] = bool(out.get("is_new"))
    out["item_ids"] = parse_json_safe(out.get("item_ids") if out.get("item_ids") is not None else out.get("item_ids_json"), [])
    out["source_names"] = parse_json_safe(out.get("source_names") if out.get("source_names") is not None else out.get("source_names_json"), [])
    out["entities"] = parse_json_safe(out.get("entities") if out.get("entities") is not None else out.get("entities_json"), [])
    out["unique_sources"] = int(out.get("unique_source_count") or len(out["source_names"]) or 1)
    out["source_count"] = out["unique_sources"]
    out["canonical_title"] = out.get("title", "")
    return out


def hydrate_account(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    cpath = str(out.get("cookie_path") or "")
    exists = bool(cpath and Path(cpath).is_file() and Path(cpath).stat().st_size > 2)
    valid = bool(out.get("cookie_valid"))
    out["has_cookie"] = exists or valid
    out["cookie_status"] = "valid" if valid else ("uploaded" if exists else "unconfigured")
    out["config"] = parse_json_safe(out.get("config") if out.get("config") is not None else out.get("config_json"), {})
    return out


def resolve_storage_path(url_or_path: str) -> str:
    raw = str(url_or_path or "").strip()
    if raw.startswith("/media/"):
        return str((STORAGE_DIR / raw[len("/media/"):]).resolve())
    if raw.startswith("/storage/"):
        return str((STORAGE_DIR / raw[len("/storage/"):]).resolve())
    if raw.startswith("storage/"):
        return str((STORAGE_DIR / raw[len("storage/"):]).resolve())
    return raw


# ---------------- v3 Video PiP & Title A/B Scorer ----------------
class VideoPipRequest(FlexibleModel):
    preset: str = "analyst_aze"
    position: str = "bottom_right"
    scale: float = 0.24
    provider: str = "auto"


class AbTitleGenerateRequest(FlexibleModel):
    topic: str = ""
    article_id: int | None = None
    video_id: int | None = None
    platform: str = "wechat_mp"
    key_points: str | list[str] = ""
    persona: str = ""


class AbTitleScoreRequest(FlexibleModel):
    titles: list[str] = Field(default_factory=list)
    platform: str = "wechat_mp"
    topic: str = ""
