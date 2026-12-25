"""AI Timeline Copilot & Breakthrough/PySceneDetect Smart Scene Auto-Cut Engine for OmniCut NLE."""

from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import scenedetect
from scenedetect import AdaptiveDetector, ContentDetector, detect

from packages.core.config import CHARTS_DIR

from .keyframes import SUPPORTED_EASINGS, normalize_keyframe_list
from .presets_and_luts import (
    AE_MOTION_PRESETS,
    COLOR_GRADE_PRESETS,
    FX_MOTION_TEMPLATES,
    TRANSITION_CATALOG,
    build_preset_keyframes,
)
from .schema import new_clip_id, normalize_timeline, resolve_local_media_path
from .storage import get_omnicut_project, save_omnicut_timeline_revision


def _find_clip_across_tracks(
    track_map: dict[str, list[dict[str, Any]]],
    clip_id: str | None = None,
    preferred_track: str = "V1",
) -> tuple[str, int, dict[str, Any]] | None:
    if clip_id:
        target_id = str(clip_id).strip()
        for tid, clips in track_map.items():
            for idx, cl in enumerate(clips):
                if str(cl.get("id")) == target_id:
                    return (tid, idx, cl)
    pref_clips = track_map.get(preferred_track) or []
    if pref_clips:
        return (preferred_track, 0, pref_clips[0])
    for tid, clips in track_map.items():
        if clips:
            return (tid, 0, clips[0])
    return None


def auto_cut_clip_with_scenedetect(
    project_id: int,
    clip_id: str | None = None,
    threshold: float = 27.0,
) -> dict[str, Any]:
    """Run real `Breakthrough/PySceneDetect` (`scenedetect.detect`) on a V1 video clip to split shot boundaries."""
    proj = get_omnicut_project(int(project_id))
    if proj is None:
        raise LookupError(f"omnicut_project #{project_id} not found")

    timeline = copy.deepcopy(proj["timeline"])
    v1_clips: list[dict[str, Any]] = list(timeline["track_map"].get("V1") or [])
    if not v1_clips:
        return {
            "ok": False,
            "project_id": int(project_id),
            "engine": f"PySceneDetect {scenedetect.__version__}",
            "error": "No V1 clips available for scene detection",
            "project": proj,
        }

    # Locate target video clip (explicit clip_id or longest V1 video file on disk)
    target_idx = -1
    if clip_id:
        for idx, c in enumerate(v1_clips):
            if str(c.get("id")) == str(clip_id):
                target_idx = idx
                break

    if target_idx < 0:
        best_dur = -1.0
        for idx, c in enumerate(v1_clips):
            mp = resolve_local_media_path(c.get("media_path") or c.get("src"))
            if mp and Path(mp).is_file() and mp.lower().endswith((".mp4", ".mov", ".mkv", ".webm")):
                d = float(c.get("duration_sec") or 0.0)
                if d > best_dur:
                    best_dur = d
                    target_idx = idx
    if target_idx < 0:
        target_idx = 0

    target_clip = v1_clips[target_idx]
    video_path = resolve_local_media_path(target_clip.get("media_path") or target_clip.get("src"))
    eff_thresh = max(6.0, min(80.0, float(threshold or 27.0)))

    detected_ranges: list[tuple[float, float]] = []
    detector_used = "ContentDetector"

    if video_path and Path(video_path).is_file() and video_path.lower().endswith((".mp4", ".mov", ".mkv", ".webm")):
        try:
            scenes = detect(video_path, ContentDetector(threshold=eff_thresh, min_scene_len=10))
            if len(scenes) <= 1:
                detector_used = "AdaptiveDetector"
                scenes = detect(
                    video_path,
                    AdaptiveDetector(adaptive_threshold=max(1.4, eff_thresh / 12.0), min_scene_len=10),
                )
            for st_tc, et_tc in scenes:
                s_val = float(getattr(st_tc, "seconds", st_tc.get_seconds()))
                e_val = float(getattr(et_tc, "seconds", et_tc.get_seconds()))
                if e_val - s_val >= 0.35:
                    detected_ranges.append((round(s_val, 3), round(e_val, 3)))
        except Exception:
            detected_ranges = []

    base_start = float(target_clip["start_sec"])
    base_in = float(target_clip.get("in_sec") or 0.0)
    base_dur = float(target_clip["duration_sec"])
    base_speed = float(target_clip.get("speed") or 1.0)

    # Filter detected scenes intersecting `[base_in, base_in + base_dur * base_speed]`
    win_start = base_in
    win_end = base_in + base_dur * base_speed
    usable_segments: list[tuple[float, float]] = []
    for s_sec, e_sec in detected_ranges:
        ov_s = max(win_start, s_sec)
        ov_e = min(win_end, e_sec)
        if ov_e - ov_s >= 0.35:
            usable_segments.append((round(ov_s, 3), round(ov_e, 3)))

    clips_before = len(v1_clips)
    split_created = False
    new_subclips: list[dict[str, Any]] = []

    if len(usable_segments) >= 2:
        split_created = True
        local_cursor = base_start
        for sub_i, (seg_in, seg_out) in enumerate(usable_segments):
            sub_dur = round(max(0.35, (seg_out - seg_in) / base_speed), 3)
            cloned = copy.deepcopy(target_clip)
            cloned["id"] = new_clip_id(f"v1_cut{sub_i + 1}")
            cloned["title"] = f"{target_clip['title'][:18]} [切分 {sub_i + 1}/{len(usable_segments)}]"
            cloned["start_sec"] = round(local_cursor, 3)
            cloned["duration_sec"] = sub_dur
            cloned["end_sec"] = round(local_cursor + sub_dur, 3)
            cloned["in_sec"] = seg_in
            cloned["out_sec"] = seg_out
            cloned["keyframes"] = build_preset_keyframes("ken_burns_push", sub_dur)
            local_cursor = round(local_cursor + sub_dur, 3)
            new_subclips.append(cloned)
        v1_clips = v1_clips[:target_idx] + new_subclips + v1_clips[target_idx + 1 :]
    elif base_dur >= 2.6:
        # Single continuous take with no hard pixel jump: split cleanly at golden midpoint so user gets actionable sub-shots
        mid_dur = round(base_dur * 0.5, 3)
        rem_dur = round(base_dur - mid_dur, 3)
        split_pt = round(base_in + mid_dur * base_speed, 3)
        usable_segments = [(round(base_in, 3), split_pt), (split_pt, round(win_end, 3))]
        detector_used = f"{detector_used}+GoldenMidpointFallback"
        split_created = True
        for sub_i, (seg_in, seg_out, d_val) in enumerate(
            [(round(base_in, 3), split_pt, mid_dur), (split_pt, round(win_end, 3), rem_dur)]
        ):
            cloned = copy.deepcopy(target_clip)
            cloned["id"] = new_clip_id(f"v1_cut{sub_i + 1}")
            cloned["title"] = f"{target_clip['title'][:18]} [镜头 {sub_i + 1}/2]"
            cloned["start_sec"] = round(base_start + (0.0 if sub_i == 0 else mid_dur), 3)
            cloned["duration_sec"] = d_val
            cloned["end_sec"] = round(cloned["start_sec"] + d_val, 3)
            cloned["in_sec"] = seg_in
            cloned["out_sec"] = seg_out
            cloned["keyframes"] = build_preset_keyframes("ken_burns_push", d_val)
            new_subclips.append(cloned)
        v1_clips = v1_clips[:target_idx] + new_subclips + v1_clips[target_idx + 1 :]

    timeline["tracks"] = {**timeline["track_map"], "V1": v1_clips}
    updated = save_omnicut_timeline_revision(
        int(project_id),
        timeline,
        change_note=f"PySceneDetect ({detector_used}) auto-cut clip {target_clip['id']} -> {len(new_subclips) or 1} segments",
    )

    return {
        "ok": True,
        "project_id": int(project_id),
        "operation": "auto_scene_cut",
        "engine": f"PySceneDetect {scenedetect.__version__}",
        "detector": detector_used,
        "threshold": eff_thresh,
        "target_clip_id": target_clip["id"],
        "split_created": split_created,
        "detected_scenes": [{"in_sec": s, "out_sec": e, "duration_sec": round(e - s, 3)} for s, e in usable_segments],
        "clips_before": clips_before,
        "clips_after": len(updated["timeline"]["track_map"]["V1"]),
        "version_no": updated["version_no"],
        "timeline": updated["timeline"],
        "project": updated,
    }


def _op_auto_keyframes(track_map: dict[str, list[dict[str, Any]]], preset_id: str = "") -> str:
    v1 = track_map.get("V1") or []
    for idx, cl in enumerate(v1):
        dur = float(cl.get("duration_sec") or 3.5)
        if preset_id and preset_id in AE_MOTION_PRESETS:
            chosen = preset_id
        else:
            chosen = "dramatic_zoom_punch" if idx == 0 else "ken_burns_push"
        kfs = build_preset_keyframes(chosen, dur)
        if idx % 2 == 1 and chosen == "ken_burns_push":
            for kf in kfs:
                if kf["property"] == "scale":
                    kf["value"] = 1.12 if kf["t"] == 0.0 else 1.0
        cl["keyframes"] = kfs

    for cl in track_map.get("V2") or []:
        cl["keyframes"] = build_preset_keyframes("spring_pop_in", float(cl.get("duration_sec") or 3.5))
    return f"auto_keyframes({len(v1)} V1 clips)"


def _op_auto_transitions(track_map: dict[str, list[dict[str, Any]]], transition_type: str = "") -> str:
    v1 = track_map.get("V1") or []
    forced = str(transition_type or "").strip().lower()
    if forced not in TRANSITION_CATALOG or forced == "none":
        forced = ""
    cycle = ["dissolve", "fade", "slideup", "wipeleft", "circleopen"]
    applied_count = 0
    for idx, cl in enumerate(v1):
        if idx == 0:
            cl["transition_in"] = "none"
            cl["transition_sec"] = 0.0
            continue
        chosen = forced or cycle[(idx - 1) % len(cycle)]
        cl["transition_in"] = chosen
        cl["transition_sec"] = round(min(0.45, float(cl.get("duration_sec") or 2.0) * 0.35), 3)
        applied_count += 1
    return f"auto_transitions:{forced or 'smart_cycle'}({applied_count} transitions)"


def _op_ripple_trim(track_map: dict[str, list[dict[str, Any]]], params: dict[str, Any]) -> str:
    v1 = track_map.get("V1") or []
    cid = str(params.get("clip_id") or "").strip()
    trim_start = params.get("trim_in_delta_sec")
    new_dur = params.get("duration_sec")

    for cl in v1:
        if cid and str(cl.get("id")) == cid:
            if trim_start is not None:
                delta = float(trim_start)
                cl["in_sec"] = round(max(0.0, float(cl.get("in_sec") or 0.0) + delta), 3)
                cl["duration_sec"] = round(max(0.3, float(cl["duration_sec"]) - delta), 3)
            if new_dur is not None:
                cl["duration_sec"] = round(max(0.3, float(new_dur)), 3)
            cl["out_sec"] = round(float(cl["in_sec"]) + float(cl["duration_sec"]) * float(cl.get("speed") or 1.0), 3)

    v1.sort(key=lambda c: float(c.get("start_sec") or 0.0))
    cursor = 0.0
    for cl in v1:
        dur = round(max(0.25, float(cl.get("duration_sec") or 2.0)), 3)
        cl["start_sec"] = round(cursor, 3)
        cl["duration_sec"] = dur
        cl["end_sec"] = round(cursor + dur, 3)
        cursor = cl["end_sec"]
    return f"ripple_trim({len(v1)} magnetic clips -> {cursor:.2f}s)"


def _op_split_clip(track_map: dict[str, list[dict[str, Any]]], params: dict[str, Any]) -> str:
    track_id = str(params.get("track_id") or "V1").upper()
    clips = track_map.get(track_id) or []
    if not clips:
        return "split_clip:noop_empty_track"

    split_sec_raw = params.get("split_sec", params.get("time_sec", params.get("playhead_sec")))
    cid = str(params.get("clip_id") or "").strip()

    target_idx = -1
    split_sec = float(split_sec_raw) if split_sec_raw is not None else -1.0

    if cid:
        for idx, cl in enumerate(clips):
            if str(cl.get("id")) == cid:
                target_idx = idx
                if split_sec < 0:
                    split_sec = float(cl["start_sec"]) + float(cl["duration_sec"]) * 0.5
                break
    else:
        if split_sec < 0:
            target_idx = 0
            split_sec = float(clips[0]["start_sec"]) + float(clips[0]["duration_sec"]) * 0.5
        else:
            for idx, cl in enumerate(clips):
                st = float(cl["start_sec"])
                et = st + float(cl["duration_sec"])
                if st + 0.15 < split_sec < et - 0.15:
                    target_idx = idx
                    break
            if target_idx < 0:
                target_idx = 0
                split_sec = float(clips[0]["start_sec"]) + float(clips[0]["duration_sec"]) * 0.5

    orig = clips[target_idx]
    st = float(orig["start_sec"])
    dur = float(orig["duration_sec"])
    if not (st + 0.12 < split_sec < st + dur - 0.12):
        split_sec = st + dur * 0.5

    left_dur = round(max(0.15, split_sec - st), 3)
    right_dur = round(max(0.15, dur - left_dur), 3)
    spd = float(orig.get("speed") or 1.0)
    orig_in = float(orig.get("in_sec") or 0.0)

    left_clip = copy.deepcopy(orig)
    left_clip["duration_sec"] = left_dur
    left_clip["end_sec"] = round(st + left_dur, 3)
    left_clip["out_sec"] = round(orig_in + left_dur * spd, 3)

    right_clip = copy.deepcopy(orig)
    right_clip["id"] = new_clip_id(f"{track_id.lower()}_sp")
    right_clip["title"] = f"{orig['title'][:22]} (后段)"
    right_clip["start_sec"] = round(st + left_dur, 3)
    right_clip["duration_sec"] = right_dur
    right_clip["end_sec"] = round(st + left_dur + right_dur, 3)
    right_clip["in_sec"] = round(orig_in + left_dur * spd, 3)
    right_clip["out_sec"] = round(right_clip["in_sec"] + right_dur * spd, 3)

    track_map[track_id] = clips[:target_idx] + [left_clip, right_clip] + clips[target_idx + 1 :]
    return f"split_clip({orig['id']}@{split_sec:.2f}s -> {right_clip['id']})"


def _op_add_keyframe(track_map: dict[str, list[dict[str, Any]]], params: dict[str, Any]) -> str:
    found = _find_clip_across_tracks(track_map, params.get("clip_id"), str(params.get("track_id") or "V1").upper())
    if found is None:
        return "add_keyframe:noop"
    _, _, clip = found
    prop = str(params.get("property") or params.get("prop") or "scale").strip()
    t_rel = round(max(0.0, float(params.get("t", params.get("time_sec", 0.0)) or 0.0)), 4)
    val = float(params.get("value") if params.get("value") is not None else 1.12)
    easing = str(params.get("easing") or "cubic_bezier").strip().lower().replace("-", "_")
    if easing not in SUPPORTED_EASINGS:
        easing = "cubic_bezier"
    bezier = params.get("bezier") if isinstance(params.get("bezier"), list) and len(params["bezier"]) >= 4 else [0.22, 1.0, 0.36, 1.0]

    existing = list(clip.get("keyframes") or [])
    other_props = [k for k in existing if str(k.get("property") or "scale") != prop]
    same_prop = [k for k in existing if str(k.get("property") or "scale") == prop]
    same_prop.append(
        {
            "id": new_clip_id(f"kf_{prop}"),
            "property": prop,
            "t": t_rel,
            "time_sec": t_rel,
            "value": val,
            "easing": easing,
            "bezier": bezier,
        }
    )
    clip["keyframes"] = other_props + normalize_keyframe_list(same_prop, prop=prop)
    return f"add_keyframe({clip['id']}.{prop}@{t_rel}s={val})"


def _op_add_pip_overlay(track_map: dict[str, list[dict[str, Any]]], aspect_ratio: str, params: dict[str, Any]) -> str:
    media_p = resolve_local_media_path(params.get("media_path") or params.get("src") or "")
    if not media_p or not Path(media_p).is_file():
        charts = sorted(CHARTS_DIR.glob("*.png"), key=lambda p: p.stat().st_mtime, reverse=True) if CHARTS_DIR.is_dir() else []
        if charts:
            media_p = str(charts[0].resolve())
    st = round(max(0.0, float(params.get("start_sec", 1.5) or 1.5)), 3)
    dur = round(max(1.0, float(params.get("duration_sec", 4.5) or 4.5)), 3)
    pip_clip = {
        "id": new_clip_id("v2_pip"),
        "track_id": "V2",
        "clip_type": "chart",
        "title": str(params.get("title") or "实测对比图表画中画"),
        "start_sec": st,
        "duration_sec": dur,
        "media_path": media_p,
        "transform": {
            "x": float(params.get("x", 0.25 if aspect_ratio == "16:9" else 0.0)),
            "y": float(params.get("y", -0.20)),
            "scale": float(params.get("scale", 0.42 if aspect_ratio == "16:9" else 0.78)),
            "rotation": float(params.get("rotation", 0.0)),
            "opacity": float(params.get("opacity", 0.96)),
            "border_radius": 16,
        },
        "keyframes": build_preset_keyframes("spring_pop_in", dur),
    }
    track_map.setdefault("V2", []).append(pip_clip)
    return f"add_pip_overlay({pip_clip['id']})"


def _op_add_motion_graphic(track_map: dict[str, list[dict[str, Any]]], params: dict[str, Any]) -> str:
    tpl_key = str(params.get("template_id") or params.get("fx_type") or "lower_third_news").strip()
    tpl = FX_MOTION_TEMPLATES.get(tpl_key) or FX_MOTION_TEMPLATES["lower_third_news"]
    st = round(max(0.0, float(params.get("start_sec", 0.5) or 0.5)), 3)
    dur = round(max(1.0, float(params.get("duration_sec", tpl["default_duration_sec"]) or 4.0)), 3)
    fx_clip = {
        "id": new_clip_id("fx_mg"),
        "track_id": "FX",
        "clip_type": tpl["fx_type"],
        "fx_type": tpl["fx_type"],
        "title": str(params.get("title") or tpl["name"]),
        "headline": str(params.get("headline") or tpl["headline"]),
        "sub_text": str(params.get("sub_text") or tpl["sub_text"]),
        "accent_color": str(params.get("accent_color") or tpl["accent_color"]),
        "bg_color": str(params.get("bg_color") or tpl["bg_color"]),
        "y_pct": float(params.get("y_pct", tpl["y_pct"])),
        "start_sec": st,
        "duration_sec": dur,
        "entrance_anim": tpl["entrance"],
        "keyframes": build_preset_keyframes(
            "spring_pop_in" if "pop" in tpl["entrance"] else "slide_lower_third",
            dur,
        ),
    }
    track_map.setdefault("FX", []).append(fx_clip)
    return f"add_motion_graphic({fx_clip['id']}:{tpl['fx_type']})"


def _parse_color_grade_from_text(text: str) -> str:
    t = (text or "").lower()
    if any(k in t for k in ("青橙", "电影", "teal", "orange", "cinema")):
        return "cinema_teal_orange"
    if any(k in t for k in ("纪录", "反差", "硬核", "docu", "crisp")):
        return "docu_crisp"
    if any(k in t for k in ("暖", "人文", "杂志", "warm", "magazine")):
        return "warm_magazine"
    if any(k in t for k in ("冷", "科技", "冰川", "极客", "cyber", "cool")):
        return "cyber_cool"
    if any(k in t for k in ("原色", "广播", "clean", "broadcast")):
        return "clean_broadcast"
    return ""


def _parse_transition_from_text(text: str) -> str:
    t = (text or "").lower()
    if any(k in t for k in ("溶解", "dissolve")):
        return "dissolve"
    if any(k in t for k in ("叠化", "渐隐", "淡入", "fade")):
        return "fade"
    if any(k in t for k in ("上推", "上滑", "slide")):
        return "slideup"
    if any(k in t for k in ("左划", "擦除", "wipe")):
        return "wipeleft"
    if any(k in t for k in ("圆", "聚光", "circle")):
        return "circleopen"
    return ""


def apply_timeline_operation(
    project_id: int,
    op_type_or_prompt: str = "",
    params: dict[str, Any] | None = None,
    *,
    operation: str = "",
    prompt: str = "",
) -> dict[str, Any]:
    """Execute structured or natural-language Chinese AI Copilot edits on a 5-track `OmniCutProject`."""
    pid = int(project_id)
    proj = get_omnicut_project(pid)
    if proj is None:
        raise LookupError(f"omnicut_project #{pid} not found")

    p_dict = dict(params or {})
    raw_op = str(operation or op_type_or_prompt or "").strip()
    nl_prompt = str(prompt or (op_type_or_prompt if raw_op not in (
        "auto_keyframes",
        "auto_transitions",
        "auto_scene_cut",
        "apply_color_grade",
        "split_clip",
        "add_keyframe",
        "add_pip_overlay",
        "add_motion_graphic",
        "ripple_trim",
        "delete_clip",
    ) else "")).strip()

    # Delegate directly to PySceneDetect when auto_scene_cut is requested
    if raw_op == "auto_scene_cut" or ("切分" in nl_prompt and "镜头" in nl_prompt and not raw_op):
        return auto_cut_clip_with_scenedetect(
            project_id=pid,
            clip_id=p_dict.get("clip_id"),
            threshold=float(p_dict.get("threshold") or 27.0),
        )

    timeline = copy.deepcopy(proj["timeline"])
    track_map: dict[str, list[dict[str, Any]]] = {
        k: list(v) for k, v in timeline["track_map"].items()
    }
    applied_actions: list[str] = []

    known_ops = {
        "auto_keyframes",
        "auto_transitions",
        "apply_color_grade",
        "split_clip",
        "add_keyframe",
        "add_pip_overlay",
        "add_motion_graphic",
        "ripple_trim",
        "delete_clip",
    }

    if raw_op in known_ops:
        if raw_op == "auto_keyframes":
            applied_actions.append(_op_auto_keyframes(track_map, str(p_dict.get("preset_id") or "")))
        elif raw_op == "auto_transitions":
            applied_actions.append(_op_auto_transitions(track_map, str(p_dict.get("transition") or p_dict.get("type") or "")))
        elif raw_op == "apply_color_grade":
            preset = str(p_dict.get("preset") or p_dict.get("color_grade") or "cinema_teal_orange").strip().lower()
            if preset not in COLOR_GRADE_PRESETS:
                preset = _parse_color_grade_from_text(preset) or "cinema_teal_orange"
            timeline["color_grade_preset"] = preset
            applied_actions.append(f"apply_color_grade:{preset}")
        elif raw_op == "split_clip":
            applied_actions.append(_op_split_clip(track_map, p_dict))
        elif raw_op == "add_keyframe":
            applied_actions.append(_op_add_keyframe(track_map, p_dict))
        elif raw_op == "add_pip_overlay":
            applied_actions.append(_op_add_pip_overlay(track_map, timeline["aspect_ratio"], p_dict))
        elif raw_op == "add_motion_graphic":
            applied_actions.append(_op_add_motion_graphic(track_map, p_dict))
        elif raw_op == "ripple_trim":
            applied_actions.append(_op_ripple_trim(track_map, p_dict))
        elif raw_op == "delete_clip":
            cid = str(p_dict.get("clip_id") or "").strip()
            for tid in list(track_map.keys()):
                before = len(track_map[tid])
                track_map[tid] = [c for c in track_map[tid] if str(c.get("id")) != cid]
                if len(track_map[tid]) < before:
                    applied_actions.append(f"delete_clip({tid}:{cid})")
            if p_dict.get("ripple", True):
                applied_actions.append(_op_ripple_trim(track_map, {}))

    # Also evaluate natural-language prompt directives (allows compound instructions in one prompt!)
    combined_nl = f"{nl_prompt} {p_dict.get('prompt', '')}".strip()
    if combined_nl:
        if any(k in combined_nl for k in ("关键帧", "推镜", "推拉", "缩放", "弹性", "动效", "keyframe", "zoom")):
            if not any(a.startswith("auto_keyframes") for a in applied_actions):
                preset_hint = "spring_pop_in" if "弹" in combined_nl else ""
                applied_actions.append(_op_auto_keyframes(track_map, preset_hint))

        if any(k in combined_nl for k in ("转场", "溶解", "叠化", "左划", "上推", "transition", "dissolve", "fade")):
            if not any(a.startswith("auto_transitions") for a in applied_actions):
                tr_hint = _parse_transition_from_text(combined_nl)
                applied_actions.append(_op_auto_transitions(track_map, tr_hint))

        cg_hint = _parse_color_grade_from_text(combined_nl)
        if cg_hint and not any(a.startswith("apply_color_grade") for a in applied_actions):
            timeline["color_grade_preset"] = cg_hint
            applied_actions.append(f"apply_color_grade:{cg_hint}")

        if any(k in combined_nl for k in ("新闻条", "铭牌", "角标", "三连", "章节条", "lower")):
            if not any(a.startswith("add_motion_graphic") for a in applied_actions):
                tpl_id = "cta_triple_like_sticker" if "三连" in combined_nl else (
                    "data_callout_badge" if "角标" in combined_nl else "lower_third_news"
                )
                applied_actions.append(_op_add_motion_graphic(track_map, {"template_id": tpl_id}))

        if any(k in combined_nl for k in ("画中画", "图表", "pip")):
            if not any(a.startswith("add_pip_overlay") for a in applied_actions):
                applied_actions.append(_op_add_pip_overlay(track_map, timeline["aspect_ratio"], p_dict))

        if any(k in combined_nl for k in ("对齐", "波纹", "吸附", "紧缩", "ripple")):
            if not any(a.startswith("ripple_trim") for a in applied_actions):
                applied_actions.append(_op_ripple_trim(track_map, {}))

        if any(k in combined_nl for k in ("分割", "剪断", "split")) and not any(a.startswith("split_clip") for a in applied_actions):
            applied_actions.append(_op_split_clip(track_map, p_dict))

    # Default smart polish if an unrecognized free-form prompt was entered
    if not applied_actions:
        applied_actions.append(_op_auto_keyframes(track_map))
        applied_actions.append(_op_auto_transitions(track_map, "dissolve"))

    timeline["tracks"] = track_map
    norm_tl = normalize_timeline(
        timeline,
        project_id=pid,
        title=proj["title"],
        aspect_ratio=timeline["aspect_ratio"],
    )
    note = f"AI Copilot: {', '.join(applied_actions)}"
    updated = save_omnicut_timeline_revision(pid, norm_tl, change_note=note[:180])

    return {
        "ok": True,
        "project_id": pid,
        "operation": raw_op or "natural_language_copilot",
        "prompt": combined_nl,
        "applied_actions": applied_actions,
        "color_grade_preset": updated["color_grade_preset"],
        "version_no": updated["version_no"],
        "duration_sec": updated["duration_sec"],
        "stats": updated["stats"],
        "timeline": updated["timeline"],
        "project": updated,
    }
