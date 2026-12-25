"""Unified public facade for `packages.omnicut_nle` (OmniCut 5-Track JianYing/AE Timeline, Keyframe Engine & Pluggable OSS Render Components)."""

from __future__ import annotations

import importlib.metadata
from pathlib import Path
from typing import Any

from .ai_timeline_copilots import apply_timeline_operation, auto_cut_clip_with_scenedetect
from .ffmpeg_compiler import _detect_ffmpeg_version, render_omnicut_project
from .keyframes import (
    ANIMATABLE_PROPERTIES,
    DEFAULT_BEZIER_BY_EASING,
    PROPERTY_DEFAULTS,
    SUPPORTED_EASINGS,
    compile_ffmpeg_expr,
    evaluate_clip_state_at,
    evaluate_easing,
    evaluate_property_at,
    sample_keyframe_curve,
    solve_cubic_bezier,
)
from .mlt_melt_component import compile_omnicut_to_mlt_xml, detect_mlt_capabilities, render_with_mlt_melt
from .nle_interchange import INTERCHANGE_FORMATS, export_nle_interchange, export_omnicut_to_jianying
from .presets_and_luts import (
    AE_MOTION_PRESETS,
    COLOR_GRADE_PRESETS,
    FX_MOTION_TEMPLATES,
    TRANSITION_CATALOG,
    build_preset_keyframes,
    list_color_grades,
    list_fx_templates,
    list_motion_presets,
    list_transitions,
)
from .project_importer import (
    create_blank_or_template_nle_project,
    ensure_seeded_showcase_projects,
    import_from_jianying_json,
    import_from_trinity_campaign,
    import_from_video_project,
)
from .schema import TRACK_DEFINITIONS, extract_waveform_peaks, normalize_timeline
from .storage import (
    count_omnicut_projects,
    ensure_omnicut_tables,
    get_omnicut_project,
    list_omnicut_projects_raw,
    save_omnicut_timeline_revision,
)


def _pkg_version(dist_name: str, fallback: str = "") -> str:
    try:
        return importlib.metadata.version(dist_name)
    except importlib.metadata.PackageNotFoundError:
        return fallback


def get_nle_capabilities() -> dict[str, Any]:
    """Return all integrated frontier OSS NLE components, versions, presets, transitions, LUTs, and interchange specs."""
    mlt_caps = detect_mlt_capabilities()
    ffmpeg_ver = _detect_ffmpeg_version()
    moviepy_ver = _pkg_version("moviepy", "2.2.1")
    pyjy_ver = _pkg_version("pyJianYingDraft", "0.3.1")
    scenedetect_ver = _pkg_version("scenedetect", "0.7.4")
    otio_ver = _pkg_version("opentimelineio", "0.18.1")

    backend_engines = [
        {
            "id": "mlt_melt",
            "name": "MLT / melt + frei0r (Kdenlive·Shotcut 同源 C++ 剪辑内核)",
            "short_label": f"MLT C++ ({mlt_caps['version'] or '7.22'})",
            "version": mlt_caps["version"],
            "available": mlt_caps["available"],
            "frei0r_plugins_count": mlt_caps["frei0r_plugins_count"],
            "description": "直接调用 Kdenlive / Shotcut 同源 C++ 多轨合成器 melt 与 frei0r 滤镜库渲染 H.264/AAC 母版。",
        },
        {
            "id": "ffmpeg_filtergraph",
            "name": "FFmpeg 6.1 高速多轨关键帧合成组件",
            "short_label": f"FFmpeg ({ffmpeg_ver.split('-')[0] or '6.1'})",
            "version": ffmpeg_ver,
            "available": bool(ffmpeg_ver),
            "description": "单通并行编译 xfade 转场、三次贝塞尔关键帧数学表达式、电影青橙调色与侧链自动闪避混音。",
        },
        {
            "id": "moviepy",
            "name": "MoviePy 15k★ Python 可编程复合图层组件",
            "short_label": f"MoviePy ({moviepy_ver})",
            "version": moviepy_ver,
            "available": bool(moviepy_ver),
            "description": "基于 Zulko/moviepy v2 构建多轨 CompositeVideoClip 图层树合成导出。",
        },
    ]

    components = [
        {
            "id": "mlt_melt",
            "label": "MLT / melt (Kdenlive·Shotcut C++内核)",
            "version": mlt_caps["version"],
            "available": mlt_caps["available"],
            "badge": f"melt {mlt_caps['version']}",
        },
        {
            "id": "frei0r",
            "label": "frei0r 开源视频滤镜库",
            "version": "1.8.0",
            "available": mlt_caps["frei0r_plugins_count"] > 0,
            "count": mlt_caps["frei0r_plugins_count"],
            "badge": f"{mlt_caps['frei0r_plugins_count']} plugins",
        },
        {
            "id": "ffmpeg",
            "label": "FFmpeg 多轨滤镜图编译器",
            "version": ffmpeg_ver,
            "available": bool(ffmpeg_ver),
            "badge": f"FFmpeg {ffmpeg_ver.split('-')[0]}",
        },
        {
            "id": "moviepy",
            "label": "MoviePy 可编程视频引擎",
            "version": moviepy_ver,
            "available": bool(moviepy_ver),
            "stars": "15.4k★",
            "badge": f"v{moviepy_ver}",
        },
        {
            "id": "pyjianyingdraft",
            "label": "pyJianYingDraft 剪映关键帧协议",
            "version": pyjy_ver,
            "available": bool(pyjy_ver),
            "stars": "5.4k★",
            "badge": f"v{pyjy_ver}",
        },
        {
            "id": "pyscenedetect",
            "label": "PySceneDetect 智能分镜检测",
            "version": scenedetect_ver,
            "available": bool(scenedetect_ver),
            "stars": "5.9k★",
            "badge": f"v{scenedetect_ver}",
        },
        {
            "id": "opentimelineio",
            "label": "OpenTimelineIO (Pixar/ASWF标准)",
            "version": otio_ver,
            "available": bool(otio_ver),
            "stars": "2.2k★",
            "badge": f"v{otio_ver}",
        },
        {
            "id": "opencut_schema",
            "label": "OpenCut 5轨时间轴协议桥",
            "version": "1.0.0",
            "available": True,
            "stars": "100k★",
            "badge": "v1.0",
        },
    ]

    return {
        "ok": True,
        "mlt_melt_version": mlt_caps["version"],
        "frei0r_plugins_count": mlt_caps["frei0r_plugins_count"],
        "ffmpeg_version": ffmpeg_ver,
        "moviepy_version": moviepy_ver,
        "pyjianyingdraft_version": pyjy_ver,
        "pyscenedetect_version": scenedetect_ver,
        "opentimelineio_version": otio_ver,
        "opencut_schema_bridge": True,
        "default_backend_engine": "mlt_melt" if mlt_caps["available"] else "ffmpeg_filtergraph",
        "backend_engines": backend_engines,
        "components": components,
        "tracks": TRACK_DEFINITIONS,
        "aspect_ratios": [
            {"id": "9:16", "label": "9:16 抖音竖屏", "width": 720, "height": 1280},
            {"id": "16:9", "label": "16:9 B站宽屏", "width": 1280, "height": 720},
            {"id": "3:4", "label": "3:4 小红书/视频号", "width": 810, "height": 1080},
            {"id": "1:1", "label": "1:1 方画幅", "width": 1080, "height": 1080},
        ],
        "easings": [
            {"id": e, "bezier": list(DEFAULT_BEZIER_BY_EASING[e])}
            for e in SUPPORTED_EASINGS
        ],
        "animatable_properties": list(ANIMATABLE_PROPERTIES),
        "motion_presets": list_motion_presets(),
        "transitions": list_transitions(),
        "color_grades": list_color_grades(),
        "color_grade_presets": list_color_grades(),
        "fx_templates": list_fx_templates(),
        "interchange_formats": INTERCHANGE_FORMATS,
        "ai_operations": [
            {"id": "auto_keyframes", "label": "✨ 一键动态推拉关键帧"},
            {"id": "auto_transitions", "label": "🔀 智能转场"},
            {"id": "apply_color_grade", "label": "🎨 电影青橙调色"},
            {"id": "auto_scene_cut", "label": "🔪 PySceneDetect 智能镜头自动切分"},
            {"id": "split_clip", "label": "✂️ 播放头处分割"},
            {"id": "ripple_trim", "label": "🧲 波纹磁吸对齐"},
            {"id": "add_pip_overlay", "label": "📊 添加画中画图表层"},
            {"id": "add_motion_graphic", "label": "🏷️ 添加AE动态新闻铭牌"},
            {"id": "add_keyframe", "label": "◆ 添加属性关键帧"},
        ],
    }


get_nle_Presets_and_capabilities = get_nle_capabilities


def list_nle_projects(
    limit: int = 30,
    offset: int = 0,
    aspect_ratio: str = "",
    include_timeline: bool = False,
) -> dict[str, Any]:
    """List OmniCut NLE projects (auto-seeding 2 showcase 5-track timelines on first access)."""
    ensure_seeded_showcase_projects()
    items = list_omnicut_projects_raw(
        limit=limit,
        offset=offset,
        aspect_ratio=aspect_ratio,
        include_timeline=include_timeline,
    )
    total = count_omnicut_projects()
    return {
        "ok": True,
        "projects": items,
        "items": items,
        "total": total,
    }


def get_nle_project(project_id: int) -> dict[str, Any] | None:
    """Fetch a single hydrated 5-track `OmniCutProject` by ID."""
    ensure_seeded_showcase_projects()
    return get_omnicut_project(int(project_id))


def create_nle_project(
    title: str = "OmniCut 5轨时间轴精剪工程",
    aspect_ratio: str = "9:16",
    media_asset_ids: list[int] | None = None,
) -> dict[str, Any]:
    """Create a starter 5-track `OmniCutProject`."""
    return create_blank_or_template_nle_project(
        title=title,
        aspect_ratio=aspect_ratio,
        media_asset_ids=media_asset_ids,
    )


def update_nle_timeline(
    project_id: int,
    timeline: dict[str, Any],
    *,
    title: str = "",
    change_note: str = "Timeline saved",
) -> dict[str, Any]:
    """Validate and persist an edited 5-track `timeline` JSON, incrementing `version_no`."""
    return save_omnicut_timeline_revision(
        project_id=int(project_id),
        timeline=timeline,
        title=title,
        change_note=change_note,
    )


def import_to_nle(
    source_type: str = "trinity_douyin",
    source_id: int | str = 1,
    target: str = "",
    *,
    campaign_id: int = 0,
    video_project_id: int = 0,
    draft_path: str = "",
    title: str = "",
    aspect_ratio: str = "",
    media_asset_ids: list[int] | None = None,
) -> dict[str, Any]:
    """Unified 1-click import router into OmniCut 5-track timeline from any Studio or external JianYing source."""
    stype = str(source_type or "trinity_douyin").strip().lower()

    if stype in ("jianying", "jianying_zip", "jianying_json") or draft_path:
        path_arg = draft_path or str(source_id)
        return import_from_jianying_json(path_arg, title=title)

    if stype in ("video_project", "video"):
        vid = int(video_project_id or (source_id if str(source_id).isdigit() else 0) or 0)
        return import_from_video_project(vid, title=title)

    if stype in ("trinity_douyin", "trinity_bilibili", "trinity", "trinity_campaign"):
        cid = int(campaign_id or (source_id if str(source_id).isdigit() else 1) or 1)
        eff_target = target or ("bilibili" if ("bili" in stype or aspect_ratio == "16:9") else "douyin")
        return import_from_trinity_campaign(campaign_id=cid, target=eff_target, title=title)

    return create_blank_or_template_nle_project(
        title=title or "OmniCut 5轨时间轴精剪工程",
        aspect_ratio=aspect_ratio or "9:16",
        media_asset_ids=media_asset_ids,
    )


def apply_nle_ai_operation(
    project_id: int,
    op_type_or_prompt: str = "",
    params: dict[str, Any] | None = None,
    *,
    operation: str = "",
    prompt: str = "",
) -> dict[str, Any]:
    """Apply structured or natural-language AI Copilot operations to an `OmniCutProject`."""
    return apply_timeline_operation(
        project_id=int(project_id),
        op_type_or_prompt=op_type_or_prompt,
        params=params,
        operation=operation,
        prompt=prompt,
    )


def render_nle_project(
    project_id: int,
    resolution: str = "720p",
    backend_engine: str = "ffmpeg_filtergraph",
    task_id: int | None = None,
) -> dict[str, Any]:
    """Render an `OmniCutProject` to an `ffprobe`-verified `.mp4` via `mlt_melt`, `ffmpeg_filtergraph`, or `moviepy`."""
    return render_omnicut_project(
        project_id=int(project_id),
        resolution=resolution,
        backend_engine=backend_engine,
        task_id=task_id,
    )


def export_nle_jianying_zip(project_id: int) -> dict[str, Any]:
    """Export a 5-track `OmniCutProject` (with native AE keyframes) to a JianYing Pro `.zip` bundle."""
    return export_omnicut_to_jianying(int(project_id))


def import_jianying_to_nle(
    draft_json_or_zip_path: str | Path | dict[str, Any],
    title: str = "",
) -> dict[str, Any]:
    """Import a JianYing Pro `draft_content.json` or `.zip` bundle into a 5-track `OmniCutProject`."""
    return import_from_jianying_json(draft_json_or_zip_path, title=title)


def evaluate_keyframes_preview(
    keyframes: Any,
    duration_sec: float = 3.0,
    fps: int = 30,
    prop_default: float = 1.0,
    prop: str | None = None,
) -> dict[str, Any]:
    """Sample an AE keyframe curve and compile its FFmpeg mathematical expression for live preview & testing."""
    return sample_keyframe_curve(
        keyframes=keyframes,
        duration_sec=duration_sec,
        fps=fps,
        prop_default=prop_default,
        prop=prop,
    )


__all__ = [
    "AE_MOTION_PRESETS",
    "ANIMATABLE_PROPERTIES",
    "COLOR_GRADE_PRESETS",
    "FX_MOTION_TEMPLATES",
    "INTERCHANGE_FORMATS",
    "PROPERTY_DEFAULTS",
    "SUPPORTED_EASINGS",
    "TRACK_DEFINITIONS",
    "TRANSITION_CATALOG",
    "apply_nle_ai_operation",
    "apply_timeline_operation",
    "auto_cut_clip_with_scenedetect",
    "build_preset_keyframes",
    "compile_ffmpeg_expr",
    "compile_omnicut_to_mlt_xml",
    "create_blank_or_template_nle_project",
    "create_nle_project",
    "detect_mlt_capabilities",
    "ensure_omnicut_tables",
    "ensure_seeded_showcase_projects",
    "evaluate_clip_state_at",
    "evaluate_easing",
    "evaluate_keyframes_preview",
    "evaluate_property_at",
    "export_nle_interchange",
    "export_nle_jianying_zip",
    "export_omnicut_to_jianying",
    "extract_waveform_peaks",
    "get_nle_Presets_and_capabilities",
    "get_nle_capabilities",
    "get_nle_project",
    "import_from_jianying_json",
    "import_from_trinity_campaign",
    "import_from_video_project",
    "import_jianying_to_nle",
    "import_to_nle",
    "list_nle_projects",
    "normalize_timeline",
    "render_nle_project",
    "render_omnicut_project",
    "render_with_mlt_melt",
    "solve_cubic_bezier",
    "update_nle_timeline",
]
