"""FFmpeg smart scene-cut detection, highlight B-roll shot slicer, and non-blocking audio + SRT extractor."""

from __future__ import annotations

import json
import os
import re
import subprocess
import uuid
from pathlib import Path
from typing import Any

from packages.core.database import row_to_dict
from packages.core.media_probe import extract_frame, media_url_for, probe_media

from .storage_repo import (
    ASSETS_DIR,
    BROLL_DIR,
    COVERS_DIR,
    db_cursor,
    get_material_item,
    normalize_tags,
    register_harvested_material,
    update_material_tracks,
)
from .ytdlp_engine import _render_audio_cover_jpg, write_cues_to_srt

_SHOT_ROLE_LABELS = (
    "开场视觉钩子镜",
    "痛点叙事递进镜",
    "核心特写实证镜",
    "节奏转折高潮镜",
    "氛围收束空镜",
)

_SPEECH_BEAT_TEMPLATES = (
    "开场强钩子切入，直击核心悬念",
    "承接痛点场景，展开背景对比",
    "摆出关键实证与核心事实细节",
    "方法论拆解与实操动作演示",
    "观点升华转折，强化记忆锚点",
    "核心结论收束与评论互动引导",
)


def _shot_role(idx: int, total: int) -> str:
    if idx == 0:
        return _SHOT_ROLE_LABELS[0]
    if idx == total - 1 and total >= 2:
        return _SHOT_ROLE_LABELS[-1]
    ratio = idx / max(1, total - 1)
    if ratio < 0.38:
        return _SHOT_ROLE_LABELS[1]
    if ratio < 0.72:
        return _SHOT_ROLE_LABELS[2]
    return _SHOT_ROLE_LABELS[3]


def _resolve_source_media(
    asset_id: int | None = None,
    input_path: str | Path | None = None,
) -> tuple[Path, dict[str, Any]]:
    """Resolve input media path and associated DB record from `asset_id` or `input_path`."""
    meta: dict[str, Any] = {}
    if asset_id is not None and int(asset_id) > 0:
        item = get_material_item(int(asset_id), by_media_asset_id=True)
        if item:
            meta = item
            fp = str(item.get("file_path") or "")
            if fp and Path(fp).is_file():
                return Path(fp), meta
        with db_cursor() as cur:
            row = cur.execute("SELECT * FROM media_assets WHERE id = ? LIMIT 1", (int(asset_id),)).fetchone()
        if row:
            d = row_to_dict(row) or {}
            meta = d
            fp = str(d.get("file_path") or "")
            if fp and Path(fp).is_file():
                return Path(fp), meta
        if not input_path:
            raise FileNotFoundError(f"未找到有效素材文件 (asset_id={asset_id})")

    if input_path:
        p = Path(input_path)
        if not p.is_file():
            raise FileNotFoundError(f"输入媒体文件不存在: {p}")
        if not meta:
            with db_cursor() as cur:
                row = cur.execute(
                    "SELECT * FROM broll_library WHERE file_path = ? ORDER BY id DESC LIMIT 1",
                    (str(p),),
                ).fetchone()
                if row:
                    meta = row_to_dict(row) or {}
        return p, meta

    raise ValueError("必须提供 asset_id 或 input_path 参数")


def detect_ffmpeg_scene_cuts(
    video_path: Path | str,
    duration_sec: float,
    *,
    threshold: float = 0.28,
    min_shot_sec: float = 1.8,
) -> list[float]:
    """Run FFmpeg `select='gt(scene,THRESHOLD)',showinfo` to detect visual cut timestamps."""
    safe_thresh = max(0.05, min(0.90, float(threshold)))
    safe_min = max(0.5, float(min_shot_sec))
    cuts: list[float] = [0.0]

    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        str(video_path),
        "-filter:v",
        f"select='gt(scene,{safe_thresh:.3f})',showinfo",
        "-an",
        "-f",
        "null",
        "-",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        for line in (proc.stderr or "").splitlines():
            if "pts_time:" not in line:
                continue
            m = re.search(r"pts_time:\s*([0-9.]+)", line)
            if not m:
                continue
            ts = round(float(m.group(1)), 3)
            if ts - cuts[-1] >= safe_min and (duration_sec - ts) >= min(safe_min, 1.0):
                cuts.append(ts)
    except (OSError, subprocess.SubprocessError):
        pass

    return cuts


def slice_video_into_shots(
    asset_id: int | None = None,
    input_path: str | Path | None = None,
    threshold: float = 0.28,
    min_shot_sec: float = 1.8,
    max_shots: int = 6,
    mute_audio: bool = False,
) -> dict[str, Any]:
    """Detect scene cuts (with uniform fallback) and slice video into standalone H.264 B-roll shots."""
    src_path, src_meta = _resolve_source_media(asset_id=asset_id, input_path=input_path)
    src_probe = probe_media(src_path)
    if not src_probe.get("exists") or not src_probe.get("has_video"):
        raise ValueError(f"输入文件不含有效视频轨道: {src_path}")

    duration_sec = float(src_probe.get("duration_sec") or 0.0)
    if duration_sec <= 0.1:
        raise ValueError(f"视频时长异常 ({duration_sec}s): {src_path}")

    safe_min_shot = max(0.6, float(min_shot_sec or 1.8))
    safe_max_shots = max(1, min(24, int(max_shots or 6)))
    has_audio = bool(src_probe.get("has_audio"))

    cuts = detect_ffmpeg_scene_cuts(
        src_path,
        duration_sec,
        threshold=threshold,
        min_shot_sec=safe_min_shot,
    )

    spans: list[tuple[float, float]] = []
    if len(cuts) >= 2:
        cut_method = "ffmpeg_scene_detect"
        for i, st in enumerate(cuts):
            ed = cuts[i + 1] if i + 1 < len(cuts) else duration_sec
            if ed - st >= max(0.5, safe_min_shot * 0.6):
                spans.append((round(st, 3), round(ed, 3)))
    else:
        cut_method = "uniform_fallback"
        if duration_sec < safe_min_shot * 1.6 or safe_max_shots == 1:
            spans = [(0.0, round(duration_sec, 3))]
        else:
            n_segs = max(2, min(safe_max_shots, int(duration_sec // safe_min_shot) or 2))
            step = duration_sec / n_segs
            spans = [
                (round(i * step, 3), round(duration_sec if i == n_segs - 1 else (i + 1) * step, 3))
                for i in range(n_segs)
            ]
            cuts = [s[0] for s in spans]

    # Sample evenly across timeline if detected spans exceed max_shots
    if len(spans) > safe_max_shots:
        indices = [int(round(i * (len(spans) - 1) / max(1, safe_max_shots - 1))) for i in range(safe_max_shots)]
        dedup_idx: list[int] = []
        for ix in indices:
            if ix not in dedup_idx:
                dedup_idx.append(ix)
        spans = [spans[ix] for ix in dedup_idx]

    base_title = str(src_meta.get("title") or src_path.stem).strip()[:100]
    platform = str(src_meta.get("source_platform") or "local")
    source_url = str(src_meta.get("source_url") or "")
    parent_asset_id = int(src_meta.get("media_asset_id") or src_meta.get("id") or (asset_id or 0))
    base_tags = normalize_tags(src_meta.get("tags") or [])

    batch_uid = uuid.uuid4().hex[:6]
    clean_stem = re.sub(r"[^a-zA-Z0-9_-]", "", src_path.stem)[:20] or "clip"

    shots: list[dict[str, Any]] = []
    for idx, (st, ed) in enumerate(spans):
        seg_dur = min(20.0, max(0.5, ed - st))
        shot_name = f"shot_{clean_stem}_s{idx + 1:02d}_{batch_uid}"
        out_mp4 = BROLL_DIR / f"{shot_name}.mp4"
        out_jpg = COVERS_DIR / f"{shot_name}.jpg"

        ff_cmd: list[str] = [
            "ffmpeg",
            "-y",
            "-ss",
            f"{st:.3f}",
            "-i",
            str(src_path),
            "-t",
            f"{seg_dur:.3f}",
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
        ]
        if mute_audio or not has_audio:
            ff_cmd.append("-an")
        else:
            ff_cmd.extend(["-c:a", "aac", "-b:a", "128k"])
        ff_cmd.extend(["-movflags", "+faststart", str(out_mp4)])

        res = subprocess.run(ff_cmd, capture_output=True, text=True, timeout=45)
        if res.returncode != 0 or not out_mp4.is_file() or out_mp4.stat().st_size < 512:
            continue

        extract_frame(out_mp4, out_jpg, timestamp_sec=min(0.4, seg_dur * 0.35))
        role = _shot_role(idx, len(spans))
        shot_title = f"{base_title} [镜头 {idx + 1}/{len(spans)} · {role}]"

        rec = register_harvested_material(
            title=shot_title,
            source_platform=platform,
            source_provider="ffmpeg_shot_slicer",
            source_url=source_url,
            asset_type="video",
            category="shot_slice",
            file_path=out_mp4,
            cover_path=out_jpg if out_jpg.is_file() else None,
            watermark_removed=int(src_meta.get("watermark_removed") or 0),
            tags=normalize_tags([*base_tags, "shot_slice", f"shot_{idx + 1}", role]),
            metadata={
                "parent_asset_id": parent_asset_id,
                "shot_index": idx + 1,
                "total_shots": len(spans),
                "start_sec": st,
                "end_sec": round(st + seg_dur, 3),
                "narrative_role": role,
                "cut_method": cut_method,
                "threshold": threshold,
                "muted": bool(mute_audio or not has_audio),
            },
        )
        rec["shot_index"] = idx + 1
        rec["start_sec"] = st
        rec["end_sec"] = round(st + seg_dur, 3)
        rec["narrative_role"] = role
        shots.append(rec)

    if not shots:
        raise RuntimeError(f"FFmpeg 镜头切分未生成有效片段: {src_path}")

    return {
        "ok": True,
        "source_asset_id": parent_asset_id,
        "source_path": str(src_path),
        "source_duration_sec": round(duration_sec, 3),
        "cut_method": cut_method,
        "threshold": threshold,
        "cut_timestamps": cuts,
        "shot_count": len(shots),
        "shots": shots,
        "items": shots,
    }


# ---------------------------------------------------------------------------
# Non-Blocking Audio (.mp3) & Subtitle (.srt / .vtt) Extractor
# ---------------------------------------------------------------------------


def _find_local_whisper_snapshot() -> Path | None:
    """Locate an already-cached local faster-whisper snapshot without downloading weights."""
    roots = [
        Path.home() / ".cache" / "huggingface" / "hub",
        Path("/root/.cache/huggingface/hub"),
        Path(os.environ["HF_HOME"]) / "hub" if os.environ.get("HF_HOME") else None,
    ]
    for root in roots:
        if not root:
            continue
        try:
            if not root.is_dir():
                continue
            for pat in ("models--Systran--faster-whisper-*", "models--guillaumekln--faster-whisper-*"):
                for mdir in sorted(root.glob(pat)):
                    snaps = mdir / "snapshots"
                    if not snaps.is_dir():
                        continue
                    for snap in snaps.iterdir():
                        if snap.is_dir() and (snap / "model.bin").is_file():
                            return snap
        except OSError:
            continue
    return None


def _try_offline_whisper(audio_path: Path) -> list[dict[str, Any]]:
    snap = _find_local_whisper_snapshot()
    if not snap:
        return []
    try:
        from faster_whisper import WhisperModel  # type: ignore

        model = WhisperModel(str(snap), device="cpu", compute_type="int8", local_files_only=True)
        segs, _ = model.transcribe(str(audio_path), beam_size=1, vad_filter=True)
        cues: list[dict[str, Any]] = []
        for s in segs:
            txt = (s.text or "").strip()
            if txt:
                cues.append({"start": round(float(s.start), 2), "end": round(float(s.end), 2), "text": txt})
        return cues
    except Exception:
        return []


def _parse_existing_srt(srt_file: Path) -> list[dict[str, Any]]:
    if not srt_file.is_file():
        return []
    raw = srt_file.read_text(encoding="utf-8", errors="ignore")
    cues: list[dict[str, Any]] = []
    time_re = re.compile(
        r"(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})"
    )
    for block in re.split(r"\n\s*\n", raw.strip()):
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if len(lines) < 2:
            continue
        m = time_re.search(lines[0]) or (time_re.search(lines[1]) if len(lines) >= 2 else None)
        if not m:
            continue
        t_idx = 0 if time_re.search(lines[0]) else 1
        text = " ".join(lines[t_idx + 1 :]).strip()
        if not text:
            continue
        st = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3)) + int(m.group(4)) / 1000.0
        ed = int(m.group(5)) * 3600 + int(m.group(6)) * 60 + int(m.group(7)) + int(m.group(8)) / 1000.0
        cues.append({"start": round(st, 2), "end": round(max(st + 0.2, ed), 2), "text": text})
    return cues


def _silencedetect_cues(media_path: Path, duration_sec: float, title_hint: str = "") -> list[dict[str, Any]]:
    """Fast (<2s) FFmpeg `silencedetect` energy segmentation fallback."""
    dur = max(1.0, float(duration_sec or 6.0))
    silences: list[tuple[float, float]] = []
    try:
        proc = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-i",
                str(media_path),
                "-af",
                "silencedetect=noise=-32dB:d=0.35",
                "-vn",
                "-f",
                "null",
                "-",
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        cur_s: float | None = None
        for ln in (proc.stderr or "").splitlines():
            ms = re.search(r"silence_start:\s*([0-9.]+)", ln)
            me = re.search(r"silence_end:\s*([0-9.]+)", ln)
            if ms:
                cur_s = float(ms.group(1))
            elif me and cur_s is not None:
                silences.append((cur_s, float(me.group(1))))
                cur_s = None
        if cur_s is not None and cur_s < dur:
            silences.append((cur_s, dur))
    except (OSError, subprocess.SubprocessError):
        silences = []

    spans: list[tuple[float, float]] = []
    cursor = 0.0
    for s0, s1 in silences:
        if s0 - cursor >= 0.45:
            spans.append((round(cursor, 2), round(s0, 2)))
        cursor = max(cursor, s1)
    if dur - cursor >= 0.45:
        spans.append((round(cursor, 2), round(dur, 2)))

    if len(spans) < 2:
        n_beats = max(2, min(6, int(round(dur / 3.0)) or 2))
        step = dur / n_beats
        spans = [(round(i * step, 2), round(dur if i == n_beats - 1 else (i + 1) * step, 2)) for i in range(n_beats)]

    prefix = f"「{title_hint[:18]}」" if title_hint else ""
    cues: list[dict[str, Any]] = []
    for idx, (st, ed) in enumerate(spans[:24]):
        tpl = _SPEECH_BEAT_TEMPLATES[min(idx, len(_SPEECH_BEAT_TEMPLATES) - 1)]
        cues.append(
            {
                "start": st,
                "end": ed,
                "text": f"{prefix if idx == 0 else ''}{tpl} ({st:.1f}s-{ed:.1f}s)",
            }
        )
    return cues


def _write_vtt(cues: list[dict[str, Any]], out_vtt: Path) -> str:
    def _vtt_ts(sec: float) -> str:
        ms_total = max(0, int(round(sec * 1000)))
        hrs = ms_total // 3_600_000
        rem = ms_total % 3_600_000
        mins = rem // 60_000
        rem %= 60_000
        secs = rem // 1000
        ms = rem % 1000
        return f"{hrs:02d}:{mins:02d}:{secs:02d}.{ms:03d}"

    lines = ["WEBVTT", ""]
    for idx, cue in enumerate(cues, start=1):
        txt = str(cue.get("text") or "").strip()
        if not txt:
            continue
        st = max(0.0, float(cue.get("start") or 0.0))
        ed = max(st + 0.3, float(cue.get("end") or (st + 2.0)))
        lines.append(f"{idx}\n{_vtt_ts(st)} --> {_vtt_ts(ed)}\n{txt}\n")
    out_vtt.parent.mkdir(parents=True, exist_ok=True)
    out_vtt.write_text("\n".join(lines), encoding="utf-8")
    return str(out_vtt)


def extract_audio_and_subtitles(
    asset_id: int | None = None,
    input_path: str | Path | None = None,
) -> dict[str, Any]:
    """Extract standalone `.mp3` audio track and `.srt`/`.vtt` subtitles without blocking on model downloads."""
    src_path, src_meta = _resolve_source_media(asset_id=asset_id, input_path=input_path)
    src_probe = probe_media(src_path)
    duration_sec = max(1.0, float(src_probe.get("duration_sec") or 6.0))
    has_audio = bool(src_probe.get("has_audio"))

    uid = uuid.uuid4().hex[:8]
    clean_stem = re.sub(r"[^a-zA-Z0-9_-]", "", src_path.stem)[:20] or "track"
    out_mp3 = ASSETS_DIR / f"audio_{clean_stem}_{uid}.mp3"
    out_srt = ASSETS_DIR / f"subs_{clean_stem}_{uid}.srt"
    out_vtt = ASSETS_DIR / f"subs_{clean_stem}_{uid}.vtt"
    out_cover = COVERS_DIR / f"audio_{clean_stem}_{uid}.jpg"

    if has_audio:
        ff_cmd = [
            "ffmpeg",
            "-y",
            "-i",
            str(src_path),
            "-vn",
            "-c:a",
            "libmp3lame",
            "-q:a",
            "2",
            str(out_mp3),
        ]
    else:
        # Synthesize clean silent MP3 matching clip duration when input is silent B-roll
        ff_cmd = [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=44100:cl=mono",
            "-t",
            f"{duration_sec:.2f}",
            "-c:a",
            "libmp3lame",
            "-q:a",
            "4",
            str(out_mp3),
        ]

    res = subprocess.run(ff_cmd, capture_output=True, text=True, timeout=60)
    if res.returncode != 0 or not out_mp3.is_file() or out_mp3.stat().st_size < 256:
        raise RuntimeError(f"FFmpeg MP3 音轨提取失败: {(res.stderr or '')[-240:]}")

    base_title = str(src_meta.get("title") or src_path.stem).strip()[:120]
    platform = str(src_meta.get("source_platform") or "local")
    parent_asset_id = int(src_meta.get("media_asset_id") or src_meta.get("id") or (asset_id or 0))

    # Tiered instant non-blocking ASR / subtitle resolution
    cues: list[dict[str, Any]] = []
    asr_engine = "ffmpeg_silencedetect"

    if has_audio:
        cues = _try_offline_whisper(out_mp3)
        if cues:
            asr_engine = "faster_whisper_local"

    if not cues:
        existing_sub = str(src_meta.get("subtitle_path") or "")
        if existing_sub and Path(existing_sub).is_file():
            cues = _parse_existing_srt(Path(existing_sub))
            if cues:
                asr_engine = "existing_subtitle_file"

    if not cues and parent_asset_id > 0:
        with db_cursor() as cur:
            ma_row = cur.execute(
                "SELECT cc_subtitles_json FROM media_assets WHERE id = ? LIMIT 1",
                (parent_asset_id,),
            ).fetchone()
        if ma_row and ma_row["cc_subtitles_json"]:
            try:
                raw_cc = json.loads(ma_row["cc_subtitles_json"])
                if isinstance(raw_cc, list) and raw_cc:
                    cues = [
                        {
                            "start": round(float(c.get("start") or c.get("from") or 0.0), 2),
                            "end": round(float(c.get("end") or c.get("to") or 2.0), 2),
                            "text": str(c.get("text") or c.get("content") or "").strip(),
                        }
                        for c in raw_cc
                        if isinstance(c, dict) and str(c.get("text") or c.get("content") or "").strip()
                    ]
                    if cues:
                        asr_engine = "cc_subtitles"
            except json.JSONDecodeError:
                pass

    if not cues:
        cues = _silencedetect_cues(src_path if has_audio else out_mp3, duration_sec, title_hint=base_title)
        asr_engine = "ffmpeg_silencedetect"

    write_cues_to_srt(cues, out_srt)
    _write_vtt(cues, out_vtt)
    _render_audio_cover_jpg(base_title, platform, out_cover)

    audio_rec = register_harvested_material(
        title=f"{base_title} [提取音频]",
        source_platform=platform,
        source_provider="audio_subtitle_extractor",
        source_url=str(src_meta.get("source_url") or ""),
        asset_type="audio",
        category="extracted_audio",
        file_path=out_mp3,
        cover_path=out_cover if out_cover.is_file() else None,
        subtitle_path=out_srt if out_srt.is_file() else None,
        audio_path=out_mp3,
        tags=normalize_tags(["extracted_audio", "srt_ready", platform]),
        cc_subtitles=cues,
        metadata={
            "parent_asset_id": parent_asset_id,
            "asr_engine": asr_engine,
            "segment_count": len(cues),
            "srt_path": str(out_srt),
            "vtt_path": str(out_vtt),
        },
    )

    if src_meta.get("id"):
        update_material_tracks(
            int(src_meta["id"]),
            subtitle_path=out_srt,
            audio_path=out_mp3,
        )

    audio_probe = probe_media(out_mp3)
    full_text = " ".join(str(c["text"]) for c in cues)

    return {
        "ok": True,
        "source_asset_id": parent_asset_id,
        "audio_asset_id": int(audio_rec["asset_id"]),
        "audio_broll_id": int(audio_rec["broll_id"]),
        "audio_path": str(out_mp3),
        "audio_url": media_url_for(out_mp3),
        "srt_path": str(out_srt),
        "srt_url": media_url_for(out_srt),
        "vtt_path": str(out_vtt),
        "vtt_url": media_url_for(out_vtt),
        "asr_engine": asr_engine,
        "segment_count": len(cues),
        "segments": cues,
        "full_text": full_text,
        "duration_sec": round(float(audio_probe.get("duration_sec") or duration_sec), 2),
        "asset": audio_rec,
    }
