"""Self-contained JianYing Pro / CapCut Desktop draft folder & .zip packager."""

from __future__ import annotations

import json
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from packages.core.config import RENDERS_DIR, STORAGE_DIR
from packages.core.database import get_conn, row_to_dict, utc_now
from packages.core.media_probe import media_url_for, probe_media
from packages.video_engine.audio_mixer import generate_bgm_wav
from packages.video_engine.providers.tts_providers import synthesize_scenes
from packages.video_engine.providers.visual_providers import generate_scene_card
from packages.video_engine.subtitle_splitter import build_subtitle_cues

from .inspector import inspect_jianying_zip
from .schema_builder import build_jianying_draft_json, resolve_canvas_config

JIANYING_EXPORT_DIR: Path = STORAGE_DIR / "jianying"


def _safe_slug(text: str, fallback: str = "omnimedia_draft") -> str:
    cleaned = re.sub(r"[^\w\u4e00-\u9fff\-]+", "_", (text or "").strip())
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return (cleaned[:36] or fallback)


def parse_srt_file(srt_path: str | Path) -> list[dict[str, Any]]:
    """Parse a standard UTF-8 .srt subtitle file into timed cue dicts."""
    path = Path(srt_path)
    if not path.is_file():
        return []
    raw = path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    blocks = re.split(r"\n\s*\n", raw.strip())
    cues: list[dict[str, Any]] = []
    ts_pattern = re.compile(
        r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})"
    )

    def _to_sec(h: str, m: str, s: str, ms: str) -> float:
        return int(h) * 3600.0 + int(m) * 60.0 + int(s) + int(ms) / 1000.0

    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if len(lines) < 2:
            continue
        ts_idx = 0 if "-->" in lines[0] else (1 if len(lines) > 1 and "-->" in lines[1] else -1)
        if ts_idx == -1:
            continue
        match = ts_pattern.search(lines[ts_idx])
        if not match:
            continue
        g = match.groups()
        start_sec = _to_sec(g[0], g[1], g[2], g[3])
        end_sec = _to_sec(g[4], g[5], g[6], g[7])
        text_lines = lines[ts_idx + 1 :]
        if not text_lines:
            continue
        cues.append(
            {
                "index": len(cues) + 1,
                "start_sec": round(start_sec, 3),
                "end_sec": round(max(start_sec + 0.15, end_sec), 3),
                "text": text_lines[0],
                "sub_text": "\n".join(text_lines[1:]) if len(text_lines) > 1 else "",
            }
        )
    return cues


def _normalize_project_scenes(raw_scenes: Any, title: str, topic: str) -> list[dict[str, Any]]:
    parsed: list[Any] = []
    if isinstance(raw_scenes, list):
        parsed = raw_scenes
    elif isinstance(raw_scenes, str) and raw_scenes.strip():
        try:
            loaded = json.loads(raw_scenes)
            if isinstance(loaded, list):
                parsed = loaded
        except json.JSONDecodeError:
            parsed = []

    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(parsed, start=1):
        if isinstance(item, str) and item.strip():
            normalized.append(
                {
                    "scene_index": idx,
                    "title": f"分镜 {idx:02d}",
                    "narration": item.strip(),
                    "badge": f"SCENE {idx:02d}",
                }
            )
        elif isinstance(item, dict):
            sc = dict(item)
            sc["scene_index"] = int(sc.get("scene_index") or idx)
            sc["title"] = str(sc.get("title") or f"分镜 {idx:02d}").strip()
            sc["narration"] = str(
                sc.get("narration") or sc.get("text") or sc.get("voiceover") or sc["title"]
            ).strip()
            sc["badge"] = str(sc.get("badge") or f"SCENE {idx:02d}").strip()
            normalized.append(sc)

    if normalized:
        return normalized

    subject = (topic or title or "AI 内容生产工作流").strip()
    return [
        {
            "scene_index": 1,
            "title": (title or subject)[:22],
            "narration": f"先看核心结论：围绕{subject}，真正决定产出的不是堆工具，而是把可编辑管线跑通。",
            "badge": "开场钩子",
            "bullets": ["直给关键判断", "保留可精修轨道"],
        },
        {
            "scene_index": 2,
            "title": "拆解落地动作",
            "narration": "导入剪映后，画面轨、配音轨、背景音乐和字幕轨全部独立分层，可以随时替换实拍镜头。",
            "badge": "多轨精修",
            "bullets": ["独立视频/图片轨", "人声与 BGM 分轨", "毫秒对齐字幕轨"],
        },
    ]


def _build_readme_guide(
    draft_folder_name: str,
    draft_title: str,
    canvas_cfg: dict[str, Any],
    duration_sec: float,
    tracks_count: int,
    subtitle_count: int,
) -> str:
    return (
        f"====================================================================\n"
        f"  OmniMedia Studio 声浪工坊 — 剪映专业版 (JianYing Pro) 草稿导入指南\n"
        f"====================================================================\n\n"
        f"草稿名称：{draft_title}\n"
        f"草稿目录：{draft_folder_name}\n"
        f"画幅规格：{canvas_cfg['width']}x{canvas_cfg['height']} ({canvas_cfg['ratio']})\n"
        f"总时长  ：{duration_sec:.2f} 秒 (微秒时间基 1s = 1,000,000 us)\n"
        f"轨道数量：{tracks_count} 条独立轨道（主视觉轨 + AI配音轨 + 氛围BGM轨 + 智能字幕轨）\n"
        f"字幕条数：{subtitle_count} 条可编辑时间轴字幕\n\n"
        f"【一、macOS 导入步骤】\n"
        f"1. 将本压缩包完整解压，得到文件夹 `{draft_folder_name}`。\n"
        f"2. 打开访达 (Finder)，按下 Cmd + Shift + G 前往剪映草稿目录：\n"
        f"   ~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft/\n"
        f"   （若你在剪映「全局设置 -> 草稿位置」自定义过路径，请放入你自定义的草稿根目录）。\n"
        f"3. 将 `{draft_folder_name}` 整个文件夹拖入该目录。\n"
        f"4. 重启或刷新剪映专业版首页，即可在「本地草稿」中看到本工程并点击进入多轨精修！\n\n"
        f"【二、Windows 导入步骤】\n"
        f"1. 将本压缩包完整解压，得到文件夹 `{draft_folder_name}`。\n"
        f"2. 打开剪映专业版右上角「设置 (齿轮图标) -> 全局设置 -> 草稿位置」，复制草稿路径，通常为：\n"
        f"   C:\\Users\\<你的用户名>\\AppData\\Local\\JianyingPro\\User Data\\Projects\\com.lveditor.draft\\\n"
        f"3. 将 `{draft_folder_name}` 整个文件夹复制到上述目录中（注意避免双层同名嵌套文件夹）。\n"
        f"4. 回到剪映专业版首页，点击对应草稿卡片即可自由修改每条字幕、替换 B-Roll 镜头或调整配乐音量！\n\n"
        f"【三、打包素材目录说明】\n"
        f"- draft_content.json   : 剪映多轨时间线、微秒片段与样式主工程文件\n"
        f"- draft_meta_info.json : 草稿封面与本地素材索引元数据\n"
        f"- materials/videos/    : 分镜 B-Roll 视频片段素材\n"
        f"- materials/images/    : 高清分镜视觉卡与封面图素材\n"
        f"- materials/audios/    : AI 旁白配音轨与背景音乐 BGM 素材\n\n"
        f"提示：工程内部已使用剪映官方跨平台相对草稿宏占位符，解压到任意电脑草稿目录后会自动关联合并素材。\n"
    )


def export_jianying_draft(
    project_id: int = 0,
    *,
    scenes: list[dict[str, Any]] | None = None,
    title: str = "",
    aspect_ratio: str = "9:16",
    voiceover_path: str = "",
    bgm_path: str = "",
    srt_path: str = "",
    bgm_style: str = "tech_pulse",
    voice_id: str = "zh-CN-YunxiNeural",
) -> dict[str, Any]:
    """Export a video_projects row (or custom scene/audio/subtitle set) into a JianYing Pro draft folder & .zip."""
    JIANYING_EXPORT_DIR.mkdir(parents=True, exist_ok=True)

    proj: dict[str, Any] = {}
    if int(project_id or 0) > 0:
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (int(project_id),)).fetchone()
            loaded = row_to_dict(row)
            if not loaded:
                raise ValueError(f"video_project {project_id} not found")
            proj = loaded

    eff_title = (title or proj.get("title") or f"声浪草稿_{project_id or 'custom'}").strip()
    eff_topic = str(proj.get("topic") or eff_title).strip()
    eff_aspect = str(proj.get("aspect_ratio") or aspect_ratio or "9:16").strip()
    eff_bgm_style = str(proj.get("bgm_style") or bgm_style or "tech_pulse").strip()
    eff_voice = str(proj.get("voice_id") or voice_id or "zh-CN-YunxiNeural").strip()
    eff_vo_path = str(voiceover_path or proj.get("voiceover_path") or "").strip()
    eff_srt_path = str(srt_path or proj.get("srt_path") or "").strip()
    eff_cover_path = str(proj.get("cover_path") or "").strip()

    canvas_cfg = resolve_canvas_config(eff_aspect)
    cw, ch = int(canvas_cfg["width"]), int(canvas_cfg["height"])

    raw_scenes = scenes if scenes is not None else proj.get("scenes_json")
    norm_scenes = _normalize_project_scenes(raw_scenes, title=eff_title, topic=eff_topic)

    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    id_prefix = f"p{int(project_id)}" if int(project_id or 0) > 0 else "custom"
    slug = _safe_slug(eff_title)
    folder_name = f"jy_{id_prefix}_{slug}_{ts_tag}"
    draft_dir = JIANYING_EXPORT_DIR / folder_name
    if draft_dir.exists():
        shutil.rmtree(draft_dir, ignore_errors=True)

    mat_videos_dir = draft_dir / "materials" / "videos"
    mat_audios_dir = draft_dir / "materials" / "audios"
    mat_images_dir = draft_dir / "materials" / "images"
    for d in (mat_videos_dir, mat_audios_dir, mat_images_dir):
        d.mkdir(parents=True, exist_ok=True)

    render_project_dir = RENDERS_DIR / f"project_{int(project_id)}" if int(project_id or 0) > 0 else None

    # Check if scenes already have measured timing & audio; if neither per-scene audio nor combined voiceover exists, synthesize cleanly.
    has_per_scene_audio = all(
        sc.get("audio_path") and Path(str(sc["audio_path"])).is_file() for sc in norm_scenes
    )
    has_combined_vo = bool(eff_vo_path and Path(eff_vo_path).is_file())

    if not has_per_scene_audio and not has_combined_vo:
        synth_tmp = draft_dir / "_tts_staging"
        tts_res = synthesize_scenes(norm_scenes, work_dir=synth_tmp, voice=eff_voice, provider="auto")
        norm_scenes = tts_res["scenes"]
        eff_vo_path = str(tts_res["voiceover_path"])
        has_per_scene_audio = all(
            sc.get("audio_path") and Path(str(sc["audio_path"])).is_file() for sc in norm_scenes
        )
        has_combined_vo = bool(eff_vo_path and Path(eff_vo_path).is_file())

    # Assemble voiceover items and compute accurate timeline cursor
    voiceover_items: list[dict[str, Any]] = []
    cursor_sec = 0.0
    for idx, sc in enumerate(norm_scenes):
        sc_audio = str(sc.get("audio_path") or "").strip()
        if not sc_audio and render_project_dir is not None:
            cand = render_project_dir / "audio" / f"scene_{idx:02d}_vo.mp3"
            if cand.is_file():
                sc_audio = str(cand)

        if sc_audio and Path(sc_audio).is_file():
            src_audio = Path(sc_audio)
            dst_name = f"vo_{idx + 1:02d}{src_audio.suffix.lower() or '.mp3'}"
            dst_audio = mat_audios_dir / dst_name
            shutil.copy2(src_audio, dst_audio)
            probed = probe_media(dst_audio)
            real_dur = float(probed.get("duration_sec") or sc.get("duration_sec") or 2.5)
            seg_dur = round(max(0.5, float(sc.get("duration_sec") or real_dur)), 3)
            st_sec = round(float(sc["start_sec"]) if sc.get("start_sec") is not None else cursor_sec, 3)
            sc["start_sec"] = st_sec
            sc["duration_sec"] = seg_dur
            sc["end_sec"] = round(st_sec + seg_dur, 3)
            voiceover_items.append(
                {
                    "rel_path": f"materials/audios/{dst_name}",
                    "name": f"配音_{idx + 1:02d}_{sc.get('title', '')[:12]}",
                    "start_sec": st_sec,
                    "duration_sec": min(seg_dur, max(0.5, real_dur)),
                    "source_duration_sec": max(seg_dur, real_dur),
                    "volume": 1.0,
                }
            )
            cursor_sec = max(cursor_sec, st_sec + seg_dur)
        else:
            seg_dur = round(max(1.8, float(sc.get("duration_sec") or 3.0)), 3)
            st_sec = round(float(sc["start_sec"]) if sc.get("start_sec") is not None else cursor_sec, 3)
            sc["start_sec"] = st_sec
            sc["duration_sec"] = seg_dur
            sc["end_sec"] = round(st_sec + seg_dur, 3)
            cursor_sec = max(cursor_sec, st_sec + seg_dur)

    if not voiceover_items and has_combined_vo:
        src_vo = Path(eff_vo_path)
        dst_name = f"voiceover{src_vo.suffix.lower() or '.mp3'}"
        dst_vo = mat_audios_dir / dst_name
        shutil.copy2(src_vo, dst_vo)
        probed = probe_media(dst_vo)
        vo_dur = round(max(1.0, float(probed.get("duration_sec") or cursor_sec or 3.0)), 3)
        cursor_sec = max(cursor_sec, vo_dur)
        voiceover_items.append(
            {
                "rel_path": f"materials/audios/{dst_name}",
                "name": "主旁白配音轨",
                "start_sec": 0.0,
                "duration_sec": vo_dur,
                "source_duration_sec": vo_dur,
                "volume": 1.0,
            }
        )

    # Assemble visual items (B-Roll clips or generated editorial scene cards)
    visual_items: list[dict[str, Any]] = []
    for idx, sc in enumerate(norm_scenes):
        st_sec = float(sc.get("start_sec") or 0.0)
        seg_dur = float(sc.get("duration_sec") or 3.0)

        candidate_video = ""
        for v_cand in (
            sc.get("clip_path"),
            sc.get("broll_path"),
            (render_project_dir / "clips" / f"clip_{idx:02d}.mp4") if render_project_dir else "",
        ):
            if v_cand and Path(str(v_cand)).is_file() and str(v_cand).lower().endswith((".mp4", ".mov", ".webm", ".mkv")):
                candidate_video = str(v_cand)
                break

        if candidate_video:
            src_v = Path(candidate_video)
            dst_name = f"scene_{idx + 1:02d}_clip{src_v.suffix.lower() or '.mp4'}"
            dst_v = mat_videos_dir / dst_name
            shutil.copy2(src_v, dst_v)
            v_probe = probe_media(dst_v)
            src_dur = max(seg_dur, float(v_probe.get("duration_sec") or seg_dur))
            visual_items.append(
                {
                    "rel_path": f"materials/videos/{dst_name}",
                    "material_type": "video",
                    "name": f"分镜{idx + 1:02d}_{sc.get('title', '')[:12]}",
                    "start_sec": st_sec,
                    "duration_sec": seg_dur,
                    "source_duration_sec": src_dur,
                    "width": int(v_probe.get("width") or cw),
                    "height": int(v_probe.get("height") or ch),
                    "volume": 0.0,
                }
            )
            continue

        candidate_img = ""
        for i_cand in (
            sc.get("card_path"),
            sc.get("image_path"),
            sc.get("broll_path"),
            (render_project_dir / "clips" / f"card_{idx:02d}.png") if render_project_dir else "",
        ):
            if i_cand and Path(str(i_cand)).is_file() and str(i_cand).lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                candidate_img = str(i_cand)
                break

        dst_img_name = f"scene_{idx + 1:02d}_card.png"
        dst_img = mat_images_dir / dst_img_name
        if candidate_img:
            shutil.copy2(candidate_img, dst_img)
        else:
            bullets = sc.get("bullets") if isinstance(sc.get("bullets"), list) else []
            theme_pick = "editorial_dark" if idx % 2 == 0 else "ink_newsroom"
            generate_scene_card(
                title=str(sc.get("title") or f"分镜 {idx + 1:02d}"),
                body=str(sc.get("narration") or ""),
                out_path=dst_img,
                width=cw,
                height=ch,
                scene_index=idx + 1,
                total_scenes=len(norm_scenes),
                badge=str(sc.get("badge") or f"SCENE {idx + 1:02d}"),
                bullets=[str(b) for b in bullets[:3]],
                theme=theme_pick,
            )

        img_probe = probe_media(dst_img)
        visual_items.append(
            {
                "rel_path": f"materials/images/{dst_img_name}",
                "material_type": "photo",
                "name": f"分镜卡{idx + 1:02d}_{sc.get('title', '')[:12]}",
                "start_sec": st_sec,
                "duration_sec": seg_dur,
                "source_duration_sec": seg_dur,
                "width": int(img_probe.get("width") or cw),
                "height": int(img_probe.get("height") or ch),
                "volume": 0.0,
            }
        )

    total_duration_sec = round(max(cursor_sec, sum(float(v["duration_sec"]) for v in visual_items), 1.5), 3)

    # Assemble BGM track
    src_bgm_candidate = ""
    for b_cand in (
        bgm_path,
        (render_project_dir / "bgm.wav") if render_project_dir else "",
    ):
        if b_cand and Path(str(b_cand)).is_file():
            src_bgm_candidate = str(b_cand)
            break

    dst_bgm = mat_audios_dir / "bgm_ambient.wav"
    if src_bgm_candidate:
        ext = Path(src_bgm_candidate).suffix.lower() or ".wav"
        dst_bgm = mat_audios_dir / f"bgm_ambient{ext}"
        shutil.copy2(src_bgm_candidate, dst_bgm)
    else:
        generate_bgm_wav(dst_bgm, duration_sec=total_duration_sec + 1.0, style=eff_bgm_style)

    bgm_probe = probe_media(dst_bgm)
    bgm_src_dur = max(total_duration_sec, float(bgm_probe.get("duration_sec") or total_duration_sec))
    bgm_items = [
        {
            "rel_path": f"materials/audios/{dst_bgm.name}",
            "name": f"氛围配乐 ({eff_bgm_style})",
            "start_sec": 0.0,
            "duration_sec": total_duration_sec,
            "source_duration_sec": bgm_src_dur,
            "volume": 0.22,
            "fade_in_sec": 0.8,
            "fade_out_sec": 1.2,
        }
    ]

    # Assemble subtitle cues (.srt file or auto Chinese breath-split cues)
    subtitle_cues = parse_srt_file(eff_srt_path) if eff_srt_path and Path(eff_srt_path).is_file() else []
    if not subtitle_cues and render_project_dir and (render_project_dir / "subtitles.srt").is_file():
        subtitle_cues = parse_srt_file(render_project_dir / "subtitles.srt")
    if not subtitle_cues:
        subtitle_cues = build_subtitle_cues(norm_scenes, max_chars=16)

    # Copy cover image if available (or first generated scene card)
    cover_rel = "draft_cover.png"
    cover_dst = draft_dir / "draft_cover.png"
    if eff_cover_path and Path(eff_cover_path).is_file():
        shutil.copy2(eff_cover_path, cover_dst)
    else:
        first_imgs = sorted(mat_images_dir.glob("*.png"))
        if first_imgs:
            shutil.copy2(first_imgs[0], cover_dst)

    # Clean up temporary TTS staging directory before zipping
    staging_dir = draft_dir / "_tts_staging"
    if staging_dir.exists():
        shutil.rmtree(staging_dir, ignore_errors=True)

    # Build draft_content.json & draft_meta_info.json
    draft_content, draft_meta_info = build_jianying_draft_json(
        draft_name=eff_title,
        visual_items=visual_items,
        voiceover_items=voiceover_items,
        bgm_items=bgm_items,
        subtitle_cues=subtitle_cues,
        aspect_ratio=eff_aspect,
        width=cw,
        height=ch,
        fps=30.0,
        cover_rel_path=cover_rel if cover_dst.is_file() else "",
    )

    content_json_path = draft_dir / "draft_content.json"
    meta_json_path = draft_dir / "draft_meta_info.json"
    readme_path = draft_dir / "README_导入剪映指南.txt"

    content_json_path.write_text(json.dumps(draft_content, ensure_ascii=False, indent=2), encoding="utf-8")
    meta_json_path.write_text(json.dumps(draft_meta_info, ensure_ascii=False, indent=2), encoding="utf-8")

    readme_text = _build_readme_guide(
        draft_folder_name=folder_name,
        draft_title=eff_title,
        canvas_cfg=canvas_cfg,
        duration_sec=round(float(draft_content["duration"]) / 1_000_000.0, 3),
        tracks_count=len(draft_content["tracks"]),
        subtitle_count=len(subtitle_cues),
    )
    readme_path.write_text(readme_text, encoding="utf-8")

    created_at = utc_now()
    zip_path = JIANYING_EXPORT_DIR / f"{folder_name}.zip"

    manifest = {
        "project_id": int(project_id or 0),
        "draft_id": draft_content["id"],
        "draft_name": eff_title,
        "folder_name": folder_name,
        "aspect_ratio": eff_aspect,
        "canvas_config": canvas_cfg,
        "duration_us": int(draft_content["duration"]),
        "duration_sec": round(float(draft_content["duration"]) / 1_000_000.0, 3),
        "tracks_count": len(draft_content["tracks"]),
        "subtitle_cue_count": len(subtitle_cues),
        "visual_count": len(visual_items),
        "audio_count": len(voiceover_items) + len(bgm_items),
        "created_at": created_at,
    }
    (draft_dir / "export_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Package self-contained .zip archive preserving top-level folder_name + empty/populated material subdirs
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for subdir in ("materials/videos", "materials/audios", "materials/images"):
            dir_path = draft_dir / subdir
            if not any(dir_path.iterdir()):
                zf.writestr(f"{folder_name}/{subdir}/", "")
        for file_p in sorted(draft_dir.rglob("*")):
            if file_p.is_file():
                rel = file_p.relative_to(draft_dir).as_posix()
                zf.write(file_p, arcname=f"{folder_name}/{rel}")

    inspection = inspect_jianying_zip(zip_path)
    return {
        "ok": bool(inspection.get("valid")),
        "project_id": int(project_id or 0),
        "draft_id": draft_content["id"],
        "draft_name": eff_title,
        "folder_name": folder_name,
        "draft_dir": str(draft_dir),
        "zip_path": str(zip_path),
        "zip_url": media_url_for(zip_path),
        "size_bytes": zip_path.stat().st_size if zip_path.is_file() else 0,
        "canvas_config": canvas_cfg,
        "total_duration_us": int(draft_content["duration"]),
        "duration_sec": round(float(draft_content["duration"]) / 1_000_000.0, 3),
        "tracks_count": len(draft_content["tracks"]),
        "subtitle_cue_count": len(subtitle_cues),
        "materials_count": inspection.get("materials_count", {}),
        "inspection": inspection,
        "created_at": created_at,
    }


def list_jianying_exports(limit: int = 50) -> list[dict[str, Any]]:
    """List exported JianYing Pro .zip archives under STORAGE_DIR / 'jianying' newest first."""
    JIANYING_EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    zips = sorted(
        JIANYING_EXPORT_DIR.glob("*.zip"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )[: max(1, min(200, int(limit)))]

    items: list[dict[str, Any]] = []
    for zpath in zips:
        stem = zpath.stem
        draft_dir = JIANYING_EXPORT_DIR / stem
        manifest_file = draft_dir / "export_manifest.json"
        meta: dict[str, Any] = {}
        if manifest_file.is_file():
            try:
                meta = json.loads(manifest_file.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                meta = {}

        if not meta:
            insp = inspect_jianying_zip(zpath)
            meta = {
                "project_id": 0,
                "draft_id": insp.get("draft_id", ""),
                "draft_name": insp.get("draft_name") or stem,
                "folder_name": stem,
                "canvas_config": insp.get("canvas_config", {}),
                "duration_us": insp.get("total_duration_us", 0),
                "duration_sec": insp.get("duration_sec", 0.0),
                "tracks_count": insp.get("tracks_count", 0),
                "subtitle_cue_count": insp.get("subtitle_cue_count", 0),
                "created_at": datetime.fromtimestamp(zpath.stat().st_mtime, tz=timezone.utc)
                .replace(microsecond=0)
                .isoformat(),
            }

        items.append(
            {
                **meta,
                "draft_dir": str(draft_dir) if draft_dir.is_dir() else "",
                "zip_path": str(zpath),
                "zip_url": media_url_for(zpath),
                "size_bytes": zpath.stat().st_size,
            }
        )
    return items
