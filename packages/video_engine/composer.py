"""Full multi-track NLE video composition pipeline updating async_tasks and video_projects."""

from __future__ import annotations

import json
import logging
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

from packages.core.config import COVERS_DIR, RENDERS_DIR
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from packages.core.media_probe import media_url_for, probe_media
from packages.core.task_queue import create_task, update_task

from .audio_mixer import generate_bgm_wav, generate_whoosh_sfx, mix_voice_bgm_sfx
from .cover_studio import generate_cover
from .motion_effects import (
    render_broll_clip,
    render_card_clip,
    render_chapter_bar_overlay,
    resolve_dimensions,
)
from .providers.tts_providers import synthesize_scenes
from .providers.visual_providers import generate_scene_card, lookup_local_broll
from .subtitle_renderer import render_subtitle_overlay
from .subtitle_splitter import generate_subtitle_files

logger = logging.getLogger(__name__)


def _format_mmss(sec: float) -> str:
    total = max(0, int(round(sec)))
    m, s = divmod(total, 60)
    return f"{m:02d}:{s:02d}"


def _parse_json_list(val: Any) -> list[Any]:
    if isinstance(val, list):
        return val
    if isinstance(val, str) and val.strip():
        try:
            parsed = json.loads(val)
            return parsed if isinstance(parsed, list) else []
        except json.JSONDecodeError:
            return []
    return []


def _default_scenes_from_project(proj: dict[str, Any]) -> list[dict[str, Any]]:
    title = str(proj.get("title") or "AI 效率工具深度拆解").strip()
    topic = str(proj.get("topic") or title).strip()
    desc = str(proj.get("description") or "").strip()
    return [
        {
            "scene_index": 1,
            "title": title[:22],
            "narration": f"先说结论，关于{topic}，大多数人忽略了一个关键杠杆。{desc[:36]}",
            "badge": "黄金 3 秒钩子",
            "bullets": ["直击真实痛点", "给出反常识判断"],
        },
        {
            "scene_index": 2,
            "title": "拆解核心机制",
            "narration": f"把{topic}拆成三层来看，真正拉开差距的不是工具本身，而是信息过滤和结构复用。",
            "badge": "核心拆解",
            "bullets": ["信源层去噪", "结构层复用", "多端自动化"],
        },
        {
            "scene_index": 3,
            "title": "立刻能用的行动清单",
            "narration": "建议先跑通最小闭环，再逐步叠加配音、字幕和五端分发。评论区聊聊你的卡点。",
            "badge": "行动 CTA",
            "bullets": ["先跑最小闭环", "保留真实经历", "评论区交流"],
        },
    ]


def _normalize_scenes(raw_scenes: Any, proj: dict[str, Any]) -> list[dict[str, Any]]:
    parsed = _parse_json_list(raw_scenes)
    if not parsed:
        return _default_scenes_from_project(proj)
    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(parsed, start=1):
        if isinstance(item, str):
            normalized.append(
                {
                    "scene_index": idx,
                    "title": f"要点 {idx:02d}",
                    "narration": item.strip(),
                    "badge": f"SCENE {idx:02d}",
                }
            )
            continue
        if not isinstance(item, dict):
            continue
        sc = dict(item)
        sc["scene_index"] = int(sc.get("scene_index") or sc.get("shot_no") or idx)
        sc["title"] = str(sc.get("title") or sc.get("heading") or f"要点 {idx:02d}").strip()
        sc["narration"] = str(
            sc.get("narration") or sc.get("text") or sc.get("voiceover") or sc.get("transcript_text") or sc["title"]
        ).strip()
        sc["badge"] = str(sc.get("badge") or sc.get("narrative_role") or f"SCENE {idx:02d}").strip()
        normalized.append(sc)
    return normalized or _default_scenes_from_project(proj)


def _concat_video_clips(clips: list[Path], out_mp4: Path) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or not clips:
        return False
    list_file = out_mp4.parent / "video_concat.txt"
    lines = [
        f"file '{str(p.resolve()).replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'"
        for p in clips
    ]
    list_file.write_text("\n".join(lines), encoding="utf-8")
    res = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-c",
            "copy",
            str(out_mp4),
        ],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    if res.returncode == 0 and out_mp4.exists() and out_mp4.stat().st_size > 1024:
        return True
    # Safe re-encode fallback if clip stream params differed.
    res2 = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(list_file),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-an",
            str(out_mp4),
        ],
        capture_output=True,
        text=True,
        timeout=150,
        check=False,
    )
    return res2.returncode == 0 and out_mp4.exists() and out_mp4.stat().st_size > 1024


def _overlay_timed_pngs(
    base_video: Path,
    overlays: list[dict[str, Any]],
    out_video: Path,
    chapter_overlays: list[dict[str, Any]] | None = None,
) -> bool:
    """Composite timed transparent PNG overlays (subtitles + optional chapter bars) onto base_video."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False

    all_layers: list[dict[str, Any]] = []
    for ov in (chapter_overlays or []):
        if ov.get("path") and Path(ov["path"]).exists():
            all_layers.append(ov)
    for ov in overlays:
        if ov.get("path") and Path(ov["path"]).exists():
            all_layers.append(ov)

    if not all_layers:
        shutil.copyfile(base_video, out_video)
        return True

    # Chunk overlays to keep FFmpeg filter_complex graphs tidy and fast (max 18 inputs per pass).
    chunk_size = 16
    current_src = base_video
    for pass_idx in range(0, len(all_layers), chunk_size):
        batch = all_layers[pass_idx : pass_idx + chunk_size]
        is_last = pass_idx + chunk_size >= len(all_layers)
        pass_out = out_video if is_last else out_video.with_name(f"ov_pass_{pass_idx}.mp4")

        cmd = [ffmpeg, "-y", "-i", str(current_src)]
        filter_parts: list[str] = []
        prev_label = "0:v"
        for i, layer in enumerate(batch, start=1):
            cmd.extend(["-i", str(layer["path"])])
            st = max(0.0, float(layer["start_sec"]))
            et = max(st + 0.08, float(layer["end_sec"]))
            out_label = f"v{i}"
            filter_parts.append(
                f"[{prev_label}][{i}:v]overlay=0:0:enable='between(t,{st:.3f},{et:.3f})'[{out_label}]"
            )
            prev_label = out_label

        cmd.extend(
            [
                "-filter_complex",
                ";".join(filter_parts),
                "-map",
                f"[{prev_label}]",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-an",
                str(pass_out),
            ]
        )
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
        if res.returncode != 0 or not pass_out.exists() or pass_out.stat().st_size < 1024:
            logger.warning("Overlay pass %d failed: %s", pass_idx, res.stderr[-300:])
            if current_src != out_video:
                shutil.copyfile(current_src, out_video)
            return False
        current_src = pass_out
    return True


def _mux_final_mp4(video_path: Path, audio_path: Path, final_mp4: Path, duration_sec: float) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False
    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(video_path),
        "-i",
        str(audio_path),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-ar",
        "44100",
        "-t",
        f"{max(1.0, float(duration_sec)):.3f}",
        "-movflags",
        "+faststart",
        str(final_mp4),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
    return res.returncode == 0 and final_mp4.exists() and final_mp4.stat().st_size > 1024


def create_video_project(
    title: str,
    scenes: list[dict[str, Any]] | None = None,
    aspect_ratio: str = "9:16",
    target_platform: str = "douyin",
    voice_id: str = "zh-CN-YunxiNeural",
    subtitle_style: str = "douyin_pop",
    bgm_style: str = "tech_pulse",
    ken_burns: bool = True,
    show_chapters: bool | None = None,
    topic: str = "",
    article_id: int = 0,
    dossier_id: int = 0,
    disassembly_id: int = 0,
    short_title: str = "",
    description: str = "",
    tags: list[str] | None = None,
) -> dict[str, Any]:
    """Insert a new video_projects draft row ready for compose_video_project."""
    now = utc_now()
    if show_chapters is None:
        show_chapters = aspect_ratio == "16:9" or target_platform == "bilibili"
    clean_title = (title or "未命名视频项目").strip()
    clean_short = (short_title or re.sub(r"[^\w\u4e00-\u9fff]+", "", clean_title))[:16]
    if len(clean_short) < 6:
        clean_short = (clean_short + "实战深度解析")[:12]

    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO video_projects (
                title, topic, article_id, dossier_id, disassembly_id,
                aspect_ratio, target_platform, voice_id, subtitle_style, bgm_style,
                ken_burns, show_chapters, scenes_json, chapters_json, tags_json,
                short_title, description, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, 'draft', ?, ?)
            """,
            (
                clean_title,
                topic or clean_title,
                int(article_id or 0),
                int(dossier_id or 0),
                int(disassembly_id or 0),
                aspect_ratio or "9:16",
                target_platform or "douyin",
                voice_id or "zh-CN-YunxiNeural",
                subtitle_style or "douyin_pop",
                bgm_style or "tech_pulse",
                1 if ken_burns else 0,
                1 if show_chapters else 0,
                json.dumps(scenes or [], ensure_ascii=False),
                json.dumps(tags or ["AI观察", "深度拆解", "效率工具"], ensure_ascii=False),
                clean_short,
                description or clean_title,
                now,
                now,
            ),
        )
        pid = int(cur.lastrowid)
        conn.commit()
        row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (pid,)).fetchone()
        return row_to_dict(row) or {"id": pid}


def get_video_project(project_id: int) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (int(project_id),)).fetchone()
        item = row_to_dict(row)
        if not item:
            return None
        item["video_url"] = media_url_for(item.get("output_video_path") or "")
        item["voiceover_url"] = media_url_for(item.get("voiceover_path") or "")
        item["srt_url"] = media_url_for(item.get("srt_path") or "")
        item["vtt_url"] = media_url_for(item.get("vtt_path") or "")
        item["cover_url"] = media_url_for(item.get("cover_path") or "")
        return item


def list_video_projects(limit: int = 30) -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM video_projects ORDER BY id DESC LIMIT ?", (max(1, min(100, int(limit))),)).fetchall()
        items = rows_to_dicts(rows)
        for item in items:
            item["video_url"] = media_url_for(item.get("output_video_path") or "")
            item["voiceover_url"] = media_url_for(item.get("voiceover_path") or "")
            item["srt_url"] = media_url_for(item.get("srt_path") or "")
            item["vtt_url"] = media_url_for(item.get("vtt_path") or "")
            item["cover_url"] = media_url_for(item.get("cover_path") or "")
        return items


def compose_video_project(project_id: int, task_id: int = 0) -> dict[str, Any]:
    """Full multi-track NLE pipeline: TTS -> cards/B-Roll -> subtitles -> BGM ducking -> final MP4 + cover."""
    proj = get_video_project(project_id)
    if not proj:
        raise ValueError(f"video_project {project_id} not found")

    if not task_id:
        task_id = create_task("video_compose", f"合成视频：{proj.get('title', '')[:30]}")

    work_dir = RENDERS_DIR / f"project_{project_id}"
    if work_dir.exists():
        # Preserve only if we want clean overwrite of temp files
        shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)
    COVERS_DIR.mkdir(parents=True, exist_ok=True)

    try:
        update_task(task_id, 5, "初始化分镜与工程参数", status="running")
        with get_conn() as conn:
            conn.execute(
                "UPDATE video_projects SET status = 'rendering', updated_at = ? WHERE id = ?",
                (utc_now(), int(project_id)),
            )
            conn.commit()

        aspect = str(proj.get("aspect_ratio") or "9:16")
        width, height = resolve_dimensions(aspect)
        voice_id = str(proj.get("voice_id") or "zh-CN-YunxiNeural")
        subtitle_style = str(proj.get("subtitle_style") or "douyin_pop")
        bgm_style = str(proj.get("bgm_style") or "tech_pulse")
        use_ken_burns = bool(proj.get("ken_burns", 1))
        show_chapters = bool(proj.get("show_chapters", 0)) or (aspect == "16:9")

        scenes = _normalize_scenes(proj.get("scenes_json"), proj)

        # 1. Per-scene TTS voiceover synthesis & real duration measurement
        update_task(task_id, 18, f"合成 {len(scenes)} 幕中文配音 ({voice_id})")
        tts_result = synthesize_scenes(scenes, work_dir=work_dir / "audio", voice=voice_id, provider="auto")
        timed_scenes = tts_result["scenes"]
        total_duration = float(tts_result["total_duration_sec"])
        src_vo_mp3 = Path(tts_result["voiceover_path"])
        final_vo_mp3 = work_dir / "voiceover.mp3"
        if src_vo_mp3.exists():
            shutil.copyfile(src_vo_mp3, final_vo_mp3)

        # Build chapter metadata (for Bilibili 16:9 progress bar & description timestamps)
        chapters: list[dict[str, Any]] = []
        for idx, sc in enumerate(timed_scenes):
            chapters.append(
                {
                    "index": idx,
                    "title": str(sc.get("title") or f"第 {idx + 1} 章")[:18],
                    "start_sec": float(sc["start_sec"]),
                    "end_sec": float(sc["end_sec"]),
                    "duration_sec": float(sc["duration_sec"]),
                    "timestamp": _format_mmss(float(sc["start_sec"])),
                }
            )

        # 2. Generate millisecond-aligned .srt & .vtt subtitles
        update_task(task_id, 32, "生成 ≤16 字智能呼吸断句 SRT / VTT 字幕")
        sub_result = generate_subtitle_files(timed_scenes, out_dir=work_dir, base_name="subtitles", max_chars=16)
        cues = sub_result["cues"]
        srt_path = Path(sub_result["srt_path"])
        vtt_path = Path(sub_result["vtt_path"])

        # 3. Render visual clip per scene (local B-Roll or Pillow editorial card + Ken Burns)
        update_task(task_id, 46, "渲染分镜视觉卡与动态运镜")
        clips_dir = work_dir / "clips"
        clips_dir.mkdir(parents=True, exist_ok=True)
        clip_paths: list[Path] = []
        transition_times: list[float] = []

        for idx, sc in enumerate(timed_scenes):
            dur = float(sc["duration_sec"])
            if idx > 0:
                transition_times.append(float(sc["start_sec"]))

            clip_mp4 = clips_dir / f"clip_{idx:02d}.mp4"
            broll_path = str(sc.get("broll_path") or "").strip()
            asset_id = sc.get("asset_id") or sc.get("broll_asset_id")
            if (not broll_path or not Path(broll_path).exists()) and asset_id:
                found = lookup_local_broll(asset_id=int(asset_id))
                if found:
                    broll_path = str(found.get("file_path") or "")

            rendered = False
            if broll_path and Path(broll_path).exists() and broll_path.lower().endswith((".mp4", ".mov", ".webm", ".mkv")):
                rendered = render_broll_clip(
                    video_path=broll_path,
                    out_path=clip_mp4,
                    duration_sec=dur,
                    width=width,
                    height=height,
                    start_offset=float(sc.get("broll_start_sec") or 0.0),
                )

            if not rendered:
                bg_img = broll_path if (broll_path and Path(broll_path).exists() and broll_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))) else None
                card_png = clips_dir / f"card_{idx:02d}.png"
                bullets = sc.get("bullets") if isinstance(sc.get("bullets"), list) else []
                theme_pick = "editorial_dark" if idx % 2 == 0 else ("emerald_brief" if idx % 3 == 0 else "ink_newsroom")
                generate_scene_card(
                    title=str(sc.get("title") or f"要点 {idx + 1}"),
                    body=str(sc.get("narration") or ""),
                    out_path=card_png,
                    width=width,
                    height=height,
                    scene_index=idx + 1,
                    total_scenes=len(timed_scenes),
                    badge=str(sc.get("badge") or f"SCENE {idx + 1:02d}"),
                    bullets=[str(b) for b in bullets[:3]],
                    theme=theme_pick,
                    background_image=bg_img,
                    metric_label=str(sc.get("metric_label") or ""),
                    metric_value=str(sc.get("metric_value") or ""),
                )
                sc["card_path"] = str(card_png)
                rendered = render_card_clip(
                    image_path=card_png,
                    out_path=clip_mp4,
                    duration_sec=dur,
                    width=width,
                    height=height,
                    motion=use_ken_burns,
                    effect_idx=idx,
                )

            if not rendered:
                raise RuntimeError(f"Failed to render clip for scene {idx + 1}")
            clip_paths.append(clip_mp4)
            update_task(task_id, 46 + (16.0 * (idx + 1) / max(1, len(timed_scenes))), f"已渲染分镜 {idx + 1}/{len(timed_scenes)}")

        # 4. Concatenate visual track
        base_video = work_dir / "base_track.mp4"
        if not _concat_video_clips(clip_paths, base_video):
            raise RuntimeError("Failed to concatenate scene video clips")

        # 5. Render transparent RGBA subtitle overlays (+ optional Bilibili 16:9 chapter progress bar)
        update_task(task_id, 66, f"合成 {subtitle_style} 透明字幕轨")
        sub_dir = work_dir / "subs"
        sub_dir.mkdir(parents=True, exist_ok=True)
        sub_overlays: list[dict[str, Any]] = []
        for cue in cues:
            png = sub_dir / f"cue_{int(cue['index']):03d}.png"
            render_subtitle_overlay(
                text=str(cue["text"]),
                out_path=png,
                width=width,
                height=height,
                style=subtitle_style,
                sub_text=str(cue.get("sub_text") or ""),
            )
            sub_overlays.append(
                {
                    "path": str(png),
                    "start_sec": float(cue["start_sec"]),
                    "end_sec": float(cue["end_sec"]),
                }
            )

        chapter_overlays: list[dict[str, Any]] = []
        if show_chapters and aspect == "16:9" and chapters:
            chap_dir = work_dir / "chapters"
            chap_dir.mkdir(parents=True, exist_ok=True)
            for c_idx, ch in enumerate(chapters):
                chap_png = chap_dir / f"chap_{c_idx:02d}.png"
                render_chapter_bar_overlay(chapters, chap_png, width=width, height=height, active_idx=c_idx)
                chapter_overlays.append(
                    {
                        "path": str(chap_png),
                        "start_sec": float(ch["start_sec"]),
                        "end_sec": float(ch["end_sec"]),
                    }
                )

        overlaid_video = work_dir / "video_overlaid.mp4"
        ov_ok = _overlay_timed_pngs(base_video, sub_overlays, overlaid_video, chapter_overlays=chapter_overlays)
        visual_final = overlaid_video if (ov_ok and overlaid_video.exists()) else base_video

        # 6. Procedural stereo BGM + transition whoosh SFX + FFmpeg ducking amix
        update_task(task_id, 80, f"生成 {bgm_style} 配乐并执行人声闪避混音")
        bgm_wav = work_dir / "bgm.wav"
        sfx_wav = work_dir / "whoosh.wav"
        mixed_audio = work_dir / "mixed_audio.m4a"
        generate_bgm_wav(bgm_wav, duration_sec=total_duration + 1.5, style=bgm_style)
        generate_whoosh_sfx(sfx_wav)
        mix_voice_bgm_sfx(
            voice_path=final_vo_mp3,
            bgm_path=bgm_wav,
            out_audio_path=mixed_audio,
            duration_sec=total_duration,
            transition_times=transition_times,
            sfx_path=sfx_wav,
            bgm_volume=0.22,
            ducking=True,
        )

        # 7. Final H.264/AAC/yuv420p/+faststart MP4 mux
        update_task(task_id, 90, "封装 H.264/AAC +faststart 成片与封面")
        final_mp4 = work_dir / f"video_{project_id}.mp4"
        if not _mux_final_mp4(visual_final, mixed_audio, final_mp4, duration_sec=total_duration):
            raise RuntimeError("Final MP4 muxing failed")

        cover_aspect = aspect if aspect in ("9:16", "3:4", "16:9") else "9:16"
        cover_png = COVERS_DIR / f"video_{project_id}_cover.png"
        generate_cover(
            title=str(proj.get("title") or "AI 深度拆解"),
            out_path=cover_png,
            subtitle=f"{len(timed_scenes)} 幕精选 · {_format_mmss(total_duration)} 干货",
            badge="声浪成片",
            aspect=cover_aspect,
            theme="vermilion",
        )

        # Clean up large intermediate tracks to keep storage lean
        for temp_file in (base_video, overlaid_video):
            if temp_file.exists():
                temp_file.unlink(missing_ok=True)

        probe = probe_media(final_mp4)
        real_total_dur = round(float(probe.get("duration_sec") or total_duration), 3)

        # Ensure chapter timestamp summary exists in description for Bilibili convenience
        chapter_desc_lines = [f"{ch['timestamp']} {ch['title']}" for ch in chapters]
        updated_desc = str(proj.get("description") or "").strip()
        if chapter_desc_lines and "00:00" not in updated_desc:
            updated_desc = (updated_desc + "\n\n章节导航：\n" + "\n".join(chapter_desc_lines)).strip()

        now = utc_now()
        with get_conn() as conn:
            conn.execute(
                """
                UPDATE video_projects
                SET scenes_json = ?, chapters_json = ?, description = ?,
                    output_video_path = ?, voiceover_path = ?, srt_path = ?, vtt_path = ?,
                    cover_path = ?, duration_sec = ?, status = 'ready', updated_at = ?
                WHERE id = ?
                """,
                (
                    json.dumps(timed_scenes, ensure_ascii=False),
                    json.dumps(chapters, ensure_ascii=False),
                    updated_desc,
                    str(final_mp4),
                    str(final_vo_mp3),
                    str(srt_path),
                    str(vtt_path),
                    str(cover_png),
                    real_total_dur,
                    now,
                    int(project_id),
                ),
            )
            conn.commit()

        result_payload = {
            "project_id": int(project_id),
            "task_id": int(task_id),
            "status": "ready",
            "duration_sec": real_total_dur,
            "width": width,
            "height": height,
            "aspect_ratio": aspect,
            "output_video_path": str(final_mp4),
            "video_url": media_url_for(final_mp4),
            "voiceover_path": str(final_vo_mp3),
            "voiceover_url": media_url_for(final_vo_mp3),
            "srt_path": str(srt_path),
            "srt_url": media_url_for(srt_path),
            "vtt_path": str(vtt_path),
            "vtt_url": media_url_for(vtt_path),
            "cover_path": str(cover_png),
            "cover_url": media_url_for(cover_png),
            "chapters": chapters,
            "cue_count": len(cues),
            "tts_providers": tts_result["providers_used"],
            "codec": probe.get("video_codec", "h264"),
            "audio_codec": probe.get("audio_codec", "aac"),
            "size_bytes": probe.get("size_bytes", 0),
        }
        update_task(task_id, 100, "视频合成完成", status="completed", result=result_payload)
        return result_payload

    except Exception as exc:
        logger.exception("compose_video_project(%s) failed", project_id)
        with get_conn() as conn:
            conn.execute(
                "UPDATE video_projects SET status = 'error', updated_at = ? WHERE id = ?",
                (utc_now(), int(project_id)),
            )
            conn.commit()
        update_task(task_id, 100, f"合成失败：{exc}", status="failed", error=str(exc))
        raise
