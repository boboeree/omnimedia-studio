"""Multi-NLE Professional Project Interchange Bridge for OmniCut NLE Studio.

Directly integrates:
1. `GuanYixuan/pyJianYingDraft` (v0.3.1) -> JianYing Pro / CapCut `.zip` with native AE keyframes
2. `AcademySoftwareFoundation/OpenTimelineIO` (v0.18.1) -> Pixar/ASWF `.otio` timeline JSON
3. Final Cut Pro / DaVinci Resolve / Premiere / After Effects -> `.fcpxml` v1.9 XML
4. Kdenlive / Shotcut (MLT Framework) -> `.mlt` multi-track XML
5. LosslessCut (`mifi/lossless-cut`) -> `.llc` cut-segment EDL project
6. OpenCut (`OpenCut-app/OpenCut`) -> `.opencut.json` Web NLE project schema
"""

from __future__ import annotations

import json
import re
import shutil
import time
import uuid
import zipfile
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape as xml_escape

import opentimelineio as otio
import pyJianYingDraft as jy_draft

from packages.core.config import JIANYING_DIR
from packages.core.database import utc_now
from packages.core.media_probe import media_url_for
from packages.jianying_exporter.inspector import inspect_jianying_zip
from packages.jianying_exporter.schema_builder import DRAFT_PATH_PLACEHOLDER, portable_material_path

from .mlt_melt_component import compile_omnicut_to_mlt_xml, ensure_visual_clip_media
from .schema import build_canvas_spec, resolve_local_media_path, resolve_media_urls
from .storage import OMNICUT_EXPORTS_DIR, OMNICUT_STORAGE_DIR, get_omnicut_project, update_omnicut_outputs

INTERCHANGE_FORMATS: list[dict[str, str]] = [
    {
        "id": "jianying",
        "name": "剪映专业版 / CapCut 桌面版 (.zip 带原生关键帧)",
        "extension": ".zip",
        "engine": f"pyJianYingDraft {getattr(jy_draft, '__version__', '0.3.1')}",
        "target_apps": "剪映专业版 (JianYing Pro) · CapCut Desktop",
    },
    {
        "id": "otio",
        "name": "OpenTimelineIO 好莱坞工业标准 (.otio)",
        "extension": ".otio",
        "engine": f"OpenTimelineIO {otio.__version__} (Pixar/ASWF)",
        "target_apps": "Premiere Pro · After Effects · DaVinci Resolve · OpenRV",
    },
    {
        "id": "fcpxml",
        "name": "Final Cut / 达芬奇 / Premiere 通用时间线 (.fcpxml)",
        "extension": ".fcpxml",
        "engine": "FCPXML v1.9 Multi-Lane Compiler",
        "target_apps": "Final Cut Pro · DaVinci Resolve · Premiere Pro · AE",
    },
    {
        "id": "kdenlive_mlt",
        "name": "Kdenlive / Shotcut 开源桌面工程 (.mlt)",
        "extension": ".mlt",
        "engine": "MLT Framework XML Compiler",
        "target_apps": "Kdenlive · Shotcut · melt CLI",
    },
    {
        "id": "losslesscut",
        "name": "LosslessCut 无损粗剪分段工程 (.llc)",
        "extension": ".llc",
        "engine": "LosslessCut v2 EDL Schema",
        "target_apps": "LosslessCut Desktop (Electron)",
    },
    {
        "id": "opencut",
        "name": "OpenCut Web NLE 多轨时间轴 (.opencut.json)",
        "extension": ".opencut.json",
        "engine": "OpenCut Schema Bridge",
        "target_apps": "OpenCut Web / Desktop",
    },
]


def _safe_slug(text: str, fallback: str = "omnicut_project") -> str:
    cleaned = re.sub(r"[^\w\u4e00-\u9fff\-]+", "_", (text or "").strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return cleaned[:36] or fallback


def _attach_Segment_keyframes_to_jy(
    seg: jy_draft.VideoSegment,
    keyframes: list[dict[str, Any]],
    seg_dur_sec: float,
) -> int:
    """Attach OmniCut AE keyframes directly onto a `pyJianYingDraft.VideoSegment`."""
    prop_mapping = {
        "x": jy_draft.KeyframeProperty.position_x,
        "y": jy_draft.KeyframeProperty.position_y,
        "scale": jy_draft.KeyframeProperty.uniform_scale,
        "rotation": jy_draft.KeyframeProperty.rotation,
        "opacity": jy_draft.KeyframeProperty.alpha,
        "brightness": jy_draft.KeyframeProperty.brightness,
        "contrast": jy_draft.KeyframeProperty.contrast,
        "saturation": jy_draft.KeyframeProperty.saturation,
    }
    added = 0
    max_us = max(1000, int(round(seg_dur_sec * 1_000_000)) - 1000)
    seen: set[tuple[str, int]] = set()
    for kf in keyframes or []:
        if not isinstance(kf, dict):
            continue
        p_name = str(kf.get("property") or "")
        jy_prop = prop_mapping.get(p_name)
        if jy_prop is None:
            continue
        t_sec = max(0.0, float(kf.get("t", kf.get("time_sec", 0.0)) or 0.0))
        t_us = min(max_us, max(0, int(round(t_sec * 1_000_000))))
        if (p_name, t_us) in seen:
            continue
        seen.add((p_name, t_us))
        val = float(kf.get("value") if kf.get("value") is not None else 1.0)
        try:
            seg.add_keyframe(jy_prop, t_us, val)
            added += 1
        except Exception:
            continue
    return added


def _pack_non_overlapping_segments(clips: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Partition clips into non-overlapping lanes (required by `pyJianYingDraft` track validation)."""
    lanes: list[list[dict[str, Any]]] = []
    for cl in sorted(clips, key=lambda c: float(c.get("start_sec") or 0.0)):
        st = float(cl.get("start_sec") or 0.0)
        placed = False
        for lane in lanes:
            prev_end = float(lane[-1]["start_sec"]) + float(lane[-1]["duration_sec"])
            if st >= prev_end + 0.002:
                lane.append(cl)
                placed = True
                break
        if not placed:
            lanes.append([cl])
    return lanes


def export_omnicut_to_jianying(project_id: int) -> dict[str, Any]:
    """Export a 5-track `OmniCutProject` into a self-contained JianYing Pro `.zip` using `pyJianYingDraft`."""
    proj = get_omnicut_project(int(project_id))
    if proj is None:
        raise LookupError(f"omnicut_project #{project_id} not found")

    tl = proj["timeline"]
    ratio = str(tl.get("aspect_ratio") or "9:16")
    canvas_1080 = build_canvas_spec(aspect_ratio=ratio, resolution="1080p", fps=30.0)
    cw, ch = int(canvas_1080["width"]), int(canvas_1080["height"])
    fps_int = int(round(float(canvas_1080["fps"] or 30)))

    JIANYING_DIR.mkdir(parents=True, exist_ok=True)
    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    slug = _safe_slug(proj["title"])
    folder_name = f"jy_nle_p{int(project_id)}_{slug}_{ts_tag}"
    draft_dir = JIANYING_DIR / folder_name
    if draft_dir.exists():
        shutil.rmtree(draft_dir, ignore_errors=True)

    mat_videos = draft_dir / "materials" / "videos"
    mat_images = draft_dir / "materials" / "images"
    mat_audios = draft_dir / "materials" / "audios"
    for d in (mat_videos, mat_images, mat_audios):
        d.mkdir(parents=True, exist_ok=True)

    fallback_cards_dir = OMNICUT_STORAGE_DIR / "jy_cards" / f"p_{project_id}"
    fallback_cards_dir.mkdir(parents=True, exist_ok=True)

    sf = jy_draft.ScriptFile(cw, ch, fps_int, False)
    abs_to_rel_map: dict[str, str] = {}
    keyframes_exported = 0

    def _stage_file(src_path: str, subdir: str, prefix: str) -> tuple[str, str]:
        src = Path(src_path)
        ext = src.suffix.lower() or ".dat"
        dst_name = f"{prefix}_{src.stem[:24]}{ext}"
        dst_rel = f"materials/{subdir}/{dst_name}"
        dst_abs = draft_dir / dst_rel
        if not dst_abs.is_file():
            shutil.copy2(src, dst_abs)
        resolved_str = str(dst_abs.resolve())
        abs_to_rel_map[resolved_str] = dst_rel
        abs_to_rel_map[str(dst_abs)] = dst_rel
        return (resolved_str, dst_rel)

    track_map = tl["track_map"]

    # 1 & 2. V1 Main Visual Track & V2 Picture-in-Picture Track
    for track_code, is_pip in (("V1", False), ("V2", True)):
        clips = track_map.get(track_code) or []
        for lane_i, lane_clips in enumerate(_pack_non_overlapping_segments(clips)):
            t_ref = sf.append_track(
                jy_draft.TrackSpec(jy_draft.TrackType.video, f"{track_code}_{lane_i}")
            )
            for c_i, cl in enumerate(lane_clips):
                local_src = ensure_visual_clip_media(
                    cl, cw, ch, fallback_cards_dir, project_title=proj["title"]
                )
                is_img = local_src.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
                staged_abs, _ = _stage_file(
                    local_src,
                    "images" if is_img else "videos",
                    f"{track_code.lower()}_{lane_i}_{c_i:02d}",
                )
                v_mat = jy_draft.VideoMaterial(staged_abs, material_name=cl["title"][:32])

                st_s = max(0.0, float(cl["start_sec"]))
                dur_s = max(0.15, float(cl["duration_sec"]))
                in_s = max(0.0, float(cl.get("in_sec") or 0.0))
                spd = max(0.25, min(4.0, float(cl.get("speed") or 1.0)))

                mat_dur_s = max(0.2, float(v_mat.duration) / 1_000_000.0)
                if not is_img:
                    if in_s >= mat_dur_s - 0.15:
                        in_s = 0.0
                    needed_src_s = dur_s * spd
                    if in_s + needed_src_s > mat_dur_s:
                        # Extend declared material duration slightly or adjust speed so pyJianYingDraft accepts full clip span
                        v_mat.duration = int(round((in_s + needed_src_s + 0.1) * 1_000_000))

                tf = cl.get("transform") or {}
                clip_settings = jy_draft.ClipSettings(
                    alpha=max(0.0, min(1.0, float(tf.get("opacity", 1.0)))),
                    rotation=float(tf.get("rotation", 0.0)),
                    scale_x=max(0.05, float(tf.get("scale", 0.42 if is_pip else 1.0))),
                    scale_y=max(0.05, float(tf.get("scale", 0.42 if is_pip else 1.0))),
                    transform_x=float(tf.get("x", 0.0)),
                    transform_y=float(tf.get("y", 0.0)),
                )
                seg = jy_draft.VideoSegment(
                    v_mat,
                    jy_draft.trange(f"{st_s:.4f}s", f"{dur_s:.4f}s"),
                    source_timerange=jy_draft.trange(f"{in_s:.4f}s", f"{(dur_s * spd):.4f}s"),
                    speed=spd,
                    volume=0.0 if is_pip else 1.0,
                    clip_settings=clip_settings,
                )
                keyframes_exported += _attach_Segment_keyframes_to_jy(
                    seg, list(cl.get("keyframes") or []), dur_s
                )
                sf.add_segment(seg, t_ref)

    # 3 & 4. A1 Voiceover & A2 BGM/SFX Audio Tracks
    for track_code in ("A1", "A2"):
        clips = track_map.get(track_code) or []
        for lane_i, lane_clips in enumerate(_pack_non_overlapping_segments(clips)):
            valid_lane = [
                c
                for c in lane_clips
                if Path(resolve_local_media_path(c.get("media_path") or c.get("src")) or "").is_file()
            ]
            if not valid_lane:
                continue
            t_ref = sf.append_track(
                jy_draft.TrackSpec(jy_draft.TrackType.audio, f"{track_code}_{lane_i}")
            )
            for c_i, cl in enumerate(valid_lane):
                local_aud = resolve_local_media_path(cl.get("media_path") or cl.get("src"))
                staged_abs, _ = _stage_file(
                    local_aud,
                    "audios",
                    f"{track_code.lower()}_{lane_i}_{c_i:02d}",
                )
                a_mat = jy_draft.AudioMaterial(staged_abs, material_name=cl["title"][:32])
                st_s = max(0.0, float(cl["start_sec"]))
                dur_s = max(0.15, float(cl["duration_sec"]))
                in_s = max(0.0, float(cl.get("in_sec") or 0.0))
                mat_dur_s = max(0.2, float(a_mat.duration) / 1_000_000.0)
                if in_s >= mat_dur_s - 0.12:
                    in_s = 0.0
                if in_s + dur_s > mat_dur_s:
                    a_mat.duration = int(round((in_s + dur_s + 0.1) * 1_000_000))

                gain = max(0.0, min(2.0, float(cl.get("gain") if cl.get("gain") is not None else 1.0)))
                a_seg = jy_draft.AudioSegment(
                    a_mat,
                    jy_draft.trange(f"{st_s:.4f}s", f"{dur_s:.4f}s"),
                    source_timerange=jy_draft.trange(f"{in_s:.4f}s", f"{dur_s:.4f}s"),
                    volume=gain,
                )
                fi = float(cl.get("fade_in_sec") or 0.0)
                fo = float(cl.get("fade_out_sec") or 0.0)
                if (fi > 0.01 or fo > 0.01) and fi + fo < dur_s:
                    try:
                        a_seg.add_fade(f"{fi:.3f}s", f"{fo:.3f}s")
                    except Exception:
                        pass
                sf.add_segment(a_seg, t_ref)

    # 5. T1 Subtitles & FX Lower-Third Text Tracks
    t1_clips = [c for c in (track_map.get("T1") or []) if str(c.get("text") or "").strip()]
    for lane_i, lane_clips in enumerate(_pack_non_overlapping_segments(t1_clips)):
        t_ref = sf.append_track(
            jy_draft.TrackSpec(jy_draft.TrackType.text, f"T1_sub_{lane_i}")
        )
        for cl in lane_clips:
            st_s = max(0.0, float(cl["start_sec"]))
            dur_s = max(0.2, float(cl["duration_sec"]))
            y_pct = float(cl.get("y_pct") or 0.78)
            jy_y = round(1.0 - 2.0 * y_pct, 3)  # JianYing Y: +1 top, -1 bottom
            t_seg = jy_draft.TextSegment(
                str(cl["text"]),
                jy_draft.trange(f"{st_s:.4f}s", f"{dur_s:.4f}s"),
                style=jy_draft.TextStyle(size=7.0, bold=True, align=1),
                clip_settings=jy_draft.ClipSettings(transform_y=jy_y),
            )
            sf.add_segment(t_seg, t_ref)

    fx_clips = [c for c in (track_map.get("FX") or []) if str(c.get("headline") or c.get("title") or "").strip()]
    for lane_i, lane_clips in enumerate(_pack_non_overlapping_segments(fx_clips)):
        t_ref = sf.append_track(
            jy_draft.TrackSpec(jy_draft.TrackType.text, f"FX_lower_third_{lane_i}")
        )
        for cl in lane_clips:
            st_s = max(0.0, float(cl["start_sec"]))
            dur_s = max(0.3, float(cl["duration_sec"]))
            head = str(cl.get("headline") or cl.get("title") or "").strip()
            sub = str(cl.get("sub_text") or "").strip()
            label = f"[FX] {head}｜{sub}" if sub else f"[FX] {head}"
            y_pct = float(cl.get("y_pct") or 0.16)
            jy_y = round(1.0 - 2.0 * y_pct, 3)
            fx_seg = jy_draft.TextSegment(
                label,
                jy_draft.trange(f"{st_s:.4f}s", f"{dur_s:.4f}s"),
                style=jy_draft.TextStyle(size=6.2, bold=True, align=1),
                clip_settings=jy_draft.ClipSettings(transform_y=jy_y),
            )
            sf.add_segment(fx_seg, t_ref)

    # Serialize via `pyJianYingDraft` and rewrite local material paths to portable `##_draftpath_placeholder_..._##`
    draft_content = json.loads(sf.dumps())
    draft_content["id"] = str(draft_content.get("id") or str(uuid.uuid4()).upper())
    draft_content["name"] = proj["title"]
    draft_content["canvas_config"] = {"width": cw, "height": ch, "ratio": ratio}

    for group_key in ("videos", "audios"):
        for mat in (draft_content.get("materials") or {}).get(group_key) or []:
            if not isinstance(mat, dict):
                continue
            raw_p = str(mat.get("path") or "")
            rel = abs_to_rel_map.get(raw_p)
            if not rel and raw_p:
                try:
                    rel = Path(raw_p).resolve().relative_to(draft_dir.resolve()).as_posix()
                except Exception:
                    rel = f"materials/{group_key}/{Path(raw_p).name}"
            if rel:
                mat["relative_path"] = rel
                mat["path"] = portable_material_path(rel)

    mats_dict = draft_content.get("materials") or {}
    allowed_extra_ids = (
        {str(m.get("id")) for m in (mats_dict.get("speeds") or []) if isinstance(m, dict) and m.get("id")}
        | {str(m.get("id")) for m in (mats_dict.get("canvases") or []) if isinstance(m, dict) and m.get("id")}
        | {str(m.get("id")) for m in (mats_dict.get("audio_fades") or []) if isinstance(m, dict) and m.get("id")}
    )
    for tr_obj in draft_content.get("tracks") or []:
        if isinstance(tr_obj, dict):
            for seg_obj in tr_obj.get("segments") or []:
                if isinstance(seg_obj, dict) and isinstance(seg_obj.get("extra_material_refs"), list):
                    seg_obj["extra_material_refs"] = [
                        rid for rid in seg_obj["extra_material_refs"] if str(rid) in allowed_extra_ids
                    ]

    now_us = int(time.time() * 1_000_000)
    draft_meta_info = {
        "draft_id": draft_content["id"],
        "draft_name": proj["title"],
        "draft_fold_path": "",
        "draft_root_path": "",
        "draft_cover": "",
        "tm_draft_create": now_us,
        "tm_draft_modified": now_us,
        "tm_duration": int(draft_content.get("duration") or 0),
        "draft_materials": [{"type": 0, "value": []}],
    }

    (draft_dir / "draft_content.json").write_text(
        json.dumps(draft_content, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (draft_dir / "draft_meta_info.json").write_text(
        json.dumps(draft_meta_info, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (draft_dir / "README_导入剪映指南.txt").write_text(
        f"OmniCut NLE Studio -> 剪映专业版多轨关键帧草稿包\n"
        f"工程标题：{proj['title']}\n"
        f"画幅规格：{cw}x{ch} ({ratio})\n"
        f"生成引擎：pyJianYingDraft {getattr(jy_draft, '__version__', '0.3.1')}\n"
        f"关键帧数：{keyframes_exported} 个原生 AE 关键帧\n"
        f"使用方法：解压后将 `{folder_name}` 整个文件夹放入剪映草稿目录（com.lveditor.draft），或通过桌面端一键直装。\n",
        encoding="utf-8",
    )

    zip_path = JIANYING_DIR / f"{folder_name}.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for subdir in ("materials/videos", "materials/audios", "materials/images"):
            dp = draft_dir / subdir
            if not any(dp.iterdir()):
                zf.writestr(f"{folder_name}/{subdir}/", "")
        for fp in sorted(draft_dir.rglob("*")):
            if fp.is_file():
                rel = fp.relative_to(draft_dir).as_posix()
                zf.write(fp, arcname=f"{folder_name}/{rel}")

    inspection = inspect_jianying_zip(zip_path)
    updated_proj = update_omnicut_outputs(
        int(project_id),
        jianying_zip_path=str(zip_path.resolve()),
    )

    return {
        "ok": bool(inspection.get("valid", True)),
        "target_format": "jianying",
        "engine": f"pyJianYingDraft {getattr(jy_draft, '__version__', '0.3.1')}",
        "project_id": int(project_id),
        "draft_id": draft_content["id"],
        "draft_name": proj["title"],
        "folder_name": folder_name,
        "draft_dir": str(draft_dir.resolve()),
        "file_path": str(zip_path.resolve()),
        "zip_path": str(zip_path.resolve()),
        "zip_url": media_url_for(zip_path),
        "download_url": media_url_for(zip_path),
        "size_bytes": zip_path.stat().st_size,
        "tracks_count": len(draft_content.get("tracks") or []),
        "keyframes_exported": keyframes_exported,
        "duration_sec": round(float(draft_content.get("duration") or 0) / 1_000_000.0, 3),
        "inspection": inspection,
        "project": updated_proj,
    }


def _export_otio(proj: dict[str, Any], out_path: Path) -> dict[str, Any]:
    """Build Pixar / ASWF `OpenTimelineIO` `.otio` multi-track timeline JSON."""
    tl_data = proj["timeline"]
    fps = float((tl_data.get("canvas") or {}).get("fps") or 30.0)
    otio_tl = otio.schema.Timeline(
        name=proj["title"],
        metadata={
            "omnicut_project_id": proj["id"],
            "aspect_ratio": tl_data["aspect_ratio"],
            "canvas": tl_data["canvas"],
            "color_grade_preset": tl_data["color_grade_preset"],
            "exported_at": utc_now(),
        },
    )

    def _rt(sec: float) -> otio.opentime.RationalTime:
        return otio.opentime.RationalTime(round(float(sec) * fps, 3), fps)

    track_map = tl_data["track_map"]
    for track_code, kind in (
        ("V1", otio.schema.TrackKind.Video),
        ("V2", otio.schema.TrackKind.Video),
        ("FX", otio.schema.TrackKind.Video),
        ("T1", otio.schema.TrackKind.Video),
        ("A1", otio.schema.TrackKind.Audio),
        ("A2", otio.schema.TrackKind.Audio),
    ):
        clips = sorted(track_map.get(track_code) or [], key=lambda c: float(c["start_sec"]))
        if not clips:
            continue
        otio_track = otio.schema.Track(name=track_code, kind=kind)
        cursor_s = 0.0
        for cl in clips:
            st_s = float(cl["start_sec"])
            dur_s = max(0.1, float(cl["duration_sec"]))
            if st_s > cursor_s + 0.01:
                gap_range = otio.opentime.TimeRange(_rt(0.0), _rt(st_s - cursor_s))
                otio_track.append(otio.schema.Gap(source_range=gap_range))
            elif st_s < cursor_s:
                overlap = cursor_s - st_s
                if overlap >= dur_s - 0.05:
                    continue
                dur_s -= overlap
                st_s = cursor_s

            mp = resolve_local_media_path(cl.get("media_path") or cl.get("src"))
            if mp and Path(mp).is_file():
                ref = otio.schema.ExternalReference(target_url=Path(mp).resolve().as_uri())
            else:
                ref = otio.schema.GeneratorReference(
                    generator_kind=cl.get("clip_type") or track_code,
                    parameters={"text": cl.get("text") or cl.get("headline") or cl["title"]},
                )

            in_s = float(cl.get("in_sec") or 0.0)
            otio_clip = otio.schema.Clip(
                name=cl["title"][:48],
                media_reference=ref,
                source_range=otio.opentime.TimeRange(_rt(in_s), _rt(dur_s)),
                metadata={
                    "omnicut_clip_id": cl["id"],
                    "track_id": track_code,
                    "transform": cl.get("transform", {}),
                    "keyframes": cl.get("keyframes", []),
                    "transition_in": cl.get("transition_in", "none"),
                },
            )
            if float(cl.get("speed") or 1.0) != 1.0:
                otio_clip.effects.append(
                    otio.schema.LinearTimeWarp(time_scalar=float(cl["speed"]))
                )
            otio_track.append(otio_clip)
            cursor_s = st_s + dur_s

        otio_tl.tracks.append(otio_track)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    otio.adapters.write_to_file(otio_tl, str(out_path), adapter_name="otio_json")
    return {
        "tracks_exported": len(otio_tl.tracks),
        "otio_version": otio.__version__,
    }


def _sec_to_fcpxml_rational(sec: float, fps: int = 30) -> str:
    frames = max(0, int(round(float(sec) * fps)))
    if frames == 0:
        return "0s"
    frac = Fraction(frames, fps)
    return f"{frac.numerator}/{frac.denominator}s" if frac.denominator != 1 else f"{frac.numerator}s"


def _export_fcpxml(proj: dict[str, Any], out_path: Path) -> dict[str, Any]:
    """Compile a standards-compliant Final Cut Pro / DaVinci Resolve / Premiere `.fcpxml` v1.9 project."""
    tl = proj["timeline"]
    canvas = tl["canvas"]
    cw, ch = int(canvas["width"]), int(canvas["height"])
    fps = max(15, int(round(float(canvas.get("fps") or 30))))
    total_dur_r = _sec_to_fcpxml_rational(float(tl["duration_sec"]), fps)

    resources_xml: list[str] = [
        f'    <format id="r1" name="FFVideoFormat{cw}x{ch}p{fps}" frameDuration="1/{fps}s" width="{cw}" height="{ch}" colorSpace="1-1-1 (Rec. 709)"/>',
        '    <effect id="r_title" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>',
    ]
    asset_id_by_path: dict[str, str] = {}
    next_res_idx = 2

    def _register_asset(local_p: str, name: str, has_video: int, has_audio: int, dur_sec: float) -> str:
        nonlocal next_res_idx
        if local_p in asset_id_by_path:
            return asset_id_by_path[local_p]
        rid = f"r{next_res_idx}"
        next_res_idx += 1
        asset_id_by_path[local_p] = rid
        uri = Path(local_p).resolve().as_uri() if (local_p and Path(local_p).exists()) else f"file:///missing/{rid}"
        dur_r = _sec_to_fcpxml_rational(max(dur_sec, 300.0), fps)
        resources_xml.extend(
            [
                f'    <asset id="{rid}" name="{xml_escape(name[:40])}" start="0s" duration="{dur_r}" hasVideo="{has_video}" hasAudio="{has_audio}" format="r1">',
                f'      <media-rep kind="original-media" src="{xml_escape(uri)}"/>',
                "    </asset>",
            ]
        )
        return rid

    fallback_dir = OMNICUT_STORAGE_DIR / "fcpxml_cards" / f"p_{proj['id']}"
    track_map = tl["track_map"]

    # Attach V2 PiP, T1 Subtitles, A1 Voiceover, and A2 BGM as multi-lane elements anchored to spine
    attached_lanes_xml: list[str] = []

    for idx, pip in enumerate(track_map.get("V2") or []):
        mp = ensure_visual_clip_media(pip, cw, ch, fallback_dir, project_title=proj["title"])
        rid = _register_asset(mp, pip["title"], 1, 0, float(pip["duration_sec"]) + 10.0)
        off_r = _sec_to_fcpxml_rational(float(pip["start_sec"]), fps)
        dur_r = _sec_to_fcpxml_rational(float(pip["duration_sec"]), fps)
        sc = float((pip.get("transform") or {}).get("scale", 0.42))
        attached_lanes_xml.extend(
            [
                f'              <asset-clip name="{xml_escape(pip["title"])}" lane="2" ref="{rid}" offset="{off_r}" duration="{dur_r}" start="0s">',
                f'                <adjust-transform scale="{sc:.3f} {sc:.3f}"/>',
                "              </asset-clip>",
            ]
        )

    for idx, sub in enumerate(track_map.get("T1") or []):
        txt = str(sub.get("text") or "").strip()
        if not txt:
            continue
        off_r = _sec_to_fcpxml_rational(float(sub["start_sec"]), fps)
        dur_r = _sec_to_fcpxml_rational(float(sub["duration_sec"]), fps)
        attached_lanes_xml.extend(
            [
                f'              <title name="{xml_escape(txt[:24])}" lane="3" ref="r_title" offset="{off_r}" duration="{dur_r}" start="0s">',
                f'                <text><text-style ref="ts_{idx}">{xml_escape(txt)}</text-style></text>',
                f'                <text-style-def id="ts_{idx}"><text-style font="Noto Sans CJK SC" fontSize="42" fontColor="1 1 1 1" bold="1"/></text-style-def>',
                "              </title>",
            ]
        )

    for lane_no, track_code in ((-1, "A1"), (-2, "A2")):
        for aud in track_map.get(track_code) or []:
            ap = resolve_local_media_path(aud.get("media_path") or aud.get("src"))
            if not ap or not Path(ap).is_file():
                continue
            rid = _register_asset(ap, aud["title"], 0, 1, float(aud["duration_sec"]) + 10.0)
            off_r = _sec_to_fcpxml_rational(float(aud["start_sec"]), fps)
            dur_r = _sec_to_fcpxml_rational(float(aud["duration_sec"]), fps)
            st_r = _sec_to_fcpxml_rational(float(aud.get("in_sec") or 0.0), fps)
            attached_lanes_xml.append(
                f'              <asset-clip name="{xml_escape(aud["title"])}" lane="{lane_no}" ref="{rid}" offset="{off_r}" duration="{dur_r}" start="{st_r}" audioRole="dialogue"/>'
            )

    spine_xml: list[str] = []
    v1_clips = sorted(track_map.get("V1") or [], key=lambda c: float(c["start_sec"]))
    for idx, cl in enumerate(v1_clips):
        mp = ensure_visual_clip_media(cl, cw, ch, fallback_dir, project_title=proj["title"])
        rid = _register_asset(mp, cl["title"], 1, 0, float(cl["duration_sec"]) + 10.0)
        off_r = _sec_to_fcpxml_rational(float(cl["start_sec"]), fps)
        dur_r = _sec_to_fcpxml_rational(float(cl["duration_sec"]), fps)
        st_r = _sec_to_fcpxml_rational(float(cl.get("in_sec") or 0.0), fps)
        sc = float((cl.get("transform") or {}).get("scale", 1.0))
        spine_xml.append(
            f'            <asset-clip name="{xml_escape(cl["title"])}" ref="{rid}" offset="{off_r}" duration="{dur_r}" start="{st_r}">'
        )
        spine_xml.append(f'              <adjust-transform scale="{sc:.3f} {sc:.3f}"/>')
        if idx == 0 and attached_lanes_xml:
            spine_xml.extend(attached_lanes_xml)
        spine_xml.append("            </asset-clip>")

    doc = "\n".join(
        [
            '<?xml version="1.0" encoding="UTF-8"?>',
            "<!DOCTYPE fcpxml>",
            '<fcpxml version="1.9">',
            "  <resources>",
            *resources_xml,
            "  </resources>",
            "  <library>",
            f'    <event name="OmniCut Export">',
            f'      <project name="{xml_escape(proj["title"])}">',
            f'        <sequence format="r1" duration="{total_dur_r}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">',
            "          <spine>",
            *spine_xml,
            "          </spine>",
            "        </sequence>",
            "      </project>",
            "    </event>",
            "  </library>",
            "</fcpxml>",
            "",
        ]
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(doc, encoding="utf-8")
    return {"fcpxml_version": "1.9", "registered_assets": len(asset_id_by_path)}


def _export_losslesscut_llc(proj: dict[str, Any], out_path: Path) -> dict[str, Any]:
    """Export LosslessCut (`.llc` v2) cut-segment EDL project."""
    tl = proj["timeline"]
    v1_clips = tl["track_map"].get("V1") or []
    primary_media = proj.get("render_output_path") or (v1_clips[0].get("media_path") if v1_clips else "")
    cut_segments = [
        {
            "start": float(cl["start_sec"]),
            "end": float(cl["end_sec"]),
            "name": cl["title"],
            "tags": {
                "track": "V1",
                "transition": cl.get("transition_in", "none"),
                "keyframes": str(len(cl.get("keyframes") or [])),
            },
        }
        for cl in v1_clips
    ]
    payload = {
        "version": 2,
        "mediaFileName": Path(primary_media).name if primary_media else f"omnicut_p{proj['id']}.mp4",
        "cutSegments": cut_segments,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"cut_segments_count": len(cut_segments)}


def _export_opencut_json(proj: dict[str, Any], out_path: Path) -> dict[str, Any]:
    """Export OpenCut-compatible Web NLE multi-track JSON project bundle."""
    tl = proj["timeline"]
    payload = {
        "format": "opencut-project",
        "version": "1.0.0",
        "project": {
            "id": f"omnicut-{proj['id']}",
            "name": proj["title"],
            "fps": tl["canvas"]["fps"],
            "canvasSize": {"width": tl["canvas"]["width"], "height": tl["canvas"]["height"]},
            "backgroundColor": tl["canvas"]["bg_color"],
            "duration": tl["duration_sec"],
            "colorGradePreset": tl["color_grade_preset"],
        },
        "tracks": tl["tracks"],
        "exportedAt": utc_now(),
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"tracks_count": len(tl["tracks"])}


def export_nle_interchange(project_id: int, target_format: str = "otio") -> dict[str, Any]:
    """Export an `OmniCutProject` into any of 6 mature desktop/Web NLE interchange formats."""
    fmt = str(target_format or "otio").strip().lower()
    if fmt in ("jianying", "jianying_zip", "capcut"):
        return export_omnicut_to_jianying(int(project_id))

    proj = get_omnicut_project(int(project_id))
    if proj is None:
        raise LookupError(f"omnicut_project #{project_id} not found")

    OMNICUT_EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    slug = _safe_slug(proj["title"])
    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    if fmt in ("otio", "opentimelineio"):
        out_p = OMNICUT_EXPORTS_DIR / f"omnicut_p{proj['id']}_{slug}_{ts_tag}.otio"
        meta = _export_otio(proj, out_p)
        canonical_fmt = "otio"
        engine = f"OpenTimelineIO {otio.__version__}"
    elif fmt in ("fcpxml", "premiere", "davinci", "ae", "fcp"):
        out_p = OMNICUT_EXPORTS_DIR / f"omnicut_p{proj['id']}_{slug}_{ts_tag}.fcpxml"
        meta = _export_fcpxml(proj, out_p)
        canonical_fmt = "fcpxml"
        engine = "FCPXML v1.9 Multi-Lane Compiler"
    elif fmt in ("kdenlive_mlt", "mlt", "kdenlive", "shotcut"):
        out_p = OMNICUT_EXPORTS_DIR / f"omnicut_p{proj['id']}_{slug}_{ts_tag}.mlt"
        meta = compile_omnicut_to_mlt_xml(proj, out_p)
        canonical_fmt = "kdenlive_mlt"
        engine = f"MLT Framework {meta.get('mlt_version', '7.22.0')}"
    elif fmt in ("losslesscut", "llc"):
        out_p = OMNICUT_EXPORTS_DIR / f"omnicut_p{proj['id']}_{slug}_{ts_tag}.llc"
        meta = _export_losslesscut_llc(proj, out_p)
        canonical_fmt = "losslesscut"
        engine = "LosslessCut v2 EDL"
    elif fmt in ("opencut", "opencut_json"):
        out_p = OMNICUT_EXPORTS_DIR / f"omnicut_p{proj['id']}_{slug}_{ts_tag}.opencut.json"
        meta = _export_opencut_json(proj, out_p)
        canonical_fmt = "opencut"
        engine = "OpenCut Schema v1.0"
    else:
        raise ValueError(
            f"Unsupported interchange format {target_format!r}; supported: jianying, otio, fcpxml, kdenlive_mlt, losslesscut, opencut"
        )

    abs_p, m_url, s_url = resolve_media_urls(out_p)
    return {
        "ok": out_p.is_file() and out_p.stat().st_size > 0,
        "project_id": int(project_id),
        "target_format": canonical_fmt,
        "engine": engine,
        "file_name": out_p.name,
        "file_path": abs_p,
        "download_url": m_url,
        "media_url": m_url,
        "storage_url": s_url,
        "size_bytes": out_p.stat().st_size if out_p.is_file() else 0,
        "details": meta,
        "created_at": utc_now(),
    }
