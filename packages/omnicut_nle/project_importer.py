"""1-Click Import into 5-Track OmniCut NLE Timeline from Flagship Trinity, Video Studio, JianYing .zip/JSON, or Media Assets."""

from __future__ import annotations

import hashlib
import json
import re
import threading
import zipfile
from pathlib import Path
from typing import Any

from packages.core.config import CHARTS_DIR, COVERS_DIR
from packages.jianying_exporter.packager import parse_srt_file
from packages.jianying_exporter.schema_builder import DRAFT_PATH_PLACEHOLDER, us_to_sec
from packages.video_engine.audio_mixer import generate_bgm_wav, generate_whoosh_sfx
from packages.video_engine.providers.tts_providers import synthesize_text_to_audio
from packages.video_engine.providers.visual_providers import generate_scene_card
from packages.video_engine.subtitle_splitter import build_subtitle_cues

from .presets_and_luts import build_preset_keyframes
from .schema import (
    build_canvas_spec,
    extract_waveform_peaks,
    new_clip_id,
    normalize_timeline,
    resolve_local_media_path,
)
from .storage import (
    OMNICUT_STORAGE_DIR,
    count_omnicut_projects,
    db_cursor,
    ensure_omnicut_tables,
    insert_omnicut_project,
)

_SEED_LOCK = threading.RLock()
_HIGHLIGHT_RE = re.compile(r"([+\-]?\d+(?:\.\d+)?%|\d+[步天秒倍万亿wWkK]+|SOP|AI|ROI|真账单|差异化|反共识)")


def _extract_keywords(text: str) -> list[str]:
    found: list[str] = []
    for m in _HIGHLIGHT_RE.findall(text or ""):
        if m and m not in found:
            found.append(m)
    return found[:3]


def _pick_existing_chart_paths(wechat_data: dict[str, Any] | None = None) -> list[str]:
    """Return available chart PNG paths from campaign wechat payload or `storage/charts/`."""
    paths: list[str] = []
    if isinstance(wechat_data, dict):
        for ch in wechat_data.get("charts") or []:
            if isinstance(ch, dict):
                p = resolve_local_media_path(ch.get("path") or ch.get("url") or ch.get("media_url"))
                if p and Path(p).is_file() and p not in paths:
                    paths.append(p)
    if len(paths) < 2 and CHARTS_DIR.is_dir():
        for png in sorted(CHARTS_DIR.glob("*.png"), key=lambda x: x.stat().st_mtime, reverse=True):
            p_str = str(png.resolve())
            if p_str not in paths:
                paths.append(p_str)
            if len(paths) >= 3:
                break
    return paths


def _ensure_shared_bgm_and_sfx(style: str = "tech_pulse", duration_sec: float = 60.0) -> tuple[str, str]:
    """Ensure reusable procedural BGM WAV and transition whoosh WAV exist under `storage/omnicut/audio/`."""
    aud_dir = OMNICUT_STORAGE_DIR / "audio"
    aud_dir.mkdir(parents=True, exist_ok=True)
    bucket_dur = max(20, min(240, int(((duration_sec + 14.0) // 15) * 15)))
    bgm_path = aud_dir / f"bgm_{style}_{bucket_dur}s.wav"
    if not bgm_path.is_file() or bgm_path.stat().st_size < 1024:
        generate_bgm_wav(bgm_path, duration_sec=float(bucket_dur), style=style)
    sfx_path = aud_dir / "sfx_transition_whoosh.wav"
    if not sfx_path.is_file() or sfx_path.stat().st_size < 512:
        generate_whoosh_sfx(sfx_path, duration_sec=0.35)
    return (str(bgm_path.resolve()), str(sfx_path.resolve()))


def _load_video_project_row(vp_id: int) -> dict[str, Any] | None:
    if int(vp_id or 0) <= 0:
        return None
    with db_cursor() as cur:
        row = cur.execute("SELECT * FROM video_projects WHERE id = ?", (int(vp_id),)).fetchone()
        return dict(row) if row is not None else None


def import_from_trinity_campaign(
    campaign_id: int = 1,
    target: str = "douyin",
    *,
    title: str = "",
) -> dict[str, Any]:
    """Convert a Flagship Trinity Douyin `9:16` or Bilibili `16:9` campaign into a rich 5-track `OmniCutProject`."""
    ensure_omnicut_tables()
    tgt = "bilibili" if "bili" in str(target or "").lower() else "douyin"
    aspect_ratio = "16:9" if tgt == "bilibili" else "9:16"

    from packages.flagship_trinity.storage import get_trinity_campaign, list_trinity_campaigns

    camp = get_trinity_campaign(int(campaign_id)) if int(campaign_id or 0) > 0 else None
    if camp is None:
        all_camps = list_trinity_campaigns(limit=5)
        camp = all_camps[0] if all_camps else None

    if camp is None:
        return create_blank_or_template_nle_project(
            title=title or (f"B站16:9深度长视频精剪工程" if tgt == "bilibili" else "抖音9:16黄金钩子精剪工程"),
            aspect_ratio=aspect_ratio,
        )

    cid = int(camp.get("id") or campaign_id or 1)
    camp_title = str(camp.get("title") or "AI时代一人自媒体差异化破局").strip()
    stage_data = (camp.get("bilibili") if tgt == "bilibili" else camp.get("douyin")) or {}
    wechat_data = camp.get("wechat") or {}

    vp_id = int(stage_data.get("video_project_id") or 0)
    vp_row = _load_video_project_row(vp_id)
    vp_scenes: list[dict[str, Any]] = []
    if vp_row and vp_row.get("scenes_json"):
        try:
            loaded_sc = json.loads(str(vp_row["scenes_json"]))
            if isinstance(loaded_sc, list):
                vp_scenes = [s for s in loaded_sc if isinstance(s, dict)]
        except json.JSONDecodeError:
            vp_scenes = []

    raw_shots = vp_scenes or list(stage_data.get("shots") or stage_data.get("segments") or [])
    if not raw_shots and vp_row:
        return import_from_video_project(vp_id)

    v1_clips: list[dict[str, Any]] = []
    v2_clips: list[dict[str, Any]] = []
    fx_clips: list[dict[str, Any]] = []
    t1_clips: list[dict[str, Any]] = []
    a1_clips: list[dict[str, Any]] = []
    a2_clips: list[dict[str, Any]] = []

    transitions_cycle = (
        ["none", "slideup", "fade", "wipeleft", "dissolve", "circleopen"]
        if tgt == "douyin"
        else ["none", "dissolve", "fade", "wipeleft", "dissolve"]
    )

    cursor = 0.0
    for idx, sh in enumerate(raw_shots):
        dur = round(max(1.2, float(sh.get("duration_sec") or 4.0)), 3)
        st = round(float(sh.get("start_sec")) if sh.get("start_sec") is not None else cursor, 3)
        media_p = resolve_local_media_path(
            sh.get("clip_path") or sh.get("card_path") or stage_data.get("video_path") or ""
        )
        card_p = resolve_local_media_path(sh.get("card_path") or stage_data.get("cover_path") or "")
        sh_title = str(
            sh.get("title") or sh.get("chapter_title") or sh.get("headline") or f"分镜 {idx + 1:02d}"
        ).strip()
        narration = str(sh.get("narration") or sh_title).strip()

        preset_name = "dramatic_zoom_punch" if (idx == 0 and tgt == "douyin") else "ken_burns_push"
        kfs = build_preset_keyframes(preset_name, dur)
        # Alternate push-in / pull-out on consecutive shots for dynamic visual breathing
        if idx % 2 == 1 and preset_name == "ken_burns_push":
            for kf in kfs:
                if kf["property"] == "scale":
                    kf["value"] = 1.11 if kf["t"] == 0.0 else 1.0

        trans = "none" if idx == 0 else transitions_cycle[idx % len(transitions_cycle)]
        v1_clips.append(
            {
                "id": f"v1_shot_{idx:02d}",
                "track_id": "V1",
                "clip_type": "image" if media_p.lower().endswith((".png", ".jpg")) else "video",
                "title": sh_title[:32],
                "narration": narration,
                "badge": str(sh.get("badge") or sh.get("layout_type") or f"SHOT {idx + 1:02d}"),
                "start_sec": st,
                "duration_sec": dur,
                "in_sec": 0.0,
                "out_sec": dur,
                "speed": 1.0,
                "media_path": media_p,
                "thumbnail_path": card_p,
                "transition_in": trans,
                "transition_sec": 0.0 if trans == "none" else 0.40,
                "transform": {"x": 0.0, "y": 0.0, "scale": 1.0, "rotation": 0.0, "opacity": 1.0},
                "keyframes": kfs,
            }
        )

        # Per-shot voiceover clip on A1
        aud_p = resolve_local_media_path(sh.get("audio_path") or "")
        if aud_p and Path(aud_p).is_file():
            a1_clips.append(
                {
                    "id": f"a1_vo_{idx:02d}",
                    "track_id": "A1",
                    "clip_type": "voiceover",
                    "title": f"配音 {idx + 1:02d} · {narration[:14]}",
                    "speaker": str(sh.get("speaker") or "主讲人"),
                    "start_sec": st,
                    "duration_sec": dur,
                    "in_sec": 0.0,
                    "out_sec": dur,
                    "gain": 1.0,
                    "media_path": aud_p,
                    "waveform_peaks": extract_waveform_peaks(aud_p, num_bars=48, is_voice=True),
                }
            )
        cursor = max(cursor, round(st + dur, 3))

    total_dur = round(max(cursor, float(stage_data.get("duration_sec") or 0.0), 6.0), 3)

    # Fallback full voiceover track if per-shot audio wasn't stored individually
    if not a1_clips and vp_row and vp_row.get("voiceover_path"):
        vo_full = resolve_local_media_path(vp_row.get("voiceover_path"))
        if vo_full and Path(vo_full).is_file():
            a1_clips.append(
                {
                    "id": "a1_vo_master",
                    "track_id": "A1",
                    "clip_type": "voiceover",
                    "title": f"全片旁白配音 · {camp_title[:16]}",
                    "start_sec": 0.0,
                    "duration_sec": total_dur,
                    "in_sec": 0.0,
                    "out_sec": total_dur,
                    "gain": 1.0,
                    "media_path": vo_full,
                    "waveform_peaks": extract_waveform_peaks(vo_full, num_bars=96, is_voice=True),
                }
            )

    # V2 Picture-in-Picture data chart overlays with AE spring/floating keyframes
    chart_paths = _pick_existing_chart_paths(wechat_data)
    if chart_paths:
        pip1_start = round(min(max(2.2, total_dur * 0.16), max(1.0, total_dur - 4.0)), 3)
        pip1_dur = round(min(6.2, max(2.8, total_dur * 0.22)), 3)
        v2_clips.append(
            {
                "id": "v2_pip_chart_01",
                "track_id": "V2",
                "clip_type": "chart",
                "title": "实测五维对比数据图 (PiP)",
                "start_sec": pip1_start,
                "duration_sec": pip1_dur,
                "media_path": chart_paths[0],
                "thumbnail_path": chart_paths[0],
                "transform": {
                    "x": 0.0 if tgt == "douyin" else 0.26,
                    "y": -0.24 if tgt == "douyin" else -0.18,
                    "scale": 0.82 if tgt == "douyin" else 0.42,
                    "rotation": 0.0,
                    "opacity": 0.96,
                    "border_radius": 16,
                },
                "keyframes": build_preset_keyframes("spring_pop_in" if tgt == "douyin" else "floating_pip", pip1_dur),
            }
        )
        if len(chart_paths) >= 2 and total_dur >= 18.0:
            pip2_start = round(total_dur * 0.54, 3)
            pip2_dur = round(min(6.5, max(3.0, total_dur * 0.20)), 3)
            v2_clips.append(
                {
                    "id": "v2_pip_chart_02",
                    "track_id": "V2",
                    "clip_type": "chart",
                    "title": "四步可复制落地 SOP 图 (PiP)",
                    "start_sec": pip2_start,
                    "duration_sec": pip2_dur,
                    "media_path": chart_paths[1],
                    "thumbnail_path": chart_paths[1],
                    "transform": {
                        "x": 0.0 if tgt == "douyin" else 0.25,
                        "y": -0.22 if tgt == "douyin" else -0.16,
                        "scale": 0.80 if tgt == "douyin" else 0.42,
                        "rotation": 0.0,
                        "opacity": 0.96,
                        "border_radius": 16,
                    },
                    "keyframes": build_preset_keyframes("spring_pop_in", pip2_dur),
                }
            )

    # FX Track: AE Animated Lower-Thirds, Bilibili Chapter Progress Bars, and Callout Badges
    if tgt == "bilibili" and isinstance(stage_data.get("chapters"), list) and stage_data["chapters"]:
        for c_idx, ch in enumerate(stage_data["chapters"][:6]):
            ch_st = round(float(ch.get("start_sec") or 0.0), 3)
            ch_dur = round(min(6.5, max(2.5, float(ch.get("duration_sec") or 6.0) * 0.45)), 3)
            fx_clips.append(
                {
                    "id": f"fx_chapter_{c_idx:02d}",
                    "track_id": "FX",
                    "clip_type": "chapter_bar",
                    "fx_type": "chapter_bar",
                    "title": f"章节条 · {ch.get('title', '')[:18]}",
                    "headline": f"{ch.get('chapter_no') or f'CH0{c_idx + 1}'} · {ch.get('title', '核心拆解')}",
                    "sub_text": str(ch.get("question") or camp_title[:26]),
                    "accent_color": "#D9822B",
                    "bg_color": "#15181E",
                    "y_pct": 0.05,
                    "start_sec": ch_st,
                    "duration_sec": ch_dur,
                    "entrance_anim": "slide_left",
                    "keyframes": build_preset_keyframes("slide_lower_third", ch_dur),
                }
            )
        fx_clips.append(
            {
                "id": "fx_speaker_lt_01",
                "track_id": "FX",
                "clip_type": "lower_third",
                "fx_type": "lower_third",
                "title": "主讲人铭牌 · 阿泽 × 知夏",
                "headline": "阿泽 × 知夏 · 深度实测拆解",
                "sub_text": f"专题：{camp_title[:24]}",
                "accent_color": "#E34D1C",
                "bg_color": "#15181E",
                "y_pct": 0.72,
                "start_sec": 0.6,
                "duration_sec": min(5.2, total_dur * 0.3),
                "entrance_anim": "slide_left",
                "keyframes": build_preset_keyframes("slide_lower_third", 5.0),
            }
        )
    else:
        fx_clips.extend(
            [
                {
                    "id": "fx_lt_open",
                    "track_id": "FX",
                    "clip_type": "lower_third",
                    "fx_type": "lower_third",
                    "title": "开场新闻铭牌 · 实测真账单",
                    "headline": f"{camp_title[:16]}",
                    "sub_text": "声浪观察员 · 四周实测一手数据",
                    "accent_color": "#E34D1C",
                    "bg_color": "#15181E",
                    "y_pct": 0.12,
                    "start_sec": 0.2,
                    "duration_sec": round(min(4.2, total_dur * 0.32), 3),
                    "entrance_anim": "slide_left",
                    "keyframes": build_preset_keyframes("slide_lower_third", 4.0),
                },
                {
                    "id": "fx_badge_mid",
                    "track_id": "FX",
                    "clip_type": "callout_badge",
                    "fx_type": "callout_badge",
                    "title": "数据高亮角标 · 耗时 -78.7%",
                    "headline": "实测制作耗时 -78.7%",
                    "sub_text": "五维对照 · 完读率显著跃升",
                    "accent_color": "#1D8559",
                    "bg_color": "#15181E",
                    "y_pct": 0.15,
                    "start_sec": round(total_dur * 0.42, 3),
                    "duration_sec": round(min(4.5, max(2.2, total_dur * 0.20)), 3),
                    "entrance_anim": "spring_pop",
                    "keyframes": build_preset_keyframes("spring_pop_in", 3.8),
                },
            ]
        )

    if total_dur >= 10.0:
        outro_dur = round(min(3.8, total_dur * 0.2), 3)
        fx_clips.append(
            {
                "id": "fx_cta_outro",
                "track_id": "FX",
                "clip_type": "sticker",
                "fx_type": "sticker",
                "title": "尾卡互动贴纸 · 领取SOP",
                "headline": "点赞 · 投币 · 收藏" if tgt == "bilibili" else "评论区扣【SOP】领清单",
                "sub_text": "关注获取下期一源三端实测拆解",
                "accent_color": "#E34D1C",
                "bg_color": "#1F242D",
                "y_pct": 0.20,
                "start_sec": round(max(0.5, total_dur - outro_dur - 0.2), 3),
                "duration_sec": outro_dur,
                "entrance_anim": "spring_pop",
                "keyframes": build_preset_keyframes("spring_pop_in", outro_dur),
            }
        )

    # T1 Track: Timed CJK Subtitles with Keyword Highlighting
    raw_cues: list[dict[str, Any]] = []
    if isinstance(stage_data.get("subtitle_cues"), list) and stage_data["subtitle_cues"]:
        raw_cues = list(stage_data["subtitle_cues"])
    else:
        srt_p = resolve_local_media_path(
            stage_data.get("srt_path") or (vp_row or {}).get("srt_path") or ""
        )
        if srt_p and Path(srt_p).is_file():
            raw_cues = parse_srt_file(srt_p)

    if not raw_cues and v1_clips:
        raw_cues = build_subtitle_cues(
            [
                {
                    "scene_index": i + 1,
                    "narration": c.get("narration") or c["title"],
                    "start_sec": c["start_sec"],
                    "duration_sec": c["duration_sec"],
                }
                for i, c in enumerate(v1_clips)
            ],
            max_chars=12 if tgt == "douyin" else 18,
        )

    sub_y_pct = 0.76 if tgt == "douyin" else 0.86
    sub_font_sz = 46 if tgt == "douyin" else 36
    for idx, cue in enumerate(raw_cues):
        c_st = round(max(0.0, float(cue.get("start_sec") or 0.0)), 3)
        c_et = round(max(c_st + 0.3, float(cue.get("end_sec") or (c_st + 2.0))), 3)
        txt = str(cue.get("text") or "").strip()
        if not txt:
            continue
        kws = list(cue.get("highlighted_keywords") or _extract_keywords(txt))
        t1_clips.append(
            {
                "id": f"t1_sub_{idx:03d}",
                "track_id": "T1",
                "clip_type": "subtitle",
                "title": txt[:24],
                "text": txt,
                "start_sec": c_st,
                "duration_sec": round(c_et - c_st, 3),
                "font_size": sub_font_sz,
                "text_color": "#FFFFFF",
                "highlight_color": "#E34D1C" if tgt == "douyin" else "#F59E0B",
                "highlighted_keywords": kws,
                "stroke_color": "#15181E",
                "stroke_width": 4,
                "bg_pill": True,
                "y_pct": sub_y_pct,
                "entrance_anim": "pop_bounce" if tgt == "douyin" else "fade_up",
            }
        )

    # A2 Track: Ducked BGM + Transition Whoosh SFX with Real PCM Waveforms
    bgm_style = "deep_narrative" if tgt == "bilibili" else str(stage_data.get("bgm_style") or "tech_pulse")
    bgm_path, sfx_path = _ensure_shared_bgm_and_sfx(style=bgm_style, duration_sec=total_dur)
    a2_clips.append(
        {
            "id": "a2_bgm_main",
            "track_id": "A2",
            "clip_type": "bgm",
            "title": f"背景配乐 ({bgm_style}) · 自动人声闪避",
            "bgm_style": bgm_style,
            "start_sec": 0.0,
            "duration_sec": total_dur,
            "in_sec": 0.0,
            "out_sec": total_dur,
            "gain": float(stage_data.get("bgm_gain") or (0.16 if tgt == "bilibili" else 0.18)),
            "auto_duck": True,
            "fade_in_sec": 0.6,
            "fade_out_sec": 1.2,
            "media_path": bgm_path,
            "waveform_peaks": extract_waveform_peaks(bgm_path, num_bars=96, is_voice=False),
        }
    )

    sfx_peaks = extract_waveform_peaks(sfx_path, num_bars=18, is_voice=False)
    for s_idx, v_clip in enumerate(v1_clips[1:4], start=1):
        sfx_st = round(max(0.1, float(v_clip["start_sec"]) - 0.12), 3)
        a2_clips.append(
            {
                "id": f"a2_sfx_{s_idx:02d}",
                "track_id": "A2",
                "clip_type": "sfx",
                "title": f"转场呼啸音效 #{s_idx}",
                "start_sec": sfx_st,
                "duration_sec": 0.36,
                "in_sec": 0.0,
                "out_sec": 0.36,
                "gain": 0.38,
                "auto_duck": False,
                "fade_in_sec": 0.02,
                "fade_out_sec": 0.08,
                "media_path": sfx_path,
                "waveform_peaks": sfx_peaks,
            }
        )

    eff_title = (
        title
        or str(stage_data.get("title") or "").strip()
        or (f"【B站16:9多轨精剪】{camp_title}" if tgt == "bilibili" else f"【抖音9:16多轨精剪】{camp_title}")
    )

    timeline = normalize_timeline(
        {
            "title": eff_title,
            "aspect_ratio": aspect_ratio,
            "canvas": build_canvas_spec(aspect_ratio=aspect_ratio, fps=30.0),
            "duration_sec": total_dur,
            "color_grade_preset": "cinema_teal_orange" if tgt == "bilibili" else "clean_broadcast",
            "tracks": {
                "V1": v1_clips,
                "V2": v2_clips,
                "FX": fx_clips,
                "T1": t1_clips,
                "A1": a1_clips,
                "A2": a2_clips,
            },
        },
        title=eff_title,
        aspect_ratio=aspect_ratio,
    )

    cover_p = resolve_local_media_path(stage_data.get("cover_path") or (vp_row or {}).get("cover_path") or "")
    jy_p = resolve_local_media_path(stage_data.get("jianying_zip_path") or "")

    return insert_omnicut_project(
        title=eff_title,
        timeline=timeline,
        source_type=f"trinity_{tgt}",
        source_ref_id=str(cid),
        aspect_ratio=aspect_ratio,
        thumbnail_path=cover_p,
        jianying_zip_path=jy_p,
        status="ready",
        change_note=f"Imported from Trinity campaign #{cid} ({tgt} {aspect_ratio})",
    )


def import_from_video_project(
    video_project_id: int,
    *,
    title: str = "",
) -> dict[str, Any]:
    """Convert any `video_projects` row into an editable 5-track `OmniCutProject`."""
    ensure_omnicut_tables()
    vp = _load_video_project_row(int(video_project_id or 0))
    if vp is None:
        with db_cursor() as cur:
            row = cur.execute("SELECT * FROM video_projects ORDER BY id DESC LIMIT 1").fetchone()
            vp = dict(row) if row is not None else None
    if vp is None:
        return create_blank_or_template_nle_project(title=title or "视频工作台精剪工程", aspect_ratio="9:16")

    vid = int(vp["id"])
    aspect_ratio = str(vp.get("aspect_ratio") or "9:16").strip()
    eff_title = str(title or f"【多轨精剪】{vp.get('title') or f'视频工程 #{vid}'}").strip()

    raw_scenes: list[dict[str, Any]] = []
    if vp.get("scenes_json"):
        try:
            parsed = json.loads(str(vp["scenes_json"]))
            if isinstance(parsed, list):
                raw_scenes = [s for s in parsed if isinstance(s, dict)]
        except json.JSONDecodeError:
            raw_scenes = []

    v1_clips: list[dict[str, Any]] = []
    a1_clips: list[dict[str, Any]] = []
    cursor = 0.0

    for idx, sc in enumerate(raw_scenes):
        dur = round(max(1.5, float(sc.get("duration_sec") or 4.0)), 3)
        st = round(float(sc.get("start_sec")) if sc.get("start_sec") is not None else cursor, 3)
        media_p = resolve_local_media_path(
            sc.get("clip_path") or sc.get("card_path") or sc.get("broll_path") or vp.get("output_video_path") or ""
        )
        if not media_p or not Path(media_p).is_file():
            card_dir = OMNICUT_STORAGE_DIR / "cards"
            card_dir.mkdir(parents=True, exist_ok=True)
            card_file = card_dir / f"vp_{vid}_sc_{idx:02d}.png"
            w, h = (1280, 720) if aspect_ratio == "16:9" else (720, 1280)
            media_p = generate_scene_card(
                title=str(sc.get("title") or f"镜头 {idx + 1:02d}"),
                body=str(sc.get("narration") or sc.get("text") or eff_title),
                out_path=card_file,
                width=w,
                height=h,
                scene_index=idx + 1,
                total_scenes=max(1, len(raw_scenes)),
                badge=str(sc.get("badge") or f"SCENE {idx + 1:02d}"),
                bullets=sc.get("bullets") if isinstance(sc.get("bullets"), list) else None,
            )

        v1_clips.append(
            {
                "id": f"v1_vp_{idx:02d}",
                "track_id": "V1",
                "clip_type": "image" if media_p.lower().endswith((".png", ".jpg")) else "video",
                "title": str(sc.get("title") or f"镜头 {idx + 1:02d}")[:30],
                "narration": str(sc.get("narration") or sc.get("text") or ""),
                "start_sec": st,
                "duration_sec": dur,
                "in_sec": 0.0,
                "out_sec": dur,
                "media_path": media_p,
                "transition_in": "none" if idx == 0 else ("fade" if idx % 2 == 1 else "dissolve"),
                "transition_sec": 0.0 if idx == 0 else 0.38,
                "keyframes": build_preset_keyframes("ken_burns_push", dur),
            }
        )

        aud_p = resolve_local_media_path(sc.get("audio_path") or "")
        if aud_p and Path(aud_p).is_file():
            a1_clips.append(
                {
                    "id": f"a1_vp_{idx:02d}",
                    "track_id": "A1",
                    "clip_type": "voiceover",
                    "title": f"配音 {idx + 1:02d}",
                    "start_sec": st,
                    "duration_sec": dur,
                    "gain": 1.0,
                    "media_path": aud_p,
                    "waveform_peaks": extract_waveform_peaks(aud_p, num_bars=44, is_voice=True),
                }
            )
        cursor = max(cursor, round(st + dur, 3))

    # Single-clip fallback if `scenes_json` was empty
    if not v1_clips:
        out_mp4 = resolve_local_media_path(vp.get("output_video_path") or "")
        dur = round(max(3.0, float(vp.get("duration_sec") or 8.0)), 3)
        v1_clips.append(
            {
                "id": "v1_vp_master",
                "track_id": "V1",
                "clip_type": "video",
                "title": eff_title[:28],
                "start_sec": 0.0,
                "duration_sec": dur,
                "in_sec": 0.0,
                "out_sec": dur,
                "media_path": out_mp4,
                "keyframes": build_preset_keyframes("ken_burns_push", dur),
            }
        )
        cursor = dur

    total_dur = round(max(cursor, float(vp.get("duration_sec") or 0.0), 4.0), 3)
    if not a1_clips and vp.get("voiceover_path"):
        vo_p = resolve_local_media_path(vp.get("voiceover_path"))
        if vo_p and Path(vo_p).is_file():
            a1_clips.append(
                {
                    "id": "a1_vp_full",
                    "track_id": "A1",
                    "clip_type": "voiceover",
                    "title": "主配音轨",
                    "start_sec": 0.0,
                    "duration_sec": total_dur,
                    "gain": 1.0,
                    "media_path": vo_p,
                    "waveform_peaks": extract_waveform_peaks(vo_p, num_bars=80, is_voice=True),
                }
            )

    # Subtitles from SRT or scene cues
    srt_p = resolve_local_media_path(vp.get("srt_path") or "")
    cues = parse_srt_file(srt_p) if (srt_p and Path(srt_p).is_file()) else []
    if not cues and v1_clips:
        cues = build_subtitle_cues(
            [
                {
                    "scene_index": i + 1,
                    "narration": c.get("narration") or c["title"],
                    "start_sec": c["start_sec"],
                    "duration_sec": c["duration_sec"],
                }
                for i, c in enumerate(v1_clips)
            ],
            max_chars=14,
        )

    t1_clips = [
        {
            "id": f"t1_vp_{i:03d}",
            "track_id": "T1",
            "clip_type": "subtitle",
            "text": str(c.get("text") or ""),
            "start_sec": round(float(c.get("start_sec") or 0.0), 3),
            "duration_sec": round(max(0.3, float(c.get("end_sec", 2.0)) - float(c.get("start_sec", 0.0))), 3),
            "highlighted_keywords": _extract_keywords(str(c.get("text") or "")),
            "y_pct": 0.78 if aspect_ratio == "9:16" else 0.86,
            "entrance_anim": "pop_bounce",
        }
        for i, c in enumerate(cues)
        if str(c.get("text") or "").strip()
    ]

    chart_paths = _pick_existing_chart_paths()
    v2_clips: list[dict[str, Any]] = []
    if chart_paths:
        pip_dur = round(min(4.8, max(2.2, total_dur * 0.35)), 3)
        v2_clips.append(
            {
                "id": "v2_vp_chart",
                "track_id": "V2",
                "clip_type": "chart",
                "title": "实测对比数据卡 (PiP)",
                "start_sec": round(min(1.5, total_dur * 0.2), 3),
                "duration_sec": pip_dur,
                "media_path": chart_paths[0],
                "transform": {"x": 0.24 if aspect_ratio == "16:9" else 0.0, "y": -0.20, "scale": 0.42 if aspect_ratio == "16:9" else 0.78, "opacity": 0.95},
                "keyframes": build_preset_keyframes("spring_pop_in", pip_dur),
            }
        )

    fx_clips = [
        {
            "id": "fx_vp_lt",
            "track_id": "FX",
            "clip_type": "lower_third",
            "fx_type": "lower_third",
            "title": "演播室新闻条",
            "headline": str(vp.get("title") or eff_title)[:18],
            "sub_text": "OmniCut 多轨时间轴精修",
            "accent_color": "#E34D1C",
            "bg_color": "#15181E",
            "y_pct": 0.14 if aspect_ratio == "9:16" else 0.74,
            "start_sec": 0.3,
            "duration_sec": round(min(4.0, total_dur * 0.4), 3),
            "keyframes": build_preset_keyframes("slide_lower_third", 3.8),
        }
    ]

    bgm_style = str(vp.get("bgm_style") or "tech_pulse")
    bgm_path, _ = _ensure_shared_bgm_and_sfx(style=bgm_style, duration_sec=total_dur)
    a2_clips = [
        {
            "id": "a2_vp_bgm",
            "track_id": "A2",
            "clip_type": "bgm",
            "title": f"背景配乐 ({bgm_style})",
            "start_sec": 0.0,
            "duration_sec": total_dur,
            "gain": 0.18,
            "auto_duck": True,
            "fade_in_sec": 0.5,
            "fade_out_sec": 1.0,
            "media_path": bgm_path,
            "waveform_peaks": extract_waveform_peaks(bgm_path, num_bars=72, is_voice=False),
        }
    ]

    timeline = normalize_timeline(
        {
            "title": eff_title,
            "aspect_ratio": aspect_ratio,
            "canvas": build_canvas_spec(aspect_ratio=aspect_ratio, fps=30.0),
            "duration_sec": total_dur,
            "color_grade_preset": "clean_broadcast",
            "tracks": {
                "V1": v1_clips,
                "V2": v2_clips,
                "FX": fx_clips,
                "T1": t1_clips,
                "A1": a1_clips,
                "A2": a2_clips,
            },
        },
        title=eff_title,
        aspect_ratio=aspect_ratio,
    )

    cover_p = resolve_local_media_path(vp.get("cover_path") or "")
    return insert_omnicut_project(
        title=eff_title,
        timeline=timeline,
        source_type="video_project",
        source_ref_id=str(vid),
        aspect_ratio=aspect_ratio,
        thumbnail_path=cover_p,
        status="ready",
        change_note=f"Imported from video_project #{vid}",
    )


def _resolve_jy_material_file(raw_mat_path: str, extract_root: Path | None) -> str:
    """Resolve a JianYing material path (including `##_draftpath_placeholder_..._##`) to an extracted local file."""
    if not raw_mat_path:
        return ""
    cleaned = str(raw_mat_path).replace("\\", "/")
    rel = ""
    if "##_draftpath_placeholder_" in cleaned and "_##" in cleaned:
        rel = cleaned.split("_##", 1)[1].lstrip("/")
    elif DRAFT_PATH_PLACEHOLDER in cleaned:
        rel = cleaned.split(DRAFT_PATH_PLACEHOLDER, 1)[1].lstrip("/")
    elif "materials/" in cleaned:
        rel = "materials/" + cleaned.split("materials/", 1)[1].lstrip("/")

    if extract_root is not None and rel:
        cand = extract_root / rel
        if cand.is_file():
            return str(cand.resolve())
        # Search nested draft folder inside extracted zip
        matches = list(extract_root.rglob(Path(rel).name))
        if matches:
            return str(matches[0].resolve())

    direct = Path(cleaned)
    if direct.is_file():
        return str(direct.resolve())
    return resolve_local_media_path(cleaned)


def _parse_jy_common_keyframes(seg: dict[str, Any], keyframe_pool: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Decode JianYing Pro `common_keyframes` on a segment back into OmniCut AE `keyframes`."""
    prop_map = {
        "KFTypePositionX": "x",
        "KFTypePositionY": "y",
        "KFTypeScaleX": "scale",
        "KFTypeScaleY": "scale",
        "UNIFORM_SCALE": "scale",
        "KFTypeRotation": "rotation",
        "KFTypeAlpha": "opacity",
        "KFTypeBrightness": "brightness",
        "KFTypeContrast": "contrast",
        "KFTypeSaturation": "saturation",
    }
    out: list[dict[str, Any]] = []
    seen_prop_t: set[tuple[str, float]] = set()
    for ckf in seg.get("common_keyframes") or []:
        if not isinstance(ckf, dict):
            continue
        raw_type = str(ckf.get("property_type") or "")
        prop = prop_map.get(raw_type, "")
        if not prop:
            continue
        kf_list = ckf.get("keyframe_list") or []
        for item in kf_list:
            kf_obj = item if isinstance(item, dict) else keyframe_pool.get(str(item), {})
            if not isinstance(kf_obj, dict):
                continue
            t_sec = round(max(0.0, us_to_sec(int(kf_obj.get("time_offset") or 0))), 4)
            vals = kf_obj.get("values")
            if isinstance(vals, list) and vals:
                val = float(vals[0])
            elif kf_obj.get("value") is not None:
                val = float(kf_obj["value"])
            else:
                continue
            key = (prop, t_sec)
            if key in seen_prop_t:
                continue
            seen_prop_t.add(key)
            out.append(
                {
                    "property": prop,
                    "t": t_sec,
                    "time_sec": t_sec,
                    "value": round(val, 5),
                    "easing": "ease_in_out",
                    "bezier": [0.42, 0.0, 0.58, 1.0],
                }
            )
    return out


def import_from_jianying_json(
    draft_json_or_zip_path: str | Path | dict[str, Any],
    *,
    title: str = "",
) -> dict[str, Any]:
    """Parse a JianYing Pro `draft_content.json` or `.zip` bundle back into an editable 5-track `OmniCutProject`."""
    ensure_omnicut_tables()
    draft_content: dict[str, Any] = {}
    extract_root: Path | None = None
    source_ref = ""

    if isinstance(draft_json_or_zip_path, dict):
        draft_content = dict(draft_json_or_zip_path)
        source_ref = str(draft_content.get("id") or "inline_dict")
    else:
        raw_str = str(draft_json_or_zip_path or "").strip()
        resolved_str = resolve_local_media_path(raw_str) or raw_str
        p = Path(resolved_str)
        source_ref = str(p)
        if p.is_file() and p.suffix.lower() == ".zip":
            digest = hashlib.sha1(f"{p}:{p.stat().st_mtime_ns}".encode("utf-8")).hexdigest()[:10]
            dest_dir = OMNICUT_STORAGE_DIR / "imported_jianying" / f"{p.stem[:32]}_{digest}"
            dest_dir.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(p, "r") as zf:
                for member in zf.infolist():
                    # Safe path traversal guard
                    rel_member = Path(member.filename)
                    if ".." in rel_member.parts:
                        continue
                    zf.extract(member, dest_dir)
            json_candidates = sorted(dest_dir.rglob("draft_content.json"))
            if not json_candidates:
                raise ValueError(f"No draft_content.json found inside JianYing archive {p}")
            content_file = json_candidates[0]
            extract_root = content_file.parent
            draft_content = json.loads(content_file.read_text(encoding="utf-8"))
        elif p.is_dir() and (p / "draft_content.json").is_file():
            extract_root = p
            draft_content = json.loads((p / "draft_content.json").read_text(encoding="utf-8"))
        elif p.is_file():
            extract_root = p.parent
            draft_content = json.loads(p.read_text(encoding="utf-8"))
        elif raw_str.startswith("{"):
            draft_content = json.loads(raw_str)
            source_ref = "inline_json"
        else:
            raise FileNotFoundError(f"JianYing draft path not found: {draft_json_or_zip_path}")

    canvas_cfg = draft_content.get("canvas_config") if isinstance(draft_content.get("canvas_config"), dict) else {}
    cw = int(canvas_cfg.get("width") or 1080)
    ch = int(canvas_cfg.get("height") or 1920)
    ratio = str(canvas_cfg.get("ratio") or "").strip()
    if ratio not in ("9:16", "16:9", "3:4", "4:3", "1:1"):
        ratio = "16:9" if cw > ch else ("1:1" if cw == ch else "9:16")
    fps = float(draft_content.get("fps") or 30.0)

    materials = draft_content.get("materials") if isinstance(draft_content.get("materials"), dict) else {}
    vid_mats = {str(m.get("id")): m for m in (materials.get("videos") or []) if isinstance(m, dict) and m.get("id")}
    aud_mats = {str(m.get("id")): m for m in (materials.get("audios") or []) if isinstance(m, dict) and m.get("id")}
    txt_mats = {str(m.get("id")): m for m in (materials.get("texts") or []) if isinstance(m, dict) and m.get("id")}
    spd_mats = {str(m.get("id")): m for m in (materials.get("speeds") or []) if isinstance(m, dict) and m.get("id")}
    fade_mats = {str(m.get("id")): m for m in (materials.get("audio_fades") or []) if isinstance(m, dict) and m.get("id")}

    kf_pool: dict[str, dict[str, Any]] = {}
    raw_kf_root = draft_content.get("keyframes")
    if isinstance(raw_kf_root, dict):
        for group_list in raw_kf_root.values():
            if isinstance(group_list, list):
                for k_item in group_list:
                    if isinstance(k_item, dict) and k_item.get("id"):
                        kf_pool[str(k_item["id"])] = k_item

    v1_clips: list[dict[str, Any]] = []
    v2_clips: list[dict[str, Any]] = []
    fx_clips: list[dict[str, Any]] = []
    t1_clips: list[dict[str, Any]] = []
    a1_clips: list[dict[str, Any]] = []
    a2_clips: list[dict[str, Any]] = []

    video_track_idx = 0
    audio_track_idx = 0
    text_track_idx = 0

    for track in draft_content.get("tracks") or []:
        if not isinstance(track, dict):
            continue
        t_type = str(track.get("type") or "").lower()
        t_name = str(track.get("name") or "").lower()
        segs = track.get("segments") if isinstance(track.get("segments"), list) else []

        if t_type == "video":
            is_pip = video_track_idx >= 1 or "v2" in t_name or "pip" in t_name
            target_tid = "V2" if is_pip else "V1"
            for s_idx, seg in enumerate(segs):
                if not isinstance(seg, dict):
                    continue
                mat = vid_mats.get(str(seg.get("material_id") or ""), {})
                tr = seg.get("target_timerange") or {}
                sr = seg.get("source_timerange") or {}
                st_sec = round(us_to_sec(int(tr.get("start") or 0)), 3)
                dur_sec = round(max(0.15, us_to_sec(int(tr.get("duration") or 1_000_000))), 3)
                in_sec = round(us_to_sec(int(sr.get("start") or 0)), 3)
                src_dur = round(us_to_sec(int(sr.get("duration") or int(tr.get("duration") or 1_000_000))), 3)

                speed_val = float(seg.get("speed") or 1.0)
                for ref_id in seg.get("extra_material_refs") or []:
                    if str(ref_id) in spd_mats:
                        speed_val = float(spd_mats[str(ref_id)].get("speed") or speed_val)

                file_p = _resolve_jy_material_file(
                    str(mat.get("path") or mat.get("relative_path") or ""),
                    extract_root,
                )
                clip_cfg = seg.get("clip") if isinstance(seg.get("clip"), dict) else {}
                tf_xy = clip_cfg.get("transform") if isinstance(clip_cfg.get("transform"), dict) else {}
                sc_xy = clip_cfg.get("scale") if isinstance(clip_cfg.get("scale"), dict) else {}

                parsed_kfs = _parse_jy_common_keyframes(seg, kf_pool)
                entry = {
                    "id": f"jy_{target_tid.lower()}_{video_track_idx}_{s_idx:02d}",
                    "track_id": target_tid,
                    "clip_type": "image" if (str(mat.get("type")) == "photo" or file_p.lower().endswith((".png", ".jpg"))) else "video",
                    "title": str(mat.get("material_name") or Path(file_p).stem or f"{target_tid} 镜头 {s_idx + 1}"),
                    "start_sec": st_sec,
                    "duration_sec": dur_sec,
                    "in_sec": in_sec,
                    "out_sec": round(in_sec + max(0.15, src_dur), 3),
                    "speed": round(max(0.25, min(4.0, speed_val)), 3),
                    "media_path": file_p,
                    "transform": {
                        "x": float(tf_xy.get("x") or 0.0),
                        "y": float(tf_xy.get("y") or 0.0),
                        "scale": float(sc_xy.get("x") or (0.42 if is_pip else 1.0)),
                        "rotation": float(clip_cfg.get("rotation") or 0.0),
                        "opacity": float(clip_cfg.get("alpha") if clip_cfg.get("alpha") is not None else 1.0),
                    },
                    "keyframes": parsed_kfs,
                }
                if is_pip:
                    v2_clips.append(entry)
                else:
                    v1_clips.append(entry)
            video_track_idx += 1

        elif t_type == "audio":
            is_bgm = audio_track_idx >= 1 or "bgm" in t_name or "a2" in t_name
            target_tid = "A2" if is_bgm else "A1"
            for s_idx, seg in enumerate(segs):
                if not isinstance(seg, dict):
                    continue
                mat = aud_mats.get(str(seg.get("material_id") or ""), {})
                tr = seg.get("target_timerange") or {}
                sr = seg.get("source_timerange") or {}
                st_sec = round(us_to_sec(int(tr.get("start") or 0)), 3)
                dur_sec = round(max(0.15, us_to_sec(int(tr.get("duration") or 1_000_000))), 3)
                in_sec = round(us_to_sec(int(sr.get("start") or 0)), 3)
                file_p = _resolve_jy_material_file(
                    str(mat.get("path") or mat.get("relative_path") or ""),
                    extract_root,
                )
                vol = float(seg.get("volume") if seg.get("volume") is not None else (0.2 if is_bgm else 1.0))
                fade_in_s = 0.0
                fade_out_s = 0.0
                for ref_id in seg.get("extra_material_refs") or []:
                    if str(ref_id) in fade_mats:
                        fm = fade_mats[str(ref_id)]
                        fade_in_s = round(us_to_sec(int(fm.get("fade_in_duration") or 0)), 3)
                        fade_out_s = round(us_to_sec(int(fm.get("fade_out_duration") or 0)), 3)

                aud_entry = {
                    "id": f"jy_{target_tid.lower()}_{audio_track_idx}_{s_idx:02d}",
                    "track_id": target_tid,
                    "clip_type": "bgm" if is_bgm else "voiceover",
                    "title": str(mat.get("name") or mat.get("material_name") or Path(file_p).stem or f"{target_tid} 音频 {s_idx + 1}"),
                    "start_sec": st_sec,
                    "duration_sec": dur_sec,
                    "in_sec": in_sec,
                    "out_sec": round(in_sec + dur_sec, 3),
                    "gain": round(vol, 3),
                    "auto_duck": is_bgm,
                    "fade_in_sec": fade_in_s,
                    "fade_out_sec": fade_out_s,
                    "media_path": file_p,
                    "waveform_peaks": extract_waveform_peaks(file_p, num_bars=56, is_voice=not is_bgm),
                }
                if is_bgm:
                    a2_clips.append(aud_entry)
                else:
                    a1_clips.append(aud_entry)
            audio_track_idx += 1

        elif t_type == "text":
            is_fx = "fx" in t_name or "lower" in t_name or text_track_idx >= 1
            for s_idx, seg in enumerate(segs):
                if not isinstance(seg, dict):
                    continue
                mat = txt_mats.get(str(seg.get("material_id") or ""), {})
                tr = seg.get("target_timerange") or {}
                st_sec = round(us_to_sec(int(tr.get("start") or 0)), 3)
                dur_sec = round(max(0.2, us_to_sec(int(tr.get("duration") or 1_500_000))), 3)

                txt_str = str(mat.get("recognize_text") or mat.get("name") or "").strip()
                raw_content = mat.get("content")
                if isinstance(raw_content, str) and raw_content.strip().startswith("{"):
                    try:
                        c_obj = json.loads(raw_content)
                        if isinstance(c_obj, dict) and c_obj.get("text"):
                            txt_str = str(c_obj["text"]).strip()
                    except json.JSONDecodeError:
                        pass
                if not txt_str:
                    continue

                if is_fx or txt_str.startswith("[FX]"):
                    clean_fx = txt_str.removeprefix("[FX]").strip()
                    parts = clean_fx.split("｜", 1) if "｜" in clean_fx else clean_fx.split("|", 1)
                    fx_clips.append(
                        {
                            "id": f"jy_fx_{s_idx:02d}",
                            "track_id": "FX",
                            "clip_type": "lower_third",
                            "fx_type": "lower_third",
                            "title": parts[0][:24],
                            "headline": parts[0].strip(),
                            "sub_text": parts[1].strip() if len(parts) > 1 else "",
                            "start_sec": st_sec,
                            "duration_sec": dur_sec,
                            "y_pct": 0.16,
                        }
                    )
                else:
                    t1_clips.append(
                        {
                            "id": f"jy_t1_{s_idx:03d}",
                            "track_id": "T1",
                            "clip_type": "subtitle",
                            "title": txt_str[:24],
                            "text": txt_str,
                            "start_sec": st_sec,
                            "duration_sec": dur_sec,
                            "highlighted_keywords": _extract_keywords(txt_str),
                            "y_pct": 0.78 if ratio == "9:16" else 0.86,
                            "entrance_anim": "pop_bounce",
                        }
                    )
            text_track_idx += 1

    draft_name = str(
        title
        or draft_content.get("name")
        or (extract_root.name if extract_root else "")
        or "剪映草稿逆向导入工程"
    ).strip()

    declared_dur = round(us_to_sec(int(draft_content.get("duration") or 0)), 3)
    timeline = normalize_timeline(
        {
            "title": draft_name,
            "aspect_ratio": ratio,
            "canvas": build_canvas_spec(aspect_ratio=ratio, fps=fps),
            "duration_sec": max(3.0, declared_dur),
            "color_grade_preset": "clean_broadcast",
            "tracks": {
                "V1": v1_clips,
                "V2": v2_clips,
                "FX": fx_clips,
                "T1": t1_clips,
                "A1": a1_clips,
                "A2": a2_clips,
            },
        },
        title=draft_name,
        aspect_ratio=ratio,
    )

    return insert_omnicut_project(
        title=draft_name,
        timeline=timeline,
        source_type="jianying_import",
        source_ref_id=source_ref[:160],
        aspect_ratio=ratio,
        status="ready",
        change_note="Imported from JianYing Pro draft_content.json / .zip",
    )


def create_blank_or_template_nle_project(
    title: str = "OmniCut 5轨时间轴精剪工程",
    aspect_ratio: str = "9:16",
    media_asset_ids: list[int] | None = None,
) -> dict[str, Any]:
    """Create a ready-to-edit 5-track starter `OmniCutProject` from selected `media_assets` or studio templates."""
    ensure_omnicut_tables()
    ratio = str(aspect_ratio or "9:16").strip()
    if ratio not in ("9:16", "16:9", "3:4", "4:3", "1:1"):
        ratio = "9:16"
    eff_title = str(title or f"OmniCut {ratio} 多轨关键帧工程").strip()
    w, h = (1280, 720) if ratio == "16:9" else ((1080, 1440) if ratio == "3:4" else (720, 1280))

    assets: list[dict[str, Any]] = []
    if isinstance(media_asset_ids, list) and media_asset_ids:
        clean_ids = [int(x) for x in media_asset_ids if str(x).isdigit() and int(x) > 0]
        if clean_ids:
            placeholders = ", ".join("?" for _ in clean_ids)
            with db_cursor() as cur:
                rows = cur.execute(
                    f"SELECT * FROM media_assets WHERE id IN ({placeholders})",
                    clean_ids,
                ).fetchall()
                assets = [dict(r) for r in rows]

    if not assets:
        with db_cursor() as cur:
            rows = cur.execute(
                "SELECT * FROM media_assets WHERE asset_type IN ('video', 'image') ORDER BY id DESC LIMIT 3"
            ).fetchall()
            assets = [dict(r) for r in rows if Path(str(r["file_path"] or "")).is_file()]

    v1_clips: list[dict[str, Any]] = []
    a1_clips: list[dict[str, Any]] = []
    t1_clips: list[dict[str, Any]] = []

    starter_scripts = [
        ("黄金3秒反常识钩子", "先看实测结论：真正拉开一人团队效率差距的，是可精修的多轨管线。"),
        ("核心证据与对比账单", "把主视频、数据画中画、AE铭牌和呼吸字幕拆成独立五轨，随时微调。"),
        ("四步可复制落地闭环", "预览满意后一键调用 MLT 或 FFmpeg 母版合成，也可双向直通剪映草稿。"),
    ]

    cards_dir = OMNICUT_STORAGE_DIR / "starter_cards"
    aud_dir = OMNICUT_STORAGE_DIR / "starter_audio"
    cards_dir.mkdir(parents=True, exist_ok=True)
    aud_dir.mkdir(parents=True, exist_ok=True)

    cursor = 0.0
    count = max(len(starter_scripts), len(assets))
    for idx in range(min(4, count)):
        headline, line_txt = starter_scripts[idx % len(starter_scripts)]
        asset = assets[idx] if idx < len(assets) else None
        media_p = str(asset["file_path"]) if (asset and Path(str(asset.get("file_path") or "")).is_file()) else ""

        vo_file = aud_dir / f"starter_vo_{ratio.replace(':', 'x')}_{idx:02d}.mp3"
        if not vo_file.is_file():
            synthesize_text_to_audio(line_txt, out_path=vo_file, voice="zh-CN-YunxiNeural")
        dur = 3.6
        if asset and float(asset.get("duration_sec") or 0) > 1.2:
            dur = round(min(5.0, max(2.4, float(asset["duration_sec"]))), 3)

        if not media_p:
            card_p = cards_dir / f"starter_card_{ratio.replace(':', 'x')}_{idx:02d}.png"
            media_p = generate_scene_card(
                title=headline,
                body=line_txt,
                out_path=card_p,
                width=w,
                height=h,
                scene_index=idx + 1,
                total_scenes=3,
                badge=f"SCENE 0{idx + 1}",
                bullets=["五轨磁吸时间轴", "三次贝塞尔关键帧", "MLT / FFmpeg 双擎渲染"],
            )

        v1_clips.append(
            {
                "id": new_clip_id(f"v1_s{idx}"),
                "track_id": "V1",
                "clip_type": "image" if media_p.lower().endswith((".png", ".jpg")) else "video",
                "title": str((asset or {}).get("title") or headline)[:28],
                "narration": line_txt,
                "start_sec": round(cursor, 3),
                "duration_sec": dur,
                "in_sec": 0.0,
                "out_sec": dur,
                "media_path": media_p,
                "transition_in": "none" if idx == 0 else ("fade" if idx == 1 else "dissolve"),
                "transition_sec": 0.0 if idx == 0 else 0.40,
                "keyframes": build_preset_keyframes("dramatic_zoom_punch" if idx == 0 else "ken_burns_push", dur),
            }
        )
        if vo_file.is_file():
            a1_clips.append(
                {
                    "id": new_clip_id(f"a1_s{idx}"),
                    "track_id": "A1",
                    "clip_type": "voiceover",
                    "title": f"配音 0{idx + 1} · {headline[:10]}",
                    "start_sec": round(cursor, 3),
                    "duration_sec": dur,
                    "gain": 1.0,
                    "media_path": str(vo_file.resolve()),
                    "waveform_peaks": extract_waveform_peaks(vo_file, num_bars=42, is_voice=True),
                }
            )
        t1_clips.append(
            {
                "id": new_clip_id(f"t1_s{idx}"),
                "track_id": "T1",
                "clip_type": "subtitle",
                "text": line_txt[:22],
                "start_sec": round(cursor + 0.08, 3),
                "duration_sec": round(max(0.8, dur - 0.16), 3),
                "highlighted_keywords": _extract_keywords(line_txt),
                "y_pct": 0.76 if ratio == "9:16" else 0.86,
                "entrance_anim": "pop_bounce",
            }
        )
        cursor = round(cursor + dur, 3)

    chart_paths = _pick_existing_chart_paths()
    v2_clips: list[dict[str, Any]] = []
    if chart_paths:
        v2_clips.append(
            {
                "id": new_clip_id("v2_pip"),
                "track_id": "V2",
                "clip_type": "chart",
                "title": "实测数据图表画中画",
                "start_sec": round(min(2.0, cursor * 0.25), 3),
                "duration_sec": round(min(4.0, cursor * 0.45), 3),
                "media_path": chart_paths[0],
                "transform": {"x": 0.25 if ratio == "16:9" else 0.0, "y": -0.22, "scale": 0.42 if ratio == "16:9" else 0.76, "opacity": 0.95},
                "keyframes": build_preset_keyframes("spring_pop_in", 3.5),
            }
        )

    fx_clips = [
        {
            "id": new_clip_id("fx_lt"),
            "track_id": "FX",
            "clip_type": "lower_third",
            "fx_type": "lower_third",
            "title": "AE动态新闻铭牌",
            "headline": eff_title[:18],
            "sub_text": "OmniCut 5轨非线性剪辑与关键帧工作台",
            "accent_color": "#E34D1C",
            "bg_color": "#15181E",
            "y_pct": 0.14 if ratio == "9:16" else 0.72,
            "start_sec": 0.25,
            "duration_sec": round(min(3.8, cursor * 0.45), 3),
            "keyframes": build_preset_keyframes("slide_lower_third", 3.6),
        }
    ]

    bgm_path, _ = _ensure_shared_bgm_and_sfx(style="tech_pulse", duration_sec=cursor)
    a2_clips = [
        {
            "id": new_clip_id("a2_bgm"),
            "track_id": "A2",
            "clip_type": "bgm",
            "title": "科技律动 BGM · 自动闪避",
            "start_sec": 0.0,
            "duration_sec": cursor,
            "gain": 0.18,
            "auto_duck": True,
            "fade_in_sec": 0.4,
            "fade_out_sec": 0.9,
            "media_path": bgm_path,
            "waveform_peaks": extract_waveform_peaks(bgm_path, num_bars=64, is_voice=False),
        }
    ]

    timeline = normalize_timeline(
        {
            "title": eff_title,
            "aspect_ratio": ratio,
            "canvas": build_canvas_spec(aspect_ratio=ratio, fps=30.0),
            "duration_sec": cursor,
            "color_grade_preset": "cinema_teal_orange" if ratio == "16:9" else "clean_broadcast",
            "tracks": {
                "V1": v1_clips,
                "V2": v2_clips,
                "FX": fx_clips,
                "T1": t1_clips,
                "A1": a1_clips,
                "A2": a2_clips,
            },
        },
        title=eff_title,
        aspect_ratio=ratio,
    )

    return insert_omnicut_project(
        title=eff_title,
        timeline=timeline,
        source_type="media_assets" if media_asset_ids else "template",
        source_ref_id=",".join(str(x) for x in (media_asset_ids or [])),
        aspect_ratio=ratio,
        status="ready",
        change_note=f"Created starter {ratio} 5-track timeline",
    )


def ensure_seeded_showcase_projects() -> list[dict[str, Any]]:
    """Idempotently seed 2 showcase 5-track NLE projects (`9:16` Douyin + `16:9` Bilibili) when table is empty."""
    ensure_omnicut_tables()
    with _SEED_LOCK:
        if count_omnicut_projects() > 0:
            return []
        seeded: list[dict[str, Any]] = []
        # 1. Seed 9:16 Douyin 5-track showcase timeline
        p_dy = import_from_trinity_campaign(
            campaign_id=1,
            target="douyin",
            title="【示范工程·抖音9:16】AI时代一人自媒体差异化破局（5轨关键帧精剪）",
        )
        seeded.append(p_dy)
        # 2. Seed 16:9 Bilibili multi-chapter 5-track showcase timeline
        p_bl = import_from_trinity_campaign(
            campaign_id=1,
            target="bilibili",
            title="【示范工程·B站16:9】AI时代一人自媒体五维真账单与四步SOP（多章节长片）",
        )
        seeded.append(p_bl)
        return seeded
