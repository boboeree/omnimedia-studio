"""FFmpeg shot disassembler — scene detection, keyframe extraction, pacing DNA & narrative roles."""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import time
from pathlib import Path
from typing import Any

from packages.core.config import KEYFRAMES_DIR
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now
from packages.core.media_probe import extract_frame, media_url_for, probe_media
from packages.viral_replicator.asr_engine import transcribe_media


NARRATIVE_ROLES = ("黄金3s钩子", "痛点递进", "核心论据", "高潮反转", "互动CTA")


def _assign_narrative_role(idx: int, total: int, start_sec: float) -> str:
    if idx == 0 or (start_sec < 3.0 and idx == 0):
        return "黄金3s钩子"
    if idx == total - 1 and total >= 2:
        return "互动CTA"
    if total == 3:
        return "核心论据"
    ratio = idx / max(1, total - 1)
    if ratio < 0.36:
        return "痛点递进"
    if ratio < 0.72:
        return "核心论据"
    return "高潮反转"


def _detect_scene_cuts(video_path: str, duration_sec: float, threshold: float = 0.28) -> list[float]:
    """Run FFmpeg select='gt(scene,0.28)',showinfo to locate visual cut timestamps."""
    cuts: list[float] = [0.0]
    if not video_path or not Path(video_path).exists():
        return cuts

    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-i", video_path,
        "-filter:v", f"select='gt(scene,{threshold:.2f})',showinfo",
        "-an",
        "-f", "null",
        "-",
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        for line in (proc.stderr or "").splitlines():
            if "pts_time:" not in line:
                continue
            m = re.search(r"pts_time:\s*([0-9.]+)", line)
            if not m:
                continue
            t = round(float(m.group(1)), 2)
            if 0.6 <= t <= max(0.7, duration_sec - 0.5) and (t - cuts[-1]) >= 0.7:
                cuts.append(t)
    except Exception:
        pass
    return cuts


def _build_even_cuts(duration_sec: float) -> list[float]:
    """Fallback even-interval cuts for single-shot or static clips."""
    dur = max(3.0, float(duration_sec or 12.0))
    if dur <= 6.0:
        n_shots = 3
    elif dur <= 16.0:
        n_shots = 4
    elif dur <= 35.0:
        n_shots = 5
    else:
        n_shots = 6
    step = dur / n_shots
    return [round(i * step, 2) for i in range(n_shots)]


def _slice_transcript_for_shot(segments: list[dict[str, Any]], start_sec: float, end_sec: float) -> str:
    texts: list[str] = []
    for seg in segments:
        s0 = float(seg.get("start") or 0.0)
        s1 = float(seg.get("end") or s0)
        # Overlap check with small tolerance
        if s1 > start_sec + 0.05 and s0 < end_sec - 0.05:
            txt = str(seg.get("text") or "").strip()
            if txt:
                texts.append(txt)
    if texts:
        return " ".join(texts)
    return ""


def _infer_hook_formula(shots: list[dict[str, Any]], pacing_dna: dict[str, Any]) -> str:
    first_dur = shots[0]["duration_sec"] if shots else 3.0
    cpm = pacing_dna.get("cuts_per_min", 0.0)
    first_text = (shots[0].get("transcript_text") or "") if shots else ""
    if "？" in first_text or "?" in first_text:
        pattern = "反常识提问开场"
    elif re.search(r"\d", first_text):
        pattern = "数字量化震撼开场"
    elif any(k in first_text for k in ("别再", "千万别", "不要", "错")):
        pattern = "纠偏警示痛点开场"
    else:
        pattern = "结果前置视觉钩子"

    tempo = "快节奏强刺激" if cpm >= 18 else ("中快节奏干货" if cpm >= 9 else "稳健叙事节奏")
    return f"{pattern}（首镜 {first_dur:.1f}s）· {tempo} · {len(shots)} 镜递进结构"


def _resolve_video_source(
    asset_id: int = 0,
    file_path: str = "",
    source_url: str = "",
    title: str = "",
    platform: str = "",
) -> dict[str, Any]:
    asset: dict[str, Any] = {}
    if asset_id or source_url or file_path:
        with get_conn() as conn:
            row = None
            if asset_id:
                row = conn.execute("SELECT * FROM media_assets WHERE id = ?", (int(asset_id),)).fetchone()
            elif file_path:
                row = conn.execute("SELECT * FROM media_assets WHERE file_path = ? ORDER BY id DESC LIMIT 1", (file_path,)).fetchone()
            elif source_url:
                row = conn.execute("SELECT * FROM media_assets WHERE source_url = ? ORDER BY id DESC LIMIT 1", (source_url,)).fetchone()
            if row:
                asset = row_to_dict(row)

    resolved_path = file_path or str(asset.get("file_path") or "")
    resolved_url = source_url or str(asset.get("source_url") or "")
    resolved_title = title or str(asset.get("title") or Path(resolved_path).stem or "未命名视频拆解")
    resolved_platform = platform or str(asset.get("source_platform") or "local")
    resolved_asset_id = int(asset.get("id") or asset_id or 0)
    cc_subs = asset.get("cc_subtitles") or asset.get("cc_subtitles_json") or []
    dur_hint = float(asset.get("duration_sec") or 0.0)
    return {
        "asset_id": resolved_asset_id,
        "file_path": resolved_path,
        "source_url": resolved_url,
        "title": resolved_title,
        "platform": resolved_platform,
        "cc_subtitles": cc_subs,
        "duration_hint": dur_hint,
    }


def disassemble_video(
    asset_id: int = 0,
    file_path: str = "",
    source_url: str = "",
    title: str = "",
    platform: str = "",
    scene_threshold: float = 0.28,
    notes: str = "",
    save: bool = True,
) -> dict[str, Any]:
    """Disassemble a video into keyframes, shot breakdown, ASR transcript, and pacing DNA."""
    KEYFRAMES_DIR.mkdir(parents=True, exist_ok=True)
    src = _resolve_video_source(asset_id=asset_id, file_path=file_path, source_url=source_url, title=title, platform=platform)
    vpath = src["file_path"]
    exists = bool(vpath and Path(vpath).exists())

    duration_sec = src["duration_hint"] or 15.0
    width, height = 720, 1280
    if exists:
        info = probe_media(vpath)
        duration_sec = float(info.get("duration") or info.get("duration_sec") or duration_sec or 15.0)
        width = int(info.get("width") or 720)
        height = int(info.get("height") or 1280)
    duration_sec = max(1.0, round(duration_sec, 2))

    # 1. ASR transcript (<3s guaranteed)
    asr = transcribe_media(
        media_path=vpath if exists else "",
        asset_id=src["asset_id"],
        cc_subtitles=src["cc_subtitles"],
        duration_hint=duration_sec,
    )
    segments = asr["segments"]
    wpm = float(asr["wpm"])

    # 2. Scene cuts with fallback to even cuts when single-shot
    cuts = _detect_scene_cuts(vpath, duration_sec, threshold=scene_threshold) if exists else []
    cut_mode = "ffmpeg_scene_detect"
    if len(cuts) < 2:
        cuts = _build_even_cuts(duration_sec)
        cut_mode = "even_interval_fallback"
    cuts = cuts[:16]  # keep storyboard clean and fast

    # 3. Extract keyframes & build shot breakdown table
    slug = hashlib.md5(f"{vpath}-{src['title']}-{time.time_ns()}".encode("utf-8")).hexdigest()[:10]
    shots: list[dict[str, Any]] = []
    total_shots = len(cuts)
    for idx, start_sec in enumerate(cuts):
        end_sec = duration_sec if idx == total_shots - 1 else cuts[idx + 1]
        dur = max(0.2, round(end_sec - start_sec, 2))
        mid_ts = round(min(max(0.05, start_sec + dur * 0.4), max(0.05, duration_sec - 0.1)), 2)

        keyframe_path = ""
        keyframe_url = ""
        if exists:
            out_jpg = KEYFRAMES_DIR / f"shot_{slug}_{idx + 1:02d}.jpg"
            try:
                saved_frame = extract_frame(vpath, str(out_jpg), timestamp_sec=mid_ts)
                if saved_frame and Path(saved_frame).exists():
                    keyframe_path = str(saved_frame)
                    keyframe_url = media_url_for(saved_frame)
            except Exception:
                keyframe_path = ""
                keyframe_url = ""

        role = _assign_narrative_role(idx, total_shots, start_sec)
        txt = _slice_transcript_for_shot(segments, start_sec, end_sec)
        if not txt:
            txt = f"（{role}阶段 · 画面时长 {dur:.1f}s，建议口播 {max(8, int(round(dur * 3.8)))} 字）"

        shots.append({
            "shot_no": idx + 1,
            "start_sec": round(start_sec, 2),
            "end_sec": round(end_sec, 2),
            "duration_sec": dur,
            "keyframe_path": keyframe_path,
            "keyframe_url": keyframe_url,
            "transcript_text": txt,
            "narrative_role": role,
        })

    avg_shot_sec = round(duration_sec / max(1, len(shots)), 2)
    cuts_per_min = round((len(shots) / max(0.1, duration_sec)) * 60.0, 1)
    aspect_guess = "9:16" if height > width else ("16:9" if width > height * 1.25 else "3:4")
    pacing_dna = {
        "cuts_per_min": cuts_per_min,
        "avg_shot_sec": avg_shot_sec,
        "total_duration": duration_sec,
        "shot_count": len(shots),
        "first_hook_sec": shots[0]["duration_sec"] if shots else 0.0,
        "cut_mode": cut_mode,
        "scene_threshold": scene_threshold,
        "asr_engine": asr["engine"],
        "aspect_ratio": aspect_guess,
        "resolution": f"{width}x{height}",
        "tempo_tag": "高密快剪" if cuts_per_min >= 18 else ("稳健干货" if cuts_per_min >= 9 else "深度慢讲"),
    }
    hook_formula = _infer_hook_formula(shots, pacing_dna)
    skeleton = {
        "structure_type": "video_beat_cadence",
        "roles": [s["narrative_role"] for s in shots],
        "durations": [s["duration_sec"] for s in shots],
        "hook_formula": hook_formula,
        "aspect_ratio": aspect_guess,
    }

    now = utc_now()
    disassembly_id = 0
    if save:
        with get_conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO viral_disassemblies (
                    target_type, source_ref_id, source_url, title, platform,
                    hook_formula, transcript_json, shots_json, pacing_dna_json,
                    skeleton_json, wpm, total_duration_sec, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "video",
                    src["asset_id"],
                    src["source_url"],
                    src["title"],
                    src["platform"],
                    hook_formula,
                    json.dumps(segments, ensure_ascii=False),
                    json.dumps(shots, ensure_ascii=False),
                    json.dumps(pacing_dna, ensure_ascii=False),
                    json.dumps(skeleton, ensure_ascii=False),
                    wpm,
                    duration_sec,
                    notes,
                    now,
                ),
            )
            disassembly_id = int(cur.lastrowid)

    return {
        "id": disassembly_id,
        "target_type": "video",
        "source_ref_id": src["asset_id"],
        "source_url": src["source_url"],
        "title": src["title"],
        "platform": src["platform"],
        "hook_formula": hook_formula,
        "transcript": segments,
        "shots": shots,
        "pacing_dna": pacing_dna,
        "skeleton": skeleton,
        "wpm": wpm,
        "total_duration_sec": duration_sec,
        "notes": notes,
        "created_at": now,
    }


def list_disassemblies(target_type: str = "", limit: int = 30) -> list[dict[str, Any]]:
    with get_conn() as conn:
        if target_type:
            rows = conn.execute(
                "SELECT * FROM viral_disassemblies WHERE target_type = ? ORDER BY id DESC LIMIT ?",
                (target_type, int(limit)),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM viral_disassemblies ORDER BY id DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
    return rows_to_dicts(rows)


def get_disassembly(disassembly_id: int) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM viral_disassemblies WHERE id = ?", (int(disassembly_id),)).fetchone()
    return row_to_dict(row) if row else None
