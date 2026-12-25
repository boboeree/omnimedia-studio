"""Validator and inspector for JianYing Pro / CapCut Desktop draft JSONs and .zip archives."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path
from typing import Any

from packages.core.media_probe import media_url_for

from .schema_builder import DRAFT_PATH_PLACEHOLDER, us_to_sec


def _extract_rel_path(mat: dict[str, Any]) -> str:
    rel = str(mat.get("relative_path") or "").strip()
    if rel:
        return rel.replace("\\", "/").lstrip("/")
    raw = str(mat.get("path") or "").replace("\\", "/")
    if DRAFT_PATH_PLACEHOLDER in raw:
        return raw.split(DRAFT_PATH_PLACEHOLDER, 1)[1].lstrip("/")
    if "materials/" in raw:
        return "materials/" + raw.split("materials/", 1)[1].lstrip("/")
    return raw.lstrip("/")


def inspect_draft_content(
    draft_content: dict[str, Any],
    draft_dir: str | Path | None = None,
    zip_file_sizes: dict[str, int] | None = None,
    zip_prefix: str = "",
) -> dict[str, Any]:
    """Validate generated draft_content.json structure, microsecond timeline, materials integrity, and cues."""
    errors: list[str] = []
    warnings: list[str] = []

    if not isinstance(draft_content, dict):
        return {
            "valid": False,
            "errors": ["draft_content is not a JSON object"],
            "warnings": [],
            "tracks_count": 0,
            "total_duration_us": 0,
            "duration_sec": 0.0,
            "materials_integrity": False,
            "subtitle_cue_count": 0,
        }

    for req_key in ("id", "canvas_config", "duration", "fps", "materials", "tracks"):
        if req_key not in draft_content:
            errors.append(f"Missing top-level field: {req_key}")

    canvas = draft_content.get("canvas_config") if isinstance(draft_content.get("canvas_config"), dict) else {}
    cw = int(canvas.get("width") or 0)
    ch = int(canvas.get("height") or 0)
    if cw <= 0 or ch <= 0:
        errors.append(f"Invalid canvas_config dimensions: {cw}x{ch}")

    materials = draft_content.get("materials") if isinstance(draft_content.get("materials"), dict) else {}
    videos = materials.get("videos") if isinstance(materials.get("videos"), list) else []
    audios = materials.get("audios") if isinstance(materials.get("audios"), list) else []
    texts = materials.get("texts") if isinstance(materials.get("texts"), list) else []
    speeds = materials.get("speeds") if isinstance(materials.get("speeds"), list) else []
    canvases = materials.get("canvases") if isinstance(materials.get("canvases"), list) else []
    fades = materials.get("audio_fades") if isinstance(materials.get("audio_fades"), list) else []

    video_ids = {str(m.get("id")) for m in videos if isinstance(m, dict) and m.get("id")}
    audio_ids = {str(m.get("id")) for m in audios if isinstance(m, dict) and m.get("id")}
    text_ids = {str(m.get("id")) for m in texts if isinstance(m, dict) and m.get("id")}
    extra_ids = (
        {str(m.get("id")) for m in speeds if isinstance(m, dict) and m.get("id")}
        | {str(m.get("id")) for m in canvases if isinstance(m, dict) and m.get("id")}
        | {str(m.get("id")) for m in fades if isinstance(m, dict) and m.get("id")}
    )

    # Validate subtitle rich-text JSON payloads
    for idx, t_mat in enumerate(texts):
        if not isinstance(t_mat, dict):
            errors.append(f"materials.texts[{idx}] is not an object")
            continue
        raw_content = t_mat.get("content")
        if not isinstance(raw_content, str) or not raw_content.strip():
            errors.append(f"materials.texts[{idx}] missing JSON content string")
        else:
            try:
                parsed = json.loads(raw_content)
                if not isinstance(parsed, dict) or "text" not in parsed:
                    errors.append(f"materials.texts[{idx}] content missing 'text' field")
            except json.JSONDecodeError:
                errors.append(f"materials.texts[{idx}] content is invalid JSON")

    # Validate tracks & segment references
    tracks = draft_content.get("tracks") if isinstance(draft_content.get("tracks"), list) else []
    if not tracks:
        errors.append("Draft contains zero tracks")

    track_breakdown: dict[str, int] = {"video": 0, "audio": 0, "text": 0, "other": 0}
    total_segments = 0
    subtitle_segment_count = 0
    computed_max_us = 0
    dangling_refs: list[str] = []

    for t_idx, track in enumerate(tracks):
        if not isinstance(track, dict):
            errors.append(f"tracks[{t_idx}] is not an object")
            continue
        t_type = str(track.get("type") or "other")
        if t_type in track_breakdown:
            track_breakdown[t_type] += 1
        else:
            track_breakdown["other"] += 1

        segs = track.get("segments") if isinstance(track.get("segments"), list) else []
        for s_idx, seg in enumerate(segs):
            if not isinstance(seg, dict):
                errors.append(f"tracks[{t_idx}].segments[{s_idx}] is not an object")
                continue
            total_segments += 1
            if t_type == "text":
                subtitle_segment_count += 1

            mat_id = str(seg.get("material_id") or "")
            if t_type == "video" and mat_id not in video_ids:
                dangling_refs.append(f"video segment {s_idx} -> missing video material {mat_id}")
            elif t_type == "audio" and mat_id not in audio_ids:
                dangling_refs.append(f"audio segment {s_idx} -> missing audio material {mat_id}")
            elif t_type == "text" and mat_id not in text_ids:
                dangling_refs.append(f"text segment {s_idx} -> missing text material {mat_id}")

            for ext_id in seg.get("extra_material_refs") or []:
                if str(ext_id) not in extra_ids:
                    dangling_refs.append(f"segment {s_idx} -> missing extra_material_ref {ext_id}")

            tr = seg.get("target_timerange") if isinstance(seg.get("target_timerange"), dict) else {}
            st_us = int(tr.get("start") or 0)
            dur_us = int(tr.get("duration") or 0)
            if st_us < 0 or dur_us <= 0:
                errors.append(f"tracks[{t_idx}].segments[{s_idx}] invalid timerange start={st_us}, duration={dur_us}")
            computed_max_us = max(computed_max_us, st_us + max(0, dur_us))

    if dangling_refs:
        errors.extend(dangling_refs[:10])

    declared_duration_us = int(draft_content.get("duration") or 0)
    if declared_duration_us <= 0:
        errors.append("Draft duration_us must be > 0")
    elif computed_max_us > 0 and abs(declared_duration_us - computed_max_us) > 2_000_000:
        warnings.append(
            f"Declared duration ({declared_duration_us} us) differs from track max ({computed_max_us} us)"
        )

    # Verify physical material files when draft_dir or zip_file_sizes is supplied
    bundled_verified = True
    missing_files: list[str] = []
    base_dir = Path(draft_dir) if draft_dir else None

    for group_name, mat_list in (("videos", videos), ("audios", audios)):
        for mat in mat_list:
            if not isinstance(mat, dict):
                continue
            rel_path = _extract_rel_path(mat)
            if not rel_path:
                missing_files.append(f"{group_name}:{mat.get('id')} empty path")
                continue
            if base_dir is not None:
                full = base_dir / rel_path
                if not full.is_file() or full.stat().st_size == 0:
                    missing_files.append(rel_path)
            if zip_file_sizes is not None:
                arc_key = f"{zip_prefix}{rel_path}" if zip_prefix else rel_path
                if zip_file_sizes.get(arc_key, 0) <= 0 and zip_file_sizes.get(rel_path, 0) <= 0:
                    missing_files.append(arc_key)

    if missing_files:
        bundled_verified = False
        errors.append(f"Missing or empty bundled material files: {', '.join(missing_files[:6])}")

    materials_integrity = len(dangling_refs) == 0 and bundled_verified
    total_us = max(declared_duration_us, computed_max_us)

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "draft_id": str(draft_content.get("id") or ""),
        "draft_name": str(draft_content.get("name") or ""),
        "canvas_config": canvas,
        "tracks_count": len(tracks),
        "track_breakdown": track_breakdown,
        "segment_count": total_segments,
        "total_duration_us": total_us,
        "duration_sec": round(us_to_sec(total_us), 3),
        "materials_count": {
            "videos": len(videos),
            "audios": len(audios),
            "texts": len(texts),
            "speeds": len(speeds),
            "canvases": len(canvases),
            "audio_fades": len(fades),
        },
        "materials_integrity": materials_integrity,
        "bundled_files_verified": bundled_verified,
        "subtitle_cue_count": max(subtitle_segment_count, len(texts)),
    }


def inspect_jianying_zip(zip_path: str | Path) -> dict[str, Any]:
    """Inspect a packaged JianYing Pro .zip archive for schema validity and bundled material integrity."""
    zpath = Path(zip_path)
    if not zpath.is_file():
        return {
            "valid": False,
            "zip_path": str(zpath),
            "errors": [f"Archive not found: {zpath}"],
            "tracks_count": 0,
            "total_duration_us": 0,
            "duration_sec": 0.0,
            "materials_integrity": False,
            "subtitle_cue_count": 0,
        }

    try:
        with zipfile.ZipFile(zpath, "r") as zf:
            infos = zf.infolist()
            file_sizes = {info.filename.replace("\\", "/"): info.file_size for info in infos if not info.is_dir()}

            content_entry = next(
                (name for name in file_sizes if name == "draft_content.json" or name.endswith("/draft_content.json")),
                "",
            )
            meta_entry = next(
                (name for name in file_sizes if name == "draft_meta_info.json" or name.endswith("/draft_meta_info.json")),
                "",
            )
            readme_entry = next(
                (name for name in file_sizes if "README_导入剪映指南.txt" in name),
                "",
            )

            prefix = ""
            if content_entry and "/" in content_entry:
                prefix = content_entry.rsplit("/", 1)[0] + "/"

            archive_errors: list[str] = []
            if not content_entry:
                archive_errors.append("Missing draft_content.json in zip")
            if not meta_entry:
                archive_errors.append("Missing draft_meta_info.json in zip")
            if not readme_entry:
                archive_errors.append("Missing README_导入剪映指南.txt in zip")

            draft_content: dict[str, Any] = {}
            if content_entry:
                draft_content = json.loads(zf.read(content_entry).decode("utf-8"))

            meta_valid = False
            if meta_entry:
                meta_obj = json.loads(zf.read(meta_entry).decode("utf-8"))
                meta_valid = isinstance(meta_obj, dict) and bool(meta_obj.get("draft_id")) and "draft_materials" in meta_obj
                if not meta_valid:
                    archive_errors.append("draft_meta_info.json missing draft_id or draft_materials")

    except (OSError, zipfile.BadZipFile, json.JSONDecodeError) as exc:
        return {
            "valid": False,
            "zip_path": str(zpath),
            "errors": [f"Corrupt JianYing zip or JSON: {exc}"],
            "tracks_count": 0,
            "total_duration_us": 0,
            "duration_sec": 0.0,
            "materials_integrity": False,
            "subtitle_cue_count": 0,
        }

    report = inspect_draft_content(draft_content, zip_file_sizes=file_sizes, zip_prefix=prefix)
    all_errors = archive_errors + list(report.get("errors") or [])
    bundled_media_files = [
        name for name in file_sizes if "/materials/" in f"/{name}" and file_sizes[name] > 0
    ]

    report.update(
        {
            "valid": len(all_errors) == 0,
            "errors": all_errors,
            "zip_path": str(zpath),
            "zip_url": media_url_for(zpath),
            "size_bytes": zpath.stat().st_size,
            "has_draft_content": bool(content_entry),
            "has_draft_meta_info": bool(meta_entry) and meta_valid,
            "has_readme_guide": bool(readme_entry),
            "bundled_file_count": len(bundled_media_files),
            "archive_prefix": prefix.rstrip("/"),
        }
    )
    return report
