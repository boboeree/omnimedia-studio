"""Clean facade for Dual-Host Conversational Podcast Engine (阿泽 × 知夏)."""

from __future__ import annotations

import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from packages.core.database import utc_now
from packages.core.media_probe import media_url_for, probe_media
from packages.core.task_queue import update_task

from .dialogue_synthesizer import (
    DEFAULT_BREATH_PAUSE_SEC,
    PODCASTS_DIR,
    extract_pcm_waveform_bars,
    synthesize_dialogue_turns,
)
from .dialogue_writer import generate_podcast_script
from .hosts import PODCAST_HOSTS, get_podcast_hosts, resolve_host
from .waveform_visualizer import (
    compose_podcast_video,
    render_podcast_studio_frame,
    resolve_podcast_dimensions,
)


def _next_episode_id() -> str:
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    return ts


def render_podcast_episode(
    script_or_topic: dict[str, Any] | str | None = None,
    *,
    episode_id: str | int | None = None,
    topic: str = "",
    title: str = "",
    turns: list[dict[str, Any]] | None = None,
    article_id: int = 0,
    periodical_id: int = 0,
    dossier_id: int = 0,
    source_text: str = "",
    num_turns: int = 8,
    aspect_ratio: str = "9:16",
    render_video: bool = True,
    include_bgm: bool = True,
    bgm_style: str = "deep_narrative",
    pause_sec: float = DEFAULT_BREATH_PAUSE_SEC,
    tts_provider: str = "auto",
    speed: float = 1.03,
    out_dir: str | Path | None = None,
    task_id: int = 0,
) -> dict[str, Any]:
    """End-to-end dual-host podcast pipeline: script -> dual-voice TTS + 0.28s pauses + SRT/VTT -> studio MP4."""
    base_dir = Path(out_dir) if out_dir else PODCASTS_DIR
    base_dir.mkdir(parents=True, exist_ok=True)
    ep_id = str(episode_id).strip() if episode_id is not None and str(episode_id).strip() else _next_episode_id()

    script_obj: dict[str, Any]
    if isinstance(script_or_topic, dict) and isinstance(script_or_topic.get("turns"), list):
        script_obj = dict(script_or_topic)
    elif turns is not None and len(turns) >= 1:
        eff_title = (title or topic or (script_or_topic if isinstance(script_or_topic, str) else "") or "声浪双人对谈").strip()
        script_obj = {
            "title": eff_title,
            "topic": topic or eff_title,
            "source_type": "custom_turns",
            "source_id": 0,
            "hosts": get_podcast_hosts(),
            "turn_count": len(turns),
            "generator": "custom",
            "summary": eff_title,
            "turns": list(turns),
        }
    else:
        eff_topic = (topic or (script_or_topic if isinstance(script_or_topic, str) else "") or title).strip()
        if task_id:
            update_task(task_id, 12, "撰写阿泽 × 知夏双人深潜对谈脚本", status="running")
        script_obj = generate_podcast_script(
            topic=eff_topic,
            article_id=article_id,
            periodical_id=periodical_id,
            dossier_id=dossier_id,
            source_text=source_text,
            num_turns=num_turns,
        )
        if title:
            script_obj["title"] = title.strip()

    ep_title = str(script_obj.get("title") or "声浪双人深潜播客").strip()
    raw_turns = list(script_obj.get("turns") or [])

    if task_id:
        update_task(task_id, 38, f"合成双主播神经网络语音 ({len(raw_turns)} 轮对话)", status="running")

    synth_res = synthesize_dialogue_turns(
        turns=raw_turns,
        episode_id=ep_id,
        pause_sec=pause_sec,
        provider=tts_provider,
        speed=speed,
        out_dir=base_dir,
    )
    timed_turns = synth_res["turns"]
    audio_path = synth_res["audio_path"]
    srt_path = synth_res["srt_path"]
    vtt_path = synth_res["vtt_path"]
    cues = synth_res["cues"]
    duration_sec = float(synth_res["duration_sec"])

    video_meta: dict[str, Any] = {
        "video_path": "",
        "video_url": "",
        "cover_path": "",
        "cover_url": "",
        "width": 0,
        "height": 0,
        "video_codec": "",
        "audio_codec": "mp3",
        "size_bytes": 0,
    }

    vid_work_dir = base_dir / f"_vidwork_{ep_id}"
    if render_video:
        if task_id:
            update_task(task_id, 72, f"渲染演播室双人声波成片 ({aspect_ratio})", status="running")
        out_mp4 = base_dir / f"podcast_episode_{ep_id}.mp4"
        video_meta = compose_podcast_video(
            episode_id=ep_id,
            episode_title=ep_title,
            timed_turns=timed_turns,
            cues=cues,
            dialogue_audio_path=audio_path,
            out_mp4_path=out_mp4,
            aspect_ratio=aspect_ratio,
            include_bgm=include_bgm,
            bgm_style=bgm_style,
            work_dir=vid_work_dir,
        )
        duration_sec = float(video_meta.get("duration_sec") or duration_sec)

    # Convert turns into video_projects-compatible scenes list for optional downstream JianYing draft export
    compatible_scenes = [
        {
            "scene_index": int(t["turn_index"]),
            "title": f"{t['speaker']}：{t.get('highlight') or '核心观点'}",
            "narration": f"{t['text']}",
            "badge": f"{t['speaker']} · {t['role']}",
            "voice": t["voice"],
            "start_sec": float(t["start_sec"]),
            "end_sec": float(t.get("slot_end_sec") or t["end_sec"]),
            "duration_sec": float(t.get("slot_duration_sec") or t["audio_duration_sec"]),
        }
        for t in timed_turns
    ]

    # Clean up intermediate per-turn scratch folders
    for scratch in (Path(synth_res["work_dir"]), vid_work_dir):
        if scratch.exists():
            shutil.rmtree(scratch, ignore_errors=True)

    audio_probe = probe_media(audio_path)
    created_at = utc_now()
    payload: dict[str, Any] = {
        "ok": True,
        "episode_id": ep_id,
        "title": ep_title,
        "topic": str(script_obj.get("topic") or ep_title),
        "summary": str(script_obj.get("summary") or ""),
        "source_type": str(script_obj.get("source_type") or "topic"),
        "source_id": int(script_obj.get("source_id") or 0),
        "generator": str(script_obj.get("generator") or "editorial_dialogue_engine"),
        "aspect_ratio": aspect_ratio,
        "hosts": get_podcast_hosts(),
        "turn_count": len(timed_turns),
        "turns": timed_turns,
        "scenes": compatible_scenes,
        "cue_count": len(cues),
        "pause_sec": float(synth_res["pause_sec"]),
        "duration_sec": round(duration_sec, 3),
        "audio_path": audio_path,
        "mp3_path": audio_path,
        "audio_url": media_url_for(audio_path),
        "audio_size_bytes": int(audio_probe.get("size_bytes") or 0),
        "video_path": video_meta["video_path"],
        "mp4_path": video_meta["video_path"],
        "podcast_path": video_meta["video_path"] or audio_path,
        "video_url": video_meta["video_url"],
        "video_size_bytes": int(video_meta.get("size_bytes") or 0),
        "width": int(video_meta.get("width") or 0),
        "height": int(video_meta.get("height") or 0),
        "video_codec": str(video_meta.get("video_codec") or ""),
        "audio_codec": str(video_meta.get("audio_codec") or audio_probe.get("audio_codec") or "mp3"),
        "srt_path": srt_path,
        "srt_url": media_url_for(srt_path),
        "vtt_path": vtt_path,
        "vtt_url": media_url_for(vtt_path),
        "cover_path": video_meta.get("cover_path", ""),
        "cover_url": video_meta.get("cover_url", ""),
        "tts_providers": synth_res["providers_used"],
        "created_at": created_at,
    }

    meta_json_path = base_dir / f"podcast_episode_{ep_id}.json"
    meta_json_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    if task_id:
        update_task(task_id, 100, "双人播客成片渲染完成", status="completed", result=payload)
    return payload


def list_podcasts(limit: int = 30) -> list[dict[str, Any]]:
    """List rendered podcast episodes under STORAGE_DIR / 'podcasts' newest first."""
    PODCASTS_DIR.mkdir(parents=True, exist_ok=True)
    max_items = max(1, min(100, int(limit)))
    items: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    json_files = sorted(
        PODCASTS_DIR.glob("podcast_episode_*.json"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for jf in json_files:
        try:
            data = json.loads(jf.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                continue
            ep_id = str(data.get("episode_id") or jf.stem.replace("podcast_episode_", ""))
            seen_ids.add(ep_id)
            data["audio_url"] = media_url_for(data.get("audio_path") or "")
            data["video_url"] = media_url_for(data.get("video_path") or "")
            data["srt_url"] = media_url_for(data.get("srt_path") or "")
            data["vtt_url"] = media_url_for(data.get("vtt_path") or "")
            data["cover_url"] = media_url_for(data.get("cover_path") or "")
            items.append(data)
            if len(items) >= max_items:
                return items
        except (OSError, json.JSONDecodeError):
            continue

    # Discover any orphan podcast_episode_<id>.mp3 without companion .json
    for mp3 in sorted(PODCASTS_DIR.glob("podcast_episode_*.mp3"), key=lambda p: p.stat().st_mtime, reverse=True):
        ep_id = mp3.stem.replace("podcast_episode_", "")
        if ep_id in seen_ids:
            continue
        mp4 = PODCASTS_DIR / f"podcast_episode_{ep_id}.mp4"
        srt = PODCASTS_DIR / f"podcast_episode_{ep_id}.srt"
        vtt = PODCASTS_DIR / f"podcast_episode_{ep_id}.vtt"
        cov = PODCASTS_DIR / f"podcast_episode_{ep_id}_cover.png"
        pr = probe_media(mp4 if mp4.is_file() else mp3)
        items.append(
            {
                "episode_id": ep_id,
                "title": f"声浪播客 #{ep_id}",
                "duration_sec": float(pr.get("duration_sec") or 0.0),
                "audio_path": str(mp3),
                "audio_url": media_url_for(mp3),
                "video_path": str(mp4) if mp4.is_file() else "",
                "video_url": media_url_for(mp4) if mp4.is_file() else "",
                "srt_path": str(srt) if srt.is_file() else "",
                "srt_url": media_url_for(srt) if srt.is_file() else "",
                "vtt_path": str(vtt) if vtt.is_file() else "",
                "vtt_url": media_url_for(vtt) if vtt.is_file() else "",
                "cover_path": str(cov) if cov.is_file() else "",
                "cover_url": media_url_for(cov) if cov.is_file() else "",
                "created_at": datetime.fromtimestamp(mp3.stat().st_mtime, tz=timezone.utc)
                .replace(microsecond=0)
                .isoformat(),
            }
        )
        if len(items) >= max_items:
            break
    return items


__all__ = [
    "DEFAULT_BREATH_PAUSE_SEC",
    "PODCASTS_DIR",
    "PODCAST_HOSTS",
    "compose_podcast_video",
    "extract_pcm_waveform_bars",
    "generate_podcast_script",
    "get_podcast_hosts",
    "list_podcasts",
    "render_podcast_episode",
    "render_podcast_studio_frame",
    "resolve_host",
    "resolve_podcast_dimensions",
    "synthesize_dialogue_turns",
]
