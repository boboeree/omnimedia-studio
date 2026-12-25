"""Authentic JianYing Pro / CapCut Desktop draft_content.json & draft_meta_info.json schema builder.

Inspired by GuanYixuan/pyJianYingDraft & sun-guannan/CapCutAPI:
- Microsecond timebase (1 second = 1_000_000 us)
- Portable draft placeholder macro (##_draftpath_placeholder_..._##/materials/...)
- Multi-track NLE timeline: main video/photo track, voiceover audio track, ducked BGM audio track, and timed subtitle text track.
"""

from __future__ import annotations

import json
import time
import uuid
from typing import Any

SEC_TO_US: int = 1_000_000
PHOTO_DEFAULT_DURATION_US: int = 10_800_000_000  # 3h standard JianYing still-image source ceiling
DRAFT_PATH_PLACEHOLDER: str = "##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##"

CANVAS_PRESETS: dict[str, tuple[int, int]] = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "3:4": (1080, 1440),
    "4:3": (1440, 1080),
    "1:1": (1080, 1080),
}


def new_jy_id() -> str:
    """Generate an uppercase UUIDv4 string matching JianYing Pro desktop ID format."""
    return str(uuid.uuid4()).upper()


def sec_to_us(seconds: float | int) -> int:
    """Convert seconds to integer microseconds (1 sec = 1_000_000 us)."""
    return max(0, int(round(float(seconds) * SEC_TO_US)))


def us_to_sec(microseconds: int | float) -> float:
    """Convert integer microseconds back to floating-point seconds."""
    return round(float(microseconds) / SEC_TO_US, 6)


def portable_material_path(rel_path: str) -> str:
    """Wrap a draft-relative material path with JianYing Pro's portable root placeholder."""
    cleaned = rel_path.replace("\\", "/").lstrip("/")
    return f"{DRAFT_PATH_PLACEHOLDER}/{cleaned}"


def resolve_canvas_config(aspect_ratio: str = "9:16", width: int = 0, height: int = 0) -> dict[str, Any]:
    """Resolve JianYing canvas_config dict with width, height, and ratio."""
    ratio = (aspect_ratio or "9:16").strip()
    if ratio not in CANVAS_PRESETS:
        ratio = "16:9" if (width > height and width > 0) else "9:16"
    preset_w, preset_h = CANVAS_PRESETS.get(ratio, (1080, 1920))
    final_w = int(width) if int(width or 0) > 0 else preset_w
    final_h = int(height) if int(height or 0) > 0 else preset_h
    return {
        "width": final_w,
        "height": final_h,
        "ratio": ratio,
    }


def _default_clip_transform(y_offset: float = 0.0, scale: float = 1.0) -> dict[str, Any]:
    return {
        "alpha": 1.0,
        "flip": {"horizontal": False, "vertical": False},
        "rotation": 0.0,
        "scale": {"x": float(scale), "y": float(scale)},
        "transform": {"x": 0.0, "y": float(y_offset)},
    }


def _build_speed_material(speed: float = 1.0) -> dict[str, Any]:
    return {
        "id": new_jy_id(),
        "type": "speed",
        "mode": 0,
        "speed": float(speed),
        "curve_speed": None,
    }


def _build_canvas_material(color: str = "#15181E") -> dict[str, Any]:
    return {
        "id": new_jy_id(),
        "type": "canvas_color",
        "album_image": "",
        "blur": 0.0,
        "color": color,
        "image": "",
        "image_id": "",
        "image_name": "",
        "source_platform": 0,
    }


def _build_audio_fade_material(fade_in_sec: float = 0.6, fade_out_sec: float = 1.0) -> dict[str, Any]:
    return {
        "id": new_jy_id(),
        "type": "audio_fade",
        "fade_in_duration": sec_to_us(fade_in_sec),
        "fade_out_duration": sec_to_us(fade_out_sec),
        "fade_type": 0,
    }


def _build_subtitle_text_material(
    text: str,
    font_size: float = 7.0,
    text_color_rgb: tuple[float, float, float] = (1.0, 1.0, 1.0),
    stroke_color_rgb: tuple[float, float, float] = (0.08, 0.09, 0.12),
) -> dict[str, Any]:
    clean_text = (text or "").strip() or " "
    content_obj = {
        "text": clean_text,
        "styles": [
            {
                "fill": {
                    "alpha": 1.0,
                    "content": {
                        "render_type": "solid",
                        "solid": {"alpha": 1.0, "color": list(text_color_rgb)},
                    },
                },
                "range": [0, len(clean_text)],
                "size": float(font_size),
                "bold": True,
                "italic": False,
                "underline": False,
                "strokes": [
                    {
                        "alpha": 1.0,
                        "width": 0.08,
                        "content": {
                            "render_type": "solid",
                            "solid": {"alpha": 1.0, "color": list(stroke_color_rgb)},
                        },
                    }
                ],
            }
        ],
    }
    return {
        "id": new_jy_id(),
        "type": "subtitle",
        "name": clean_text[:32],
        "recognize_text": clean_text,
        "content": json.dumps(content_obj, ensure_ascii=False),
        "alignment": 1,
        "background_alpha": 0.55,
        "background_color": "#15181E",
        "background_fill": "",
        "background_height": 0.14,
        "background_horizontal_offset": 0.0,
        "background_round_radius": 0.25,
        "background_style": 0,
        "background_vertical_offset": 0.0,
        "background_width": 0.14,
        "bold_width": 0.0,
        "border_alpha": 1.0,
        "border_color": "#15181E",
        "border_width": 0.08,
        "check_flag": 7,
        "combo_info": {"text_templates": []},
        "fixed_height": -1.0,
        "fixed_width": -1.0,
        "font_category_id": "",
        "font_category_name": "",
        "font_id": "",
        "font_name": "",
        "font_path": "",
        "font_resource_id": "",
        "font_size": float(font_size),
        "font_source_platform": 0,
        "font_team_id": "",
        "font_title": "系统默认",
        "font_url": "",
        "fonts": [],
        "force_apply_line_max_width": False,
        "global_alpha": 1.0,
        "group_id": "",
        "has_shadow": True,
        "initial_scale": 1.0,
        "is_rich_text": True,
        "italic_degree": 0,
        "ktv_color": "",
        "language": "zh-hans",
        "layer_weight": 1,
        "letter_spacing": 0.0,
        "line_feed": 1,
        "line_max_width": 0.82,
        "line_spacing": 0.02,
        "Shadow_alpha": 0.6,
        "shadow_angle": -45.0,
        "shadow_color": "#000000",
        "shadow_distance": 4.0,
        "shadow_point": {"x": 0.6, "y": -0.6},
        "shadow_smoothing": 0.45,
        "sub_type": 0,
        "text_alpha": 1.0,
        "text_color": "#FFFFFF",
        "text_curve": None,
        "text_preset_resource_id": "",
        "text_size": 30,
        "text_to_audio_ids": [],
        "tts_auto_update": False,
        "typesetting": 0,
        "underline": False,
        "underline_offset": 0.22,
        "underline_width": 0.05,
        "use_effect_default_color": True,
        "words": {"end_time": [], "start_time": [], "text": []},
    }


def _build_segment(
    material_id: str,
    target_start_us: int,
    target_duration_us: int,
    source_start_us: int = 0,
    source_duration_us: int | None = None,
    volume: float = 1.0,
    speed: float = 1.0,
    extra_refs: list[str] | None = None,
    clip: dict[str, Any] | None = None,
    render_index: int = 0,
) -> dict[str, Any]:
    src_dur = target_duration_us if source_duration_us is None else max(1, int(source_duration_us))
    return {
        "id": new_jy_id(),
        "material_id": material_id,
        "target_timerange": {
            "start": max(0, int(target_start_us)),
            "duration": max(1, int(target_duration_us)),
        },
        "source_timerange": {
            "start": max(0, int(source_start_us)),
            "duration": src_dur,
        },
        "speed": float(speed),
        "volume": round(max(0.0, min(2.0, float(volume))), 4),
        "extra_material_refs": list(extra_refs or []),
        "clip": clip if clip is not None else _default_clip_transform(),
        "hdr_settings": {"intensity": 1.0, "mode": 1, "nits": 1000},
        "enable_adjust": True,
        "enable_color_correct_adjust": False,
        "enable_color_curves": True,
        "enable_color_match_adjust": False,
        "enable_color_wheels": True,
        "enable_lut": True,
        "enable_smart_color_adjust": False,
        "cartoon": False,
        "common_keyframes": [],
        "keyframe_refs": [],
        "intensifies_audio": False,
        "is_placeholder": False,
        "is_tone_modify": False,
        "reverse": False,
        "responsive_layout": {
            "enable": False,
            "horizontal_pos_layout": 0,
            "size_layout": 0,
            "target_follow": "",
            "vertical_pos_layout": 0,
        },
        "render_index": int(render_index),
        "track_attribute": 0,
        "track_render_index": 0,
        "uniform_scale": {"on": True, "value": 1.0},
        "visible": True,
    }


def build_jianying_draft_json(
    draft_name: str,
    visual_items: list[dict[str, Any]],
    voiceover_items: list[dict[str, Any]] | None = None,
    bgm_items: list[dict[str, Any]] | None = None,
    subtitle_cues: list[dict[str, Any]] | None = None,
    aspect_ratio: str = "9:16",
    width: int = 0,
    height: int = 0,
    fps: float = 30.0,
    cover_rel_path: str = "",
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Build authentic JianYing Pro (draft_content_dict, draft_meta_info_dict)."""
    draft_id = new_jy_id()
    now_us = int(time.time() * SEC_TO_US)
    canvas_cfg = resolve_canvas_config(aspect_ratio=aspect_ratio, width=width, height=height)
    cw, ch = int(canvas_cfg["width"]), int(canvas_cfg["height"])

    videos_mat: list[dict[str, Any]] = []
    audios_mat: list[dict[str, Any]] = []
    texts_mat: list[dict[str, Any]] = []
    speeds_mat: list[dict[str, Any]] = []
    canvases_mat: list[dict[str, Any]] = []
    audio_fades_mat: list[dict[str, Any]] = []
    meta_material_entries: list[dict[str, Any]] = []

    tracks: list[dict[str, Any]] = []
    max_end_us = 0

    # 1. Main Video Track (B-Roll video clips or generated scene cards)
    video_segments: list[dict[str, Any]] = []
    v_cursor_us = 0
    for idx, item in enumerate(visual_items):
        rel_path = str(item.get("rel_path") or f"materials/images/card_{idx:02d}.png").replace("\\", "/").lstrip("/")
        m_type = str(item.get("material_type") or ("photo" if rel_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp")) else "video"))
        dur_us = max(100_000, sec_to_us(float(item.get("duration_sec") or 3.0)))
        start_us = sec_to_us(float(item["start_sec"])) if "start_sec" in item and item["start_sec"] is not None else v_cursor_us
        src_dur_us = PHOTO_DEFAULT_DURATION_US if m_type == "photo" else max(dur_us, sec_to_us(float(item.get("source_duration_sec") or item.get("duration_sec") or 3.0)))
        src_start_us = 0 if m_type == "photo" else sec_to_us(float(item.get("source_start_sec") or 0.0))

        mat_id = new_jy_id()
        mat_name = str(item.get("name") or rel_path.rsplit("/", 1)[-1])
        item_w = int(item.get("width") or cw)
        item_h = int(item.get("height") or ch)
        port_path = portable_material_path(rel_path)

        videos_mat.append(
            {
                "id": mat_id,
                "type": m_type,
                "path": port_path,
                "relative_path": rel_path,
                "material_name": mat_name,
                "category_id": "",
                "category_name": "local",
                "check_flag": 63487,
                "crop": {
                    "lower_left_x": 0.0,
                    "lower_left_y": 1.0,
                    "lower_right_x": 1.0,
                    "lower_right_y": 1.0,
                    "upper_left_x": 0.0,
                    "upper_left_y": 0.0,
                    "upper_right_x": 1.0,
                    "upper_right_y": 0.0,
                },
                "crop_ratio": "free",
                "crop_scale": 1.0,
                "duration": src_dur_us,
                "extra_type_option": 0,
                "formula_id": "",
                "freeze": None,
                "has_audio": bool(item.get("has_audio", False)),
                "height": item_h,
                "width": item_w,
                "intensifies_audio_path": "",
                "intensifies_path": "",
                "is_ai_generate_content": False,
                "is_unified_beauty_mode": False,
                "local_id": "",
                "local_material_id": "",
                "material_id": "",
                "material_url": "",
                "matting": {"flag": 0, "has_use_quick_brush": False, "has_use_quick_eraser": False, "interactiveTime": [], "path": "", "strokes": []},
                "media_path": "",
                "object_locked": None,
                "origin_material_id": "",
                "picture_from": "none",
                "picture_set_category_id": "",
                "picture_set_category_name": "",
                "request_id": "",
                "reverse_intensifies_path": "",
                "reverse_path": "",
                "smart_motion": None,
                "source": 0,
                "source_platform": 0,
                "stable": {"matrix_path": "", "stable_level": 0, "time_range": {"duration": 0, "start": 0}},
                "team_id": "",
                "video_algorithm": {"algorithms": [], "deflicker": None, "motion_blur_config": None, "noise_reduction": None, "path": "", "quality_enhance": None, "time_range": None},
            }
        )

        meta_material_entries.append(
            {
                "id": mat_id,
                "create_time": int(now_us // SEC_TO_US),
                "duration": dur_us if m_type == "photo" else src_dur_us,
                "extra_info": mat_name,
                "file_Path": port_path,
                "relative_path": rel_path,
                "height": item_h,
                "width": item_w,
                "import_time": int(now_us // SEC_TO_US),
                "import_time_ms": int(now_us // 1000),
                "item_source": 1,
                "md5": "",
                "metetype": m_type,
                "roughcut_time_range": {"duration": dur_us, "start": 0},
                "sub_time_range": {"duration": -1, "start": -1},
                "type": 0,
            }
        )

        spd = _build_speed_material(float(item.get("speed") or 1.0))
        cnv = _build_canvas_material("#15181E")
        speeds_mat.append(spd)
        canvases_mat.append(cnv)

        seg = _build_segment(
            material_id=mat_id,
            target_start_us=start_us,
            target_duration_us=dur_us,
            source_start_us=src_start_us,
            source_duration_us=dur_us,
            volume=float(item.get("volume", 0.0)),
            speed=spd["speed"],
            extra_refs=[spd["id"], cnv["id"]],
            render_index=idx,
        )
        video_segments.append(seg)
        v_cursor_us = max(v_cursor_us, start_us + dur_us)
        max_end_us = max(max_end_us, start_us + dur_us)

    tracks.append(
        {
            "id": new_jy_id(),
            "type": "video",
            "name": "main_video",
            "attribute": 0,
            "flag": 0,
            "is_default_name": False,
            "segments": video_segments,
        }
    )

    # 2. Voiceover Audio Track
    vo_segments: list[dict[str, Any]] = []
    vo_cursor_us = 0
    for idx, vo in enumerate(voiceover_items or []):
        rel_path = str(vo.get("rel_path") or f"materials/audios/voiceover_{idx:02d}.mp3").replace("\\", "/").lstrip("/")
        dur_us = max(100_000, sec_to_us(float(vo.get("duration_sec") or 1.0)))
        start_us = sec_to_us(float(vo["start_sec"])) if "start_sec" in vo and vo["start_sec"] is not None else vo_cursor_us
        src_dur_us = max(dur_us, sec_to_us(float(vo.get("source_duration_sec") or vo.get("duration_sec") or 1.0)))
        mat_id = new_jy_id()
        mat_name = str(vo.get("name") or rel_path.rsplit("/", 1)[-1])
        port_path = portable_material_path(rel_path)

        audios_mat.append(
            {
                "id": mat_id,
                "type": "extract_music",
                "name": mat_name,
                "path": port_path,
                "relative_path": rel_path,
                "duration": src_dur_us,
                "app_id": 0,
                "category_id": "",
                "category_name": "local",
                "check_flag": 1,
                "effect_id": "",
                "formula_id": "",
                "intensifies_path": "",
                "local_material_id": mat_id,
                "music_id": "",
                "resource_id": "",
                "source_platform": 0,
                "team_id": "",
                "text_id": "",
                "tone_category_id": "",
                "tone_category_name": "",
                "tone_effect_id": "",
                "tone_effect_name": "",
                "tone_platform": "",
                "tone_second_category_id": "",
                "tone_second_category_name": "",
                "tone_speaker": "",
                "tone_type": "",
                "video_id": "",
                "wave_points": [],
            }
        )

        meta_material_entries.append(
            {
                "id": mat_id,
                "create_time": int(now_us // SEC_TO_US),
                "duration": src_dur_us,
                "extra_info": mat_name,
                "file_Path": port_path,
                "relative_path": rel_path,
                "height": 0,
                "width": 0,
                "import_time": int(now_us // SEC_TO_US),
                "import_time_ms": int(now_us // 1000),
                "item_source": 1,
                "md5": "",
                "metetype": "music",
                "roughcut_time_range": {"duration": dur_us, "start": 0},
                "sub_time_range": {"duration": -1, "start": -1},
                "type": 0,
            }
        )

        spd = _build_speed_material(float(vo.get("speed") or 1.0))
        speeds_mat.append(spd)
        seg = _build_segment(
            material_id=mat_id,
            target_start_us=start_us,
            target_duration_us=dur_us,
            source_start_us=0,
            source_duration_us=dur_us,
            volume=float(vo.get("volume", 1.0)),
            speed=spd["speed"],
            extra_refs=[spd["id"]],
            clip=None,
            render_index=idx,
        )
        seg["clip"] = None
        vo_segments.append(seg)
        vo_cursor_us = max(vo_cursor_us, start_us + dur_us)
        max_end_us = max(max_end_us, start_us + dur_us)

    if vo_segments:
        tracks.append(
            {
                "id": new_jy_id(),
                "type": "audio",
                "name": "voiceover",
                "attribute": 0,
                "flag": 0,
                "is_default_name": False,
                "segments": vo_segments,
            }
        )

    # 3. BGM Audio Track (ducked background music level, e.g. 0.22)
    bgm_segments: list[dict[str, Any]] = []
    for idx, bgm in enumerate(bgm_items or []):
        rel_path = str(bgm.get("rel_path") or f"materials/audios/bgm_{idx:02d}.wav").replace("\\", "/").lstrip("/")
        fallback_dur_sec = us_to_sec(max_end_us) if max_end_us > 0 else 5.0
        dur_us = max(100_000, sec_to_us(float(bgm.get("duration_sec") or fallback_dur_sec)))
        start_us = sec_to_us(float(bgm.get("start_sec") or 0.0))
        src_dur_us = max(dur_us, sec_to_us(float(bgm.get("source_duration_sec") or bgm.get("duration_sec") or fallback_dur_sec)))
        mat_id = new_jy_id()
        mat_name = str(bgm.get("name") or rel_path.rsplit("/", 1)[-1])
        port_path = portable_material_path(rel_path)

        audios_mat.append(
            {
                "id": mat_id,
                "type": "music",
                "name": mat_name,
                "path": port_path,
                "relative_path": rel_path,
                "duration": src_dur_us,
                "app_id": 0,
                "category_id": "",
                "category_name": "local",
                "check_flag": 1,
                "local_material_id": mat_id,
                "music_id": "",
                "source_platform": 0,
                "wave_points": [],
            }
        )

        meta_material_entries.append(
            {
                "id": mat_id,
                "create_time": int(now_us // SEC_TO_US),
                "duration": src_dur_us,
                "extra_info": mat_name,
                "file_Path": port_path,
                "relative_path": rel_path,
                "height": 0,
                "width": 0,
                "import_time": int(now_us // SEC_TO_US),
                "import_time_ms": int(now_us // 1000),
                "item_source": 1,
                "md5": "",
                "metetype": "music",
                "roughcut_time_range": {"duration": dur_us, "start": 0},
                "sub_time_range": {"duration": -1, "start": -1},
                "type": 0,
            }
        )

        spd = _build_speed_material(1.0)
        fade = _build_audio_fade_material(
            fade_in_sec=float(bgm.get("fade_in_sec", 0.8)),
            fade_out_sec=float(bgm.get("fade_out_sec", 1.2)),
        )
        speeds_mat.append(spd)
        audio_fades_mat.append(fade)

        seg = _build_segment(
            material_id=mat_id,
            target_start_us=start_us,
            target_duration_us=dur_us,
            source_start_us=0,
            source_duration_us=dur_us,
            volume=float(bgm.get("volume", 0.22)),
            speed=1.0,
            extra_refs=[spd["id"], fade["id"]],
            clip=None,
            render_index=idx,
        )
        seg["clip"] = None
        bgm_segments.append(seg)
        max_end_us = max(max_end_us, start_us + dur_us)

    if bgm_segments:
        tracks.append(
            {
                "id": new_jy_id(),
                "type": "audio",
                "name": "bgm",
                "attribute": 0,
                "flag": 0,
                "is_default_name": False,
                "segments": bgm_segments,
            }
        )

    # 4. Timed Subtitle Text Track
    text_segments: list[dict[str, Any]] = []
    sub_y = -0.76 if cw > ch else -0.68
    for idx, cue in enumerate(subtitle_cues or []):
        cue_text = str(cue.get("text") or "").strip()
        if not cue_text:
            continue
        speaker = str(cue.get("speaker") or "").strip()
        if speaker and not cue_text.startswith(("[", "【", f"{speaker}:", f"{speaker}：")):
            cue_text = f"[{speaker}] {cue_text}"
        sub_line = str(cue.get("sub_text") or "").strip()
        full_text = f"{cue_text}\n{sub_line}" if sub_line else cue_text

        start_sec = float(cue.get("start_sec") or 0.0)
        end_sec = float(cue.get("end_sec") or (start_sec + float(cue.get("duration_sec") or 1.5)))
        start_us = sec_to_us(start_sec)
        dur_us = max(120_000, sec_to_us(max(0.12, end_sec - start_sec)))

        txt_mat = _build_subtitle_text_material(
            text=full_text,
            font_size=float(cue.get("font_size") or (6.5 if cw > ch else 7.5)),
        )
        texts_mat.append(txt_mat)

        seg = _build_segment(
            material_id=txt_mat["id"],
            target_start_us=start_us,
            target_duration_us=dur_us,
            source_start_us=0,
            source_duration_us=dur_us,
            volume=1.0,
            speed=1.0,
            extra_refs=[],
            clip=_default_clip_transform(y_offset=sub_y, scale=1.0),
            render_index=14000 + idx,
        )
        text_segments.append(seg)
        max_end_us = max(max_end_us, start_us + dur_us)

    if text_segments:
        tracks.append(
            {
                "id": new_jy_id(),
                "type": "text",
                "name": "subtitles",
                "attribute": 0,
                "flag": 0,
                "is_default_name": False,
                "segments": text_segments,
            }
        )

    draft_content: dict[str, Any] = {
        "id": draft_id,
        "name": draft_name,
        "version": 360000,
        "new_version": "110.0.0",
        "fps": float(fps),
        "duration": max_end_us,
        "color_space": 0,
        "render_index_track_mode_on": True,
        "free_render_index_mode_on": False,
        "canvas_config": canvas_cfg,
        "platform": {
            "app_id": 3704,
            "app_source": "lv",
            "app_version": "5.9.0",
            "device_id": "omnimedia-studio-exporter",
            "hard_disk_id": "",
            "mac_address": "",
            "os": "mac",
            "os_version": "14.5",
        },
        "last_modified_platform": {
            "app_id": 3704,
            "app_source": "lv",
            "app_version": "5.9.0",
            "os": "mac",
        },
        "config": {
            "adjust_max_index": 1,
            "attachment_info": [],
            "combination_max_index": 1,
            "export_range": None,
            "extract_audio_last_index": 1,
            "lyrics_recognition_id": "",
            "lyrics_sync": True,
            "lyrics_taskinfo": [],
            "maintrack_adsorb": True,
            "material_save_mode": 0,
            "multi_language_current": "none",
            "multi_language_list": [],
            "multi_language_main": "none",
            "multi_language_mode": "none",
            "original_sound_last_index": 1,
            "record_audio_last_index": 1,
            "sticker_max_index": 1,
            "subtitle_keywords_config": None,
            "subtitle_recognition_id": "",
            "subtitle_sync": True,
            "subtitle_taskinfo": [],
            "system_font_list": [],
            "video_mute": False,
            "zoom_info_params": None,
        },
        "keyframes": {
            "adjusts": [],
            "audios": [],
            "effects": [],
            "filters": [],
            "handwrites": [],
            "stickers": [],
            "texts": [],
            "videos": [],
        },
        "materials": {
            "ai_translates": [],
            "audio_balances": [],
            "audio_effects": [],
            "audio_fades": audio_fades_mat,
            "audio_track_indexes": [],
            "audios": audios_mat,
            "beats": [],
            "canvases": canvases_mat,
            "chromas": [],
            "color_curves": [],
            "digital_humans": [],
            "drafts": [],
            "effects": [],
            "flowers": [],
            "green_screens": [],
            "handwrites": [],
            "hsl": [],
            "images": [],
            "log_color_wheels": [],
            "loudnesses": [],
            "manual_deformations": [],
            "masks": [],
            "material_animations": [],
            "material_colors": [],
            "multi_language_refs": [],
            "placeholders": [],
            "plugin_effects": [],
            "primary_color_wheels": [],
            "realtime_denoises": [],
            "shapes": [],
            "smart_crops": [],
            "smart_relights": [],
            "sound_channel_mappings": [],
            "speeds": speeds_mat,
            "stickers": [],
            "tail_leaders": [],
            "text_templates": [],
            "texts": texts_mat,
            "time_marks": [],
            "transitions": [],
            "video_effects": [],
            "video_trackings": [],
            "videos": videos_mat,
            "vocal_beautifys": [],
            "vocal_separations": [],
        },
        "mutable_config": None,
        "retouch_cover": None,
        "smart_ads_info": None,
        " tracks_count": len(tracks),
        "tracks": tracks,
    }
    # Remove accidental leading-space helper key if present and keep clean canonical keys
    draft_content.pop(" tracks_count", None)

    draft_meta_info: dict[str, Any] = {
        "cloud_package_completed_time": "",
        "draft_cloud_capcut_purchase_info": "",
        "draft_cloud_last_action_download": False,
        "draft_cloud_materials": [],
        "draft_cloud_purchase_info": "",
        "draft_cloud_template_id": "",
        "draft_cloud_tutorial_info": "",
        "draft_cloud_videocut_purchase_info": "",
        "draft_cover": cover_rel_path or "draft_cover.png",
        "draft_deeplink_url": "",
        "draft_enterprise_info": {
            "draft_enterprise_extra": "",
            "draft_enterprise_id": "",
            "draft_enterprise_name": "",
            "enterprise_material": [],
        },
        "draft_fold_path": "",
        "draft_id": draft_id,
        "draft_is_ai_packaging_used": False,
        "draft_is_ai_shorts": False,
        "draft_is_ai_translate": False,
        "draft_is_article_video_draft": False,
        "draft_is_from_deeplink": "false",
        "draft_is_invisible": False,
        "draft_materials": [
            {"type": 0, "value": meta_material_entries},
            {"type": 1, "value": []},
            {"type": 2, "value": []},
            {"type": 3, "value": []},
            {"type": 6, "value": []},
            {"type": 7, "value": []},
            {"type": 8, "value": []},
        ],
        "draft_materials_copied_info": [],
        "draft_name": draft_name,
        "draft_new_version": "",
        "draft_need_rename_folder": False,
        "draft_removable_storage_device": "",
        "draft_root_path": "",
        "draft_segment_extra_info": [],
        "draft_timeline_materials_size_": 0,
        "draft_type": "",
        "tm_draft_cloud_completed": "",
        "tm_draft_cloud_modified": 0,
        "tm_draft_create": now_us,
        "tm_draft_modified": now_us,
        "tm_draft_removed": 0,
        "tm_duration": max_end_us,
    }
    return draft_content, draft_meta_info
