"""FFmpeg automated video composer mixing dewatermarked B-roll clips, AI storyboard cards, CJK overlays, TTS & BGM."""
from __future__ import annotations

import json
import math
import struct
import subprocess
import uuid
import wave
from pathlib import Path
from typing import Any, Dict, List

from backend.config import COVERS_DIR, RENDERS_DIR
from backend.database import get_conn, row_to_dict, utc_now
from backend.services.tts_service import synthesize_scenes_audio
from backend.services.video_extractor import probe_media
from backend.services.visual_generator import (
    RATIO_SIZES,
    generate_cover,
    generate_scene_card,
    generate_subtitle_overlay,
)


def _generate_ambient_bgm(wav_path: Path, duration_sec: float, style: str = "tech_pulse") -> None:
    """Procedurally synthesize a warm stereo ambient pad WAV with zero external licensing risk."""
    sr = 22050
    dur = max(2.0, duration_sec + 1.0)
    n_samples = int(sr * dur)
    chords_map = {
        "tech_pulse": [(220.0, 261.63, 329.63), (174.61, 220.0, 261.63), (196.0, 246.94, 293.66)],
        "deep_narrative": [(146.83, 220.0, 261.63), (130.81, 196.0, 246.94), (110.0, 164.81, 220.0)],
        "warm_piano": [(261.63, 329.63, 392.0), (220.0, 261.63, 329.63), (174.61, 220.0, 261.63)],
    }
    chords = chords_map.get(style, chords_map["tech_pulse"])

    with wave.open(str(wav_path), "w") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for i in range(n_samples):
            t = i / sr
            chord = chords[int(t // 4.0) % len(chords)]
            fade_in = min(1.0, t / 1.2)
            fade_out = min(1.0, (dur - t) / 1.8)
            pulse = 0.72 + 0.28 * math.sin(2 * math.pi * (0.5 if style == "deep_narrative" else 1.25) * t)
            sample_l = sum(math.sin(2 * math.pi * f * t) for f in chord) / 3.0
            sample_r = sum(math.sin(2 * math.pi * (f * 1.002) * t + 0.3) for f in chord) / 3.0
            amp = 4200 * fade_in * fade_out * pulse
            lv = max(-32767, min(32767, int(sample_l * amp)))
            rv = max(-32767, min(32767, int(sample_r * amp)))
            frames.extend(struct.pack("<hh", lv, rv))
        wf.writeframes(bytes(frames))


def _render_scene_segment(
    scene: Dict[str, Any],
    total_scenes: int,
    seg_audio: Path,
    duration: float,
    width: int,
    height: int,
    theme: str,
    work_dir: Path,
    idx: int,
) -> Path:
    sub_text = str(scene.get("subtitle_highlight") or scene.get("narration") or "")[:44]
    sub_png = generate_subtitle_overlay(sub_text, width, height, out_path=work_dir / f"sub_{idx:02d}.png")
    seg_mp4 = work_dir / f"clip_{idx:02d}.mp4"

    # Check if user bound a real (dewatermarked) video asset B-roll
    asset_path: Path | None = None
    asset_id = int(scene.get("asset_id") or 0)
    if asset_id > 0:
        with get_conn() as conn:
            row = conn.execute("SELECT file_path FROM assets WHERE id = ?", (asset_id,)).fetchone()
        if row and row["file_path"] and Path(row["file_path"]).exists():
            asset_path = Path(row["file_path"])

    if asset_path is not None:
        cmd = [
            "ffmpeg", "-y",
            "-stream_loop", "-1", "-i", str(asset_path),
            "-i", str(sub_png),
            "-i", str(seg_audio),
            "-filter_complex",
            f"[0:v]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1,eq=brightness=-0.05:contrast=1.04[bg];[bg][1:v]overlay=0:0[v]",
            "-map", "[v]", "-map", "2:a",
            "-t", f"{duration:.3f}",
            "-r", "24",
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
            str(seg_mp4),
        ]
    else:
        card_png = generate_scene_card(scene, total_scenes, width, height, theme=theme, out_path=work_dir / f"card_{idx:02d}.png")
        cmd = [
            "ffmpeg", "-y",
            "-loop", "1", "-t", f"{duration:.3f}", "-i", str(card_png),
            "-loop", "1", "-t", f"{duration:.3f}", "-i", str(sub_png),
            "-i", str(seg_audio),
            "-filter_complex",
            "[0:v][1:v]overlay=0:0,fade=t=in:st=0:d=0.25[v]",
            "-map", "[v]", "-map", "2:a",
            "-t", f"{duration:.3f}",
            "-r", "24",
            "-c:v", "libx264", "-tune", "stillimage", "-preset", "ultrafast", "-crf", "22", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
            str(seg_mp4),
        ]

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if res.returncode != 0 or not seg_mp4.exists():
        raise RuntimeError(f"分镜 #{idx} 合成失败: {res.stderr[-300:]}")
    return seg_mp4


async def compose_video_project(project_id: int) -> Dict[str, Any]:
    """Full pipeline: TTS -> SRT -> per-scene visual/B-roll + subtitle overlay -> concat -> BGM mix -> cover."""
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (project_id,)).fetchone()
    if not row:
        raise ValueError(f"视频项目 #{project_id} 不存在")
    proj = row_to_dict(row) or {}
    scenes = proj.get("scenes") or []
    if not isinstance(scenes, list) or not scenes:
        raise ValueError("视频分镜为空，请先生成分镜剧本")

    ratio = str(proj.get("aspect_ratio") or "9:16")
    width, height = RATIO_SIZES.get(ratio, (720, 1280))
    theme = str(proj.get("theme") or "vermilion")
    bgm_style = str(proj.get("bgm_style") or "tech_pulse")
    voice_id = str(proj.get("voice_id") or "zh-CN-YunxiNeural")
    speech_rate = str(proj.get("speech_rate") or "+6%")

    work_dir = RENDERS_DIR / f"proj_{project_id}_{uuid.uuid4().hex[:6]}"
    work_dir.mkdir(parents=True, exist_ok=True)

    # 1. Synthesize voiceover per scene & build aligned SRT
    tts_res = await synthesize_scenes_audio(scenes, voice_id, speech_rate, work_dir)
    seg_audios = [Path(p) for p in tts_res["segment_paths"]]
    seg_durs = tts_res["segment_durations"]
    total_dur = float(tts_res["total_duration"])

    # 2. Render each scene clip with overlayed CJK subtitle bar
    clip_paths: List[Path] = []
    for idx, sc in enumerate(scenes):
        clip = _render_scene_segment(
            scene=sc,
            total_scenes=len(scenes),
            seg_audio=seg_audios[idx],
            duration=seg_durs[idx],
            width=width,
            height=height,
            theme=theme,
            work_dir=work_dir,
            idx=idx + 1,
        )
        clip_paths.append(clip)

    # 3. Concat all clips
    concat_list = work_dir / "clips.txt"
    concat_list.write_text("\n".join(f"file '{c.resolve()}'" for c in clip_paths), encoding="utf-8")
    merged_mp4 = work_dir / "merged_no_bgm.mp4"
    subprocess.run(
        ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list), "-c", "copy", str(merged_mp4)],
        capture_output=True,
        timeout=45,
    )

    final_mp4 = RENDERS_DIR / f"final_proj_{project_id}.mp4"
    if bgm_style != "none":
        bgm_wav = work_dir / "bgm.wav"
        _generate_ambient_bgm(bgm_wav, total_dur, style=bgm_style)
        mix_cmd = [
            "ffmpeg", "-y",
            "-i", str(merged_mp4),
            "-i", str(bgm_wav),
            "-filter_complex",
            "[0:a]volume=1.0[va];[1:a]volume=0.11[ba];[va][ba]amix=inputs=2:duration=first:dropout_transition=2[aout]",
            "-map", "0:v", "-map", "[aout]",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
            str(final_mp4),
        ]
        res = subprocess.run(mix_cmd, capture_output=True, text=True, timeout=60)
        if res.returncode != 0 or not final_mp4.exists():
            # Fallback to no-BGM merged file
            final_mp4.write_bytes(merged_mp4.read_bytes())
    else:
        final_mp4.write_bytes(merged_mp4.read_bytes())

    # Persist top-level copies of voiceover & SRT in RENDERS_DIR for clean /media URLs
    audio_out = RENDERS_DIR / f"voice_proj_{project_id}.mp3"
    srt_out = RENDERS_DIR / f"sub_proj_{project_id}.srt"
    audio_out.write_bytes(Path(tts_res["voiceover_path"]).read_bytes())
    srt_out.write_bytes(Path(tts_res["srt_path"]).read_bytes())

    cover_path = COVERS_DIR / f"video_cover_proj_{project_id}.png"
    generate_cover(
        title=proj["title"],
        subtitle=proj.get("short_title") or "反同质化原创视频",
        badge={"douyin": "抖音竖版 9:16", "wechat_channels": "视频号 3:4", "bilibili": "B站横版 16:9"}.get(proj.get("target_platform", "douyin"), "原创成片"),
        ratio=ratio,
        theme=theme,
        out_path=cover_path,
    )

    info = probe_media(final_mp4)
    with get_conn() as conn:
        conn.execute(
            """
            UPDATE video_projects
            SET audio_path=?, srt_path=?, cover_path=?, video_path=?, duration_sec=?, width=?, height=?, status='rendered'
            WHERE id=?
            """,
            (
                str(audio_out),
                str(srt_out),
                str(cover_path),
                str(final_mp4),
                float(info.get("duration", total_dur)),
                int(info.get("width", width)),
                int(info.get("height", height)),
                project_id,
            ),
        )
        updated = conn.execute("SELECT * FROM video_projects WHERE id = ?", (project_id,)).fetchone()
    d = decorate_video_project(row_to_dict(updated) or {})
    d["tts_engines"] = tts_res["engines_used"]
    d["probe"] = info
    return d


def transcode_aspect_variant(src_video: Path, target_ratio: str, out_path: Path) -> Path:
    """Create platform-native aspect ratio variant with blurred-background fill (no cropping loss)."""
    w, h = RATIO_SIZES.get(target_ratio, (1280, 720))
    info = probe_media(src_video)
    if info["width"] == w and info["height"] == h:
        out_path.write_bytes(src_video.read_bytes())
        return out_path
    filter_complex = (
        f"[0:v]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},boxblur=20:2[bg];"
        f"[0:v]scale={w}:{h}:force_original_aspect_ratio=decrease[fg];"
        f"[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]"
    )
    cmd = [
        "ffmpeg", "-y", "-i", str(src_video),
        "-filter_complex", filter_complex,
        "-map", "[v]", "-map", "0:a?",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        str(out_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    if res.returncode != 0 or not out_path.exists():
        raise RuntimeError(f"画幅适配失败 ({target_ratio}): {res.stderr[-250:]}")
    return out_path


def decorate_video_project(proj: Dict[str, Any]) -> Dict[str, Any]:
    if not proj:
        return proj
    for key, prefix in [
        ("video_path", "/media/renders/"),
        ("audio_path", "/media/renders/"),
        ("srt_path", "/media/renders/"),
        ("cover_path", "/media/covers/"),
    ]:
        val = proj.get(key) or ""
        url_key = key.replace("_path", "_url")
        if val and Path(val).exists():
            proj[url_key] = f"{prefix}{Path(val).name}"
    return proj
