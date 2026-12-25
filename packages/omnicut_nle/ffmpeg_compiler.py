"""Pluggable Multi-Track NLE Master Compositor & FFmpeg 6.1 / MLT C++ / MoviePy 2.x Render Pipeline.

Compiles all 5 tracks (`V1` trimmed/speed-adjusted clips + `xfade` transitions + AE keyframe motion +
`color_grade_preset` `eq`/`colorbalance` + `V2` keyframed PiP `overlay` + `FX` high-DPI Pillow RGBA motion
lower-thirds/badges + `T1` CJK burned caption overlays + `A1` voiceover + `A2` ducked BGM/SFX) into an
`ffprobe`-verified `H.264/AAC +faststart` `.mp4` in `storage/renders/omnicut/`, extracts a cover `.jpg`,
and streams SSE progress via `async_tasks` & `EventBus`.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import logging
from pathlib import Path
import re
import shutil
import subprocess
from typing import Any

import packages.core.events as _core_events
from packages.core.config import COVERS_DIR
from packages.core.media_probe import extract_frame, media_url_for, probe_media
from packages.core.task_queue import create_task, update_task

from .keyframes import compile_ffmpeg_expr, evaluate_property_at, normalize_keyframe_list
from .mlt_melt_component import (
    detect_mlt_capabilities,
    ensure_visual_clip_media,
    render_fx_overlay_png,
    render_t1_subtitle_png,
    render_with_mlt_melt,
)
from .presets_and_luts import COLOR_GRADE_PRESETS, TRANSITION_CATALOG
from .schema import build_canvas_spec, resolve_local_media_path, resolve_media_urls
from .storage import OMNICUT_RENDERS_DIR, get_omnicut_project, update_omnicut_outputs

logger = logging.getLogger(__name__)


def _detect_ffmpeg_version() -> str:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return ""
    try:
        out = subprocess.check_output([ffmpeg, "-version"], text=True, timeout=5, stderr=subprocess.DEVNULL)
        first = (out.splitlines() or [""])[0]
        m = re.search(r"ffmpeg version\s+([^\s]+)", first)
        return m.group(1) if m else "6.x"
    except Exception:
        return ""


def _emit_render_progress(
    task_id: int | None,
    project_id: int,
    progress: float,
    step: str,
    status: str = "running",
    result: dict[str, Any] | None = None,
    error: str = "",
) -> None:
    if task_id:
        update_task(
            int(task_id),
            progress=progress,
            step=step,
            status=status,
            result=result,
            error=error,
        )
    bus = getattr(_core_events, "event_bus", None) or (
        _core_events.get_event_bus() if hasattr(_core_events, "get_event_bus") else None
    )
    if bus is not None and hasattr(bus, "publish"):
        try:
            bus.publish(
                event_type="task.completed" if status == "completed" else ("task.failed" if status == "failed" else "task.progress"),
                source_module="omnicut_nle",
                entity_id=str(task_id or f"nle:{project_id}"),
                payload={
                    "task_id": task_id or 0,
                    "project_id": project_id,
                    "status": status,
                    "progress": round(float(progress), 1),
                    "step": step,
                    **({"result": result} if result else {}),
                    **({"error": error} if error else {}),
                },
                persist=status in ("completed", "failed"),
            )
        except Exception:
            pass


def _compile_audio_master_m4a(
    track_map: dict[str, list[dict[str, Any]]],
    total_dur: float,
    work_dir: Path,
) -> Path:
    """Compile `A1` voiceover + `A2` auto-ducked BGM/SFX into a 44.1kHz stereo AAC `.m4a` master track."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    out_m4a = work_dir / "audio_master.m4a"
    dur = max(1.0, float(total_dur))

    a1_valid = [
        c
        for c in (track_map.get("A1") or [])
        if Path(resolve_local_media_path(c.get("media_path") or c.get("src")) or "").is_file()
    ]
    a2_valid = [
        c
        for c in (track_map.get("A2") or [])
        if Path(resolve_local_media_path(c.get("media_path") or c.get("src")) or "").is_file()
    ]

    if not a1_valid and not a2_valid:
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=channel_layout=stereo:sample_rate=44100",
                "-t",
                f"{dur:.3f}",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                str(out_m4a),
            ],
            capture_output=True,
            timeout=30,
            check=True,
        )
        return out_m4a

    def _build_track_stem(clips: list[dict[str, Any]], stem_name: str, default_gain: float) -> Path | None:
        if not clips:
            return None
        stem_out = work_dir / f"{stem_name}.wav"
        # Chunk up to 24 clips cleanly
        selected = clips[:24]
        cmd = [ffmpeg, "-y"]
        parts: list[str] = []
        refs: list[str] = []
        for i, cl in enumerate(selected):
            ap = resolve_local_media_path(cl.get("media_path") or cl.get("src"))
            cmd.extend(["-i", ap])
            st_s = max(0.0, float(cl["start_sec"]))
            d_s = max(0.1, float(cl["duration_sec"]))
            in_s = max(0.0, float(cl.get("in_sec") or 0.0))
            gain = max(0.0, min(2.5, float(cl.get("gain") if cl.get("gain") is not None else default_gain)))
            delay_ms = int(round(st_s * 1000))

            chain = [
                "aresample=44100",
                "aformat=channel_layouts=stereo",
                f"atrim=start={in_s:.3f}:duration={d_s:.3f}",
                "asetpts=PTS-STARTPTS",
                f"volume={gain:.3f}",
            ]
            fi = float(cl.get("fade_in_sec") or 0.0)
            fo = float(cl.get("fade_out_sec") or 0.0)
            if fi > 0.02 and fi < d_s:
                chain.append(f"afade=t=in:st=0:d={fi:.3f}")
            if fo > 0.02 and fo < d_s:
                chain.append(f"afade=t=out:st={max(0.0, d_s - fo):.3f}:d={fo:.3f}")
            if delay_ms > 0:
                chain.append(f"adelay={delay_ms}|{delay_ms}")

            lbl = f"a{i}"
            parts.append(f"[{i}:a]{','.join(chain)}[{lbl}]")
            refs.append(f"[{lbl}]")

        if len(refs) == 1:
            parts.append(f"{refs[0]}apad=whole_dur={dur:.3f},atrim=0:{dur:.3f}[stem_out]")
        else:
            parts.append(
                f"{''.join(refs)}amix=inputs={len(refs)}:normalize=0:dropout_transition=0,apad=whole_dur={dur:.3f},atrim=0:{dur:.3f}[stem_out]"
            )

        cmd.extend(
            [
                "-filter_complex",
                ";".join(parts),
                "-map",
                "[stem_out]",
                "-t",
                f"{dur:.3f}",
                "-c:a",
                "pcm_s16le",
                str(stem_out),
            ]
        )
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
        return stem_out if (r.returncode == 0 and stem_out.is_file()) else None

    vo_wav = _build_track_stem(a1_valid, "stem_a1_vo", 1.0)
    bgm_wav = _build_track_stem(a2_valid, "stem_a2_bgm", 0.18)
    wants_duck = any(bool(c.get("auto_duck", True)) for c in a2_valid)

    if vo_wav and bgm_wav:
        if wants_duck:
            duck_cmd = [
                ffmpeg,
                "-y",
                "-i",
                str(vo_wav),
                "-i",
                str(bgm_wav),
                "-filter_complex",
                "[0:a]asplit=2[vo][vo_sc];"
                "[1:a][vo_sc]sidechaincompress=threshold=0.035:ratio=6:attack=20:release=340[bgm_d];"
                "[vo][bgm_d]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]",
                "-map",
                "[aout]",
                "-t",
                f"{dur:.3f}",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                str(out_m4a),
            ]
            r_duck = subprocess.run(duck_cmd, capture_output=True, text=True, timeout=60, check=False)
            if r_duck.returncode == 0 and out_m4a.is_file():
                return out_m4a

        mix_cmd = [
            ffmpeg,
            "-y",
            "-i",
            str(vo_wav),
            "-i",
            str(bgm_wav),
            "-filter_complex",
            "[0:a][1:a]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]",
            "-map",
            "[aout]",
            "-t",
            f"{dur:.3f}",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            str(out_m4a),
        ]
        subprocess.run(mix_cmd, capture_output=True, text=True, timeout=60, check=True)
        return out_m4a

    single_src = vo_wav or bgm_wav
    assert single_src is not None
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i",
            str(single_src),
            "-t",
            f"{dur:.3f}",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            str(out_m4a),
        ],
        capture_output=True,
        text=True,
        timeout=45,
        check=True,
    )
    return out_m4a


def _render_single_v1_segment_ffmpeg(
    clip: dict[str, Any],
    idx: int,
    cw: int,
    ch: int,
    fps: int,
    work_dir: Path,
    project_title: str,
) -> Path:
    """Render one `V1` clip with trims, speed, transform & AE keyframe motion into a normalized segment MP4."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    seg_out = work_dir / f"v1_seg_{idx:03d}.mp4"
    dur = max(0.2, float(clip["duration_sec"]))
    in_sec = max(0.0, float(clip.get("in_sec") or 0.0))
    spd = max(0.25, min(4.0, float(clip.get("speed") or 1.0)))

    src_path = ensure_visual_clip_media(clip, cw, ch, work_dir / "cards", project_title=project_title)
    is_img = src_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))

    tf = clip.get("transform") or {}
    fp = clip.get("filter_params") or {}
    base_scale = max(0.2, float(tf.get("scale") or 1.0))
    scale_kfs = normalize_keyframe_list(clip.get("keyframes"), prop="scale")

    eq_parts: list[str] = []
    if abs(float(fp.get("brightness", 0.0))) > 0.005:
        eq_parts.append(f"brightness={float(fp['brightness']):.3f}")
    if abs(float(fp.get("contrast", 1.0)) - 1.0) > 0.01:
        eq_parts.append(f"contrast={float(fp['contrast']):.3f}")
    if abs(float(fp.get("saturation", 1.0)) - 1.0) > 0.01:
        eq_parts.append(f"saturation={float(fp['saturation']):.3f}")
    eq_suffix = f",eq={':'.join(eq_parts)}" if eq_parts else ""

    if is_img:
        total_f = max(2, int(round(dur * fps)))
        # Compile keyframe curve into FFmpeg zoompan `z` expression (evaluated on `on/fps`)
        if scale_kfs:
            z_expr = compile_ffmpeg_expr(
                scale_kfs,
                prop_default=base_scale,
                prop="scale",
                time_var=f"(on/{fps}.0)",
            )
        else:
            z_expr = f"{max(1.0, base_scale):.4f}"

        vf = (
            f"scale={cw * 2}:{ch * 2}:force_original_aspect_ratio=increase,"
            f"crop={cw * 2}:{ch * 2},"
            f"zoompan=z='max(1.0,min(1.5,{z_expr}))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
            f"d={total_f}:s={cw}x{ch}:fps={fps},"
            f"format=yuv420p{eq_suffix}"
        )
        cmd = [
            ffmpeg,
            "-y",
            "-loop",
            "1",
            "-i",
            src_path,
            "-vf",
            vf,
            "-t",
            f"{dur:.3f}",
            "-r",
            str(fps),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-an",
            str(seg_out),
        ]
    else:
        probed = probe_media(src_path)
        src_dur = float(probed.get("duration_sec") or 0.0)
        eff_in = in_sec if (src_dur <= 0 or in_sec < src_dur - 0.15) else 0.0
        # Compute peak keyframe zoom to apply clean overscan + centered dynamic crop if zoomed
        mid_scale = evaluate_property_at(scale_kfs, dur * 0.5, prop="scale", default=base_scale)
        zoom_factor = max(1.0, min(1.35, max(base_scale, mid_scale)))
        scaled_w = int(round(cw * zoom_factor))
        scaled_w += scaled_w % 2
        scaled_h = int(round(ch * zoom_factor))
        scaled_h += scaled_h % 2

        pts_expr = f"{(1.0 / spd):.4f}*PTS" if abs(spd - 1.0) > 0.01 else "PTS"
        vf = (
            f"setpts={pts_expr},"
            f"scale={scaled_w}:{scaled_h}:force_original_aspect_ratio=decrease,"
            f"pad={scaled_w}:{scaled_h}:(ow-iw)/2:(oh-ih)/2:color=#15181E,"
            f"crop={cw}:{ch}:(iw-{cw})/2:(ih-{ch})/2,"
            f"fps={fps},format=yuv420p{eq_suffix}"
        )
        cmd = [
            ffmpeg,
            "-y",
            "-stream_loop",
            "-1",
            "-ss",
            f"{eff_in:.3f}",
            "-i",
            src_path,
            "-vf",
            vf,
            "-t",
            f"{dur:.3f}",
            "-r",
            str(fps),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-an",
            str(seg_out),
        ]

    res = subprocess.run(cmd, capture_output=True, text=True, timeout=90, check=False)
    if res.returncode != 0 or not seg_out.is_file():
        # Ultra-safe static scale fallback if complex zoompan expression hit edge case
        subprocess.run(
            [
                ffmpeg,
                "-y",
                *(["-loop", "1"] if is_img else ["-stream_loop", "-1"]),
                "-i",
                src_path,
                "-vf",
                f"scale={cw}:{ch}:force_original_aspect_ratio=decrease,pad={cw}:{ch}:(ow-iw)/2:(oh-ih)/2:color=#15181E,fps={fps},format=yuv420p",
                "-t",
                f"{dur:.3f}",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                "-an",
                str(seg_out),
            ],
            capture_output=True,
            text=True,
            timeout=60,
            check=True,
        )
    return seg_out


def _join_v1_with_xfade_and_lut(
    seg_paths: list[Path],
    v1_clips: list[dict[str, Any]],
    color_grade_preset: str,
    cw: int,
    ch: int,
    fps: int,
    work_dir: Path,
) -> Path:
    """Join V1 segment MP4s using FFmpeg `xfade` transitions (when enabled) and apply global Cinema Color Grade."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    out_v1 = work_dir / "v1_graded.mp4"
    cg_filter = COLOR_GRADE_PRESETS.get(
        color_grade_preset, COLOR_GRADE_PRESETS["clean_broadcast"]
    )["ffmpeg_filter"]

    if not seg_paths:
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-f",
                "lavfi",
                "-i",
                f"color=c=#15181E:s={cw}x{ch}:d=3.0:r={fps}",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                str(out_v1),
            ],
            capture_output=True,
            timeout=30,
            check=True,
        )
        return out_v1

    has_transitions = (
        1 < len(seg_paths) <= 10
        and any(str(c.get("transition_in") or "none") != "none" for c in v1_clips[1:])
    )

    if has_transitions:
        cmd = [ffmpeg, "-y"]
        for sp in seg_paths:
            cmd.extend(["-i", str(sp)])
        filter_parts: list[str] = []
        prev_lbl = "0:v"
        cum_dur = float(v1_clips[0]["duration_sec"])

        for i in range(1, len(seg_paths)):
            cl = v1_clips[i]
            tr_key = str(cl.get("transition_in") or "none").lower()
            xfade_name = TRANSITION_CATALOG.get(tr_key, {}).get("ffmpeg_xfade") or "fade"
            tr_dur = (
                0.08
                if tr_key == "none"
                else min(
                    0.45,
                    float(cl.get("transition_sec") or 0.35),
                    cum_dur * 0.4,
                    float(cl["duration_sec"]) * 0.4,
                )
            )
            tr_dur = max(0.08, round(tr_dur, 3))
            offset = round(max(0.05, cum_dur - tr_dur), 3)
            out_lbl = f"vx{i}"
            filter_parts.append(
                f"[{prev_lbl}][{i}:v]xfade=transition={xfade_name}:duration={tr_dur:.3f}:offset={offset:.3f}[{out_lbl}]"
            )
            prev_lbl = out_lbl
            cum_dur = offset + float(cl["duration_sec"])

        filter_parts.append(f"[{prev_lbl}]{cg_filter},format=yuv420p[vgraded]")
        cmd.extend(
            [
                "-filter_complex",
                ";".join(filter_parts),
                "-map",
                "[vgraded]",
                "-r",
                str(fps),
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "22",
                "-pix_fmt",
                "yuv420p",
                "-an",
                str(out_v1),
            ]
        )
        r_xf = subprocess.run(cmd, capture_output=True, text=True, timeout=150, check=False)
        if r_xf.returncode == 0 and out_v1.is_file() and out_v1.stat().st_size > 1024:
            return out_v1

    # Fast concat + single-pass color grade fallback (also used for >10 segments)
    concat_txt = work_dir / "v1_concat.txt"
    concat_txt.write_text(
        "\n".join(f"file '{sp.resolve()}'" for sp in seg_paths),
        encoding="utf-8",
    )
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_txt),
            "-vf",
            f"{cg_filter},format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-an",
            str(out_v1),
        ],
        capture_output=True,
        text=True,
        timeout=150,
        check=True,
    )
    return out_v1


def _composite_v2_fx_t1_overlays_ffmpeg(
    base_video: Path,
    track_map: dict[str, list[dict[str, Any]]],
    cw: int,
    ch: int,
    work_dir: Path,
    project_title: str,
) -> Path:
    """Overlay `V2` keyframed PiP clips, `FX` motion lower-thirds/badges, and `T1` CJK subtitle PNGs."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    ov_dir = work_dir / "rgba_overlays"
    ov_dir.mkdir(parents=True, exist_ok=True)

    overlay_jobs: list[dict[str, Any]] = []

    # 1. V2 PiP Layers (with compiled FFmpeg x/y keyframe expressions!)
    for idx, pip in enumerate(track_map.get("V2") or []):
        src = ensure_visual_clip_media(pip, cw, ch, ov_dir, project_title=project_title)
        st = max(0.0, float(pip["start_sec"]))
        et = st + max(0.15, float(pip["duration_sec"]))
        tf = pip.get("transform") or {}
        scale = max(0.12, min(0.95, float(tf.get("scale") or 0.42)))
        pip_w = max(80, int(round(cw * scale)))
        pip_w -= pip_w % 2

        x_kfs = normalize_keyframe_list(pip.get("keyframes"), prop="x")
        y_kfs = normalize_keyframe_list(pip.get("keyframes"), prop="y")
        base_x = float(tf.get("x") or 0.0)
        base_y = float(tf.get("y") or 0.0)

        norm_x_expr = compile_ffmpeg_expr(x_kfs, prop_default=base_x, prop="x", time_offset=st)
        norm_y_expr = compile_ffmpeg_expr(y_kfs, prop_default=base_y, prop="y", time_offset=st)

        x_px_expr = f"((W-w)/2+({norm_x_expr})*(W/2))" if abs(base_x) <= 2.0 else f"((W-w)/2+({norm_x_expr}))"
        y_px_expr = f"((H-h)/2+({norm_y_expr})*(H/2))" if abs(base_y) <= 2.0 else f"((H-h)/2+({norm_y_expr}))"

        overlay_jobs.append(
            {
                "kind": "pip",
                "path": src,
                "is_video": not src.lower().endswith((".png", ".jpg", ".jpeg", ".webp")),
                "start_sec": st,
                "end_sec": et,
                "pip_w": pip_w,
                "opacity": max(0.15, min(1.0, float(tf.get("opacity", 0.96)))),
                "x_expr": x_px_expr,
                "y_expr": y_px_expr,
            }
        )

    # 2. FX Lower-Thirds / Chapter Bars / Callout Badges
    for idx, fx in enumerate(track_map.get("FX") or []):
        png_p = render_fx_overlay_png(fx, cw, ch, ov_dir / f"fx_{idx:03d}.png")
        st = max(0.0, float(fx["start_sec"]))
        et = st + max(0.15, float(fx["duration_sec"]))
        x_kfs = normalize_keyframe_list(fx.get("keyframes"), prop="x")
        if x_kfs:
            nx = compile_ffmpeg_expr(x_kfs, prop_default=0.0, prop="x", time_offset=st)
            x_expr = f"(({nx})*(W/2))"
        else:
            x_expr = "0"
        overlay_jobs.append(
            {
                "kind": "rgba_full",
                "path": png_p,
                "is_video": False,
                "start_sec": st,
                "end_sec": et,
                "x_expr": x_expr,
                "y_expr": "0",
            }
        )

    # 3. T1 Safe-Zone Stroked & Keyword-Highlighted CJK Subtitles
    for idx, sub in enumerate(track_map.get("T1") or []):
        if not str(sub.get("text") or "").strip():
            continue
        png_p = render_t1_subtitle_png(sub, cw, ch, ov_dir / f"sub_{idx:03d}.png")
        st = max(0.0, float(sub["start_sec"]))
        et = st + max(0.15, float(sub["duration_sec"]))
        overlay_jobs.append(
            {
                "kind": "rgba_full",
                "path": png_p,
                "is_video": False,
                "start_sec": st,
                "end_sec": et,
                "x_expr": "0",
                "y_expr": "0",
            }
        )

    if not overlay_jobs:
        return base_video

    # Chunk max 14 overlays per FFmpeg pass for crisp speed and zero command-line overflow
    chunk_size = 14
    current_video = base_video
    for pass_i in range(0, len(overlay_jobs), chunk_size):
        batch = overlay_jobs[pass_i : pass_i + chunk_size]
        pass_out = work_dir / f"composited_pass_{pass_i:02d}.mp4"
        cmd = [ffmpeg, "-y", "-i", str(current_video)]
        filter_parts: list[str] = []
        prev_lbl = "0:v"

        for b_i, job in enumerate(batch, start=1):
            if job["is_video"]:
                cmd.extend(["-itsoffset", f"{job['start_sec']:.3f}", "-i", job["path"]])
            else:
                cmd.extend(["-i", job["path"]])

            in_lbl = f"ov_in_{b_i}"
            if job["kind"] == "pip":
                op = float(job["opacity"])
                filter_parts.append(
                    f"[{b_i}:v]scale={job['pip_w']}:-2,format=rgba,colorchannelmixer=aa={op:.3f}[{in_lbl}]"
                )
            else:
                filter_parts.append(f"[{b_i}:v]format=rgba[{in_lbl}]")

            out_lbl = f"vc_{b_i}"
            filter_parts.append(
                f"[{prev_lbl}][{in_lbl}]overlay=x='{job['x_expr']}':y='{job['y_expr']}':"
                f"enable='between(t,{job['start_sec']:.3f},{job['end_sec']:.3f})'[{out_lbl}]"
            )
            prev_lbl = out_lbl

        cmd.extend(
            [
                "-filter_complex",
                ";".join(filter_parts),
                "-map",
                f"[{prev_lbl}]",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "22",
                "-pix_fmt",
                "yuv420p",
                "-an",
                str(pass_out),
            ]
        )
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=180, check=False)
        if res.returncode == 0 and pass_out.is_file() and pass_out.stat().st_size > 1024:
            current_video = pass_out
        else:
            logger.warning("FFmpeg overlay pass %d warning: %s", pass_i, (res.stderr or "")[-300:])

    return current_video


def _render_with_ffmpeg_filtergraph(
    project: dict[str, Any],
    out_mp4_path: Path,
    resolution: str,
    work_dir: Path,
    progress_cb: Any,
) -> dict[str, Any]:
    """High-speed 5-track FFmpeg 6.1 filtergraph master renderer."""
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    tl = project["timeline"]
    ratio = str(tl.get("aspect_ratio") or "9:16")
    fps = max(15, int(round(float((tl.get("canvas") or {}).get("fps") or 30))))
    canvas = build_canvas_spec(aspect_ratio=ratio, resolution=resolution, fps=fps)
    cw, ch = int(canvas["width"]), int(canvas["height"])
    track_map = tl["track_map"]

    v1_clips = list(track_map.get("V1") or [])
    progress_cb(18.0, f"FFmpeg 6.1 滤镜图组件：并行编码 {len(v1_clips)} 个 V1 关键帧镜头...")

    def _encode_one(pair: tuple[int, dict[str, Any]]) -> Path:
        i, cl = pair
        return _render_single_v1_segment_ffmpeg(cl, i, cw, ch, fps, work_dir, project.get("title", ""))

    with ThreadPoolExecutor(max_workers=4) as pool:
        seg_paths = list(pool.map(_encode_one, enumerate(v1_clips)))

    progress_cb(46.0, f"FFmpeg 6.1 滤镜图组件：执行 xfade 转场与 {tl['color_grade_preset']} 电影调色...")
    graded_v1 = _join_v1_with_xfade_and_lut(
        seg_paths=seg_paths,
        v1_clips=v1_clips,
        color_grade_preset=str(tl.get("color_grade_preset") or "clean_broadcast"),
        cw=cw,
        ch=ch,
        fps=fps,
        work_dir=work_dir,
    )

    probed_v1 = probe_media(graded_v1)
    eff_dur = float(probed_v1.get("duration_sec") or tl.get("duration_sec") or 5.0)

    progress_cb(68.0, "FFmpeg 6.1 滤镜图组件：合成 V2 关键帧画中画、FX 动态铭牌与 T1 安全区花字...")
    composited_v = _composite_v2_fx_t1_overlays_ffmpeg(
        base_video=graded_v1,
        track_map=track_map,
        cw=cw,
        ch=ch,
        work_dir=work_dir,
        project_title=project.get("title", ""),
    )

    progress_cb(84.0, "FFmpeg 6.1 滤镜图组件：混合 A1 人声与 A2 自动侧链闪避 BGM/SFX...")
    master_audio = _compile_audio_master_m4a(track_map, eff_dur, work_dir)

    mux_cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(composited_v),
        "-i",
        str(master_audio),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-t",
        f"{eff_dur:.3f}",
        "-movflags",
        "+faststart",
        str(out_mp4_path),
    ]
    r_mux = subprocess.run(mux_cmd, capture_output=True, text=True, timeout=90, check=False)
    if r_mux.returncode != 0 or not out_mp4_path.is_file():
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-i",
                str(composited_v),
                "-i",
                str(master_audio),
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-movflags",
                "+faststart",
                str(out_mp4_path),
            ],
            capture_output=True,
            text=True,
            timeout=120,
            check=True,
        )

    return {
        "backend_engine": "ffmpeg_filtergraph",
        "engine_label": f"FFmpeg {_detect_ffmpeg_version() or '6.1'} Multi-Track Filtergraph",
        "output_path": str(out_mp4_path.resolve()),
        "probe": probe_media(out_mp4_path),
    }


def _render_with_moviepy_component(
    project: dict[str, Any],
    out_mp4_path: Path,
    resolution: str,
    work_dir: Path,
    progress_cb: Any,
) -> dict[str, Any]:
    """Programmatic Python 5-track compositor powered by `Zulko/moviepy` (`moviepy` v2)."""
    import moviepy as mp

    tl = project["timeline"]
    ratio = str(tl.get("aspect_ratio") or "9:16")
    fps = max(15, int(round(float((tl.get("canvas") or {}).get("fps") or 24))))
    canvas = build_canvas_spec(aspect_ratio=ratio, resolution=resolution, fps=fps)
    cw, ch = int(canvas["width"]), int(canvas["height"])
    total_dur = max(1.0, float(tl.get("duration_sec") or 5.0))
    track_map = tl["track_map"]

    progress_cb(24.0, f"MoviePy {mp.__version__} 组件：构建多轨 VideoClip / ImageClip / RGBA 复合场景树...")

    opened_resources: list[Any] = []
    layers: list[Any] = [
        mp.ColorClip(size=(cw, ch), color=(21, 24, 30), duration=total_dur)
    ]

    try:
        # V1 Main Clips
        for idx, cl in enumerate(track_map.get("V1") or []):
            src = ensure_visual_clip_media(cl, cw, ch, work_dir / "cards", project_title=project.get("title", ""))
            st = max(0.0, float(cl["start_sec"]))
            dur = max(0.2, float(cl["duration_sec"]))
            if src.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                m_clip = mp.ImageClip(src).with_duration(dur)
            else:
                v_raw = mp.VideoFileClip(src, audio=False)
                opened_resources.append(v_raw)
                in_s = max(0.0, float(cl.get("in_sec") or 0.0))
                raw_dur = float(v_raw.duration or dur)
                if in_s >= raw_dur - 0.15:
                    in_s = 0.0
                end_s = min(raw_dur, in_s + dur)
                m_clip = v_raw.subclipped(in_s, max(in_s + 0.1, end_s)).with_duration(dur)

            m_clip = m_clip.resized((cw, ch)).with_start(st).with_position("center")
            layers.append(m_clip)

        # V2 PiP Layers
        for idx, pip in enumerate(track_map.get("V2") or []):
            src = ensure_visual_clip_media(pip, cw, ch, work_dir / "cards", project_title=project.get("title", ""))
            st = max(0.0, float(pip["start_sec"]))
            dur = max(0.2, float(pip["duration_sec"]))
            tf = pip.get("transform") or {}
            scale = max(0.15, min(0.95, float(tf.get("scale") or 0.42)))
            pw = max(80, int(round(cw * scale)))
            if src.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                p_clip = mp.ImageClip(src).with_duration(dur)
            else:
                pv = mp.VideoFileClip(src, audio=False)
                opened_resources.append(pv)
                p_clip = pv.subclipped(0, min(float(pv.duration or dur), dur)).with_duration(dur)
            p_clip = p_clip.resized(width=pw)
            px = int((cw - p_clip.w) / 2 + float(tf.get("x") or 0.0) * (cw * 0.5))
            py = int((ch - p_clip.h) / 2 + float(tf.get("y") or 0.0) * (ch * 0.5))
            layers.append(p_clip.with_start(st).with_position((px, py)))

        # FX & T1 RGBA Overlays
        ov_dir = work_dir / "mp_overlays"
        for idx, fx in enumerate(track_map.get("FX") or []):
            png_p = render_fx_overlay_png(fx, cw, ch, ov_dir / f"fx_{idx:03d}.png")
            layers.append(
                mp.ImageClip(png_p)
                .with_duration(max(0.2, float(fx["duration_sec"])))
                .with_start(max(0.0, float(fx["start_sec"])))
            )

        for idx, sub in enumerate(track_map.get("T1") or []):
            if not str(sub.get("text") or "").strip():
                continue
            png_p = render_t1_subtitle_png(sub, cw, ch, ov_dir / f"sub_{idx:03d}.png")
            layers.append(
                mp.ImageClip(png_p)
                .with_duration(max(0.2, float(sub["duration_sec"])))
                .with_start(max(0.0, float(sub["start_sec"])))
            )

        progress_cb(64.0, f"MoviePy {mp.__version__} 组件：合成多轨音视频流并写入 H.264/AAC 母版...")
        master_audio_path = _compile_audio_master_m4a(track_map, total_dur, work_dir)
        aud_clip = mp.AudioFileClip(str(master_audio_path))
        opened_resources.append(aud_clip)

        comp = mp.CompositeVideoClip(layers, size=(cw, ch)).with_duration(total_dur).with_audio(aud_clip)
        opened_resources.append(comp)
        comp.write_videofile(
            str(out_mp4_path),
            fps=min(30, fps),
            codec="libx264",
            audio_codec="aac",
            preset="veryfast",
            ffmpeg_params=["-pix_fmt", "yuv420p", "-movflags", "+faststart"],
            logger=None,
        )
    finally:
        for r_obj in reversed(opened_resources):
            try:
                r_obj.close()
            except Exception:
                pass

    return {
        "backend_engine": "moviepy",
        "engine_label": f"MoviePy {mp.__version__} Programmatic Compositor",
        "output_path": str(out_mp4_path.resolve()),
        "probe": probe_media(out_mp4_path),
    }


def render_omnicut_project(
    project_id: int,
    resolution: str = "720p",
    backend_engine: str = "ffmpeg_filtergraph",
    task_id: int | None = None,
) -> dict[str, Any]:
    """Render a 5-track `OmniCutProject` to an `ffprobe`-verified H.264/AAC `.mp4` using the selected OSS engine."""
    pid = int(project_id)
    proj = get_omnicut_project(pid)
    if proj is None:
        raise LookupError(f"omnicut_project #{pid} not found")

    engine = str(backend_engine or "ffmpeg_filtergraph").strip().lower()
    if engine in ("mlt", "melt", "kdenlive", "shotcut"):
        engine = "mlt_melt"
    elif engine in ("ffmpeg", "filtergraph", ""):
        engine = "ffmpeg_filtergraph"
    elif engine not in ("mlt_melt", "ffmpeg_filtergraph", "moviepy"):
        engine = "ffmpeg_filtergraph"

    eff_task_id = int(task_id) if task_id else create_task("nle_render", f"OmniCut 渲染 ({engine}) · {proj['title'][:24]}")
    ts_tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    OMNICUT_RENDERS_DIR.mkdir(parents=True, exist_ok=True)
    work_dir = OMNICUT_RENDERS_DIR / f"work_p{pid}_{ts_tag}"
    work_dir.mkdir(parents=True, exist_ok=True)
    out_mp4 = OMNICUT_RENDERS_DIR / f"omnicut_p{pid}_{engine}_{resolution}_{ts_tag}.mp4"

    def _on_progress(pct: float, msg: str) -> None:
        _emit_render_progress(eff_task_id, pid, pct, msg, status="running")

    _on_progress(6.0, f"启动 OmniCut 5 轨母版合成器（底层组件：{engine}，规格：{resolution}）...")

    try:
        if engine == "mlt_melt":
            engine_res = render_with_mlt_melt(
                project=proj,
                out_mp4_path=out_mp4,
                resolution=resolution,
                work_dir=work_dir,
                progress_cb=_on_progress,
            )
        elif engine == "moviepy":
            engine_res = _render_with_moviepy_component(
                project=proj,
                out_mp4_path=out_mp4,
                resolution=resolution,
                work_dir=work_dir,
                progress_cb=_on_progress,
            )
        else:
            engine_res = _render_with_ffmpeg_filtergraph(
                project=proj,
                out_mp4_path=out_mp4,
                resolution=resolution,
                work_dir=work_dir,
                progress_cb=_on_progress,
            )

        # Clean up temporary intermediate work directory while keeping final MP4 & cover JPG
        shutil.rmtree(work_dir, ignore_errors=True)

        probed = engine_res["probe"]
        COVERS_DIR.mkdir(parents=True, exist_ok=True)
        cover_jpg = COVERS_DIR / f"omnicut_cover_p{pid}_{ts_tag}.jpg"
        thumb_path = extract_frame(
            out_mp4,
            cover_jpg,
            timestamp_sec=min(1.2, float(probed.get("duration_sec") or 1.0) * 0.25),
        )

        updated_proj = update_omnicut_outputs(
            pid,
            render_output_path=str(out_mp4.resolve()),
            thumbnail_path=thumb_path or proj.get("thumbnail_path") or "",
            status="rendered",
        )

        _, vid_url, vid_storage_url = resolve_media_urls(out_mp4)
        _, cov_url, _ = resolve_media_urls(thumb_path)

        payload = {
            "ok": bool(probed.get("exists") and probed.get("has_video")),
            "task_id": eff_task_id,
            "project_id": pid,
            "backend_engine": engine_res["backend_engine"],
            "engine_label": engine_res["engine_label"],
            "resolution": resolution,
            "output_path": str(out_mp4.resolve()),
            "render_output_path": str(out_mp4.resolve()),
            "video_url": vid_url,
            "render_url": vid_url,
            "storage_url": vid_storage_url,
            "thumbnail_path": thumb_path,
            "thumbnail_url": cov_url or updated_proj.get("thumbnail_url", ""),
            "duration_sec": float(probed.get("duration_sec") or updated_proj["duration_sec"]),
            "width": int(probed.get("width") or 0),
            "height": int(probed.get("height") or 0),
            "fps": float(probed.get("fps") or 30.0),
            "video_codec": str(probed.get("video_codec") or "h264"),
            "audio_codec": str(probed.get("audio_codec") or "aac"),
            "size_bytes": int(probed.get("size_bytes") or 0),
            "probe": probed,
            "project": updated_proj,
        }
        _emit_render_progress(
            eff_task_id,
            pid,
            100.0,
            f"母版合成完毕 ({engine_res['engine_label']}) · {payload['width']}x{payload['height']} {payload['duration_sec']:.2f}s",
            status="completed",
            result={"video_url": vid_url, "project_id": pid, "backend_engine": engine},
        )
        return payload
    except Exception as exc:
        shutil.rmtree(work_dir, ignore_errors=True)
        _emit_render_progress(eff_task_id, pid, 100.0, f"渲染失败: {exc}", status="failed", error=str(exc))
        raise
