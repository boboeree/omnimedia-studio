"""VideoLingo-inspired <=16-char Chinese smart breath splitter producing ms-aligned .srt and .vtt files."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

# Preferred clause break characters ordered from strongest to weakest breath pause.
STRONG_BREAKS = set("。！？!?；;\n")
SOFT_BREAKS = set("，,、：:")
CONJUNCTION_MARKERS = (
    "但是",
    "然而",
    "因为",
    "所以",
    "而且",
    "如果",
    "虽然",
    "不过",
    "同时",
    "也就是说",
    "换句话说",
    "更重要的是",
    "关键在于",
    "其实",
)


def _display_units(text: str) -> int:
    """Count visual reading units (CJK=1, ASCII word chars weighted ~0.5)."""
    units = 0.0
    for ch in text:
        if ord(ch) > 127:
            units += 1.0
        elif ch.isspace():
            units += 0.2
        else:
            units += 0.55
    return int(round(units))


def _tokenize_keep_ascii(text: str) -> list[str]:
    """Split text into tokens keeping English words, numbers, and decimals intact."""
    return re.findall(r"[A-Za-z0-9]+(?:[._%+\-][A-Za-z0-9]+)*|\s+|.", text)


def _split_long_clause(clause: str, max_chars: int = 16) -> list[str]:
    """Recursively split a single clause exceeding max_chars at natural breath boundaries."""
    clean = re.sub(r"\s+", " ", clause).strip()
    if not clean:
        return []
    if _display_units(clean) <= max_chars and len(clean) <= max_chars + 2:
        return [clean]

    # Try splitting near midpoint at a natural Chinese conjunction.
    mid = len(clean) // 2
    best_idx = -1
    best_dist = 10**9
    for marker in CONJUNCTION_MARKERS:
        pos = clean.find(marker, 2)
        while pos != -1:
            dist = abs(pos - mid)
            if dist < best_dist and pos >= 4 and len(clean) - pos >= 3:
                best_idx = pos
                best_dist = dist
            pos = clean.find(marker, pos + 1)

    if best_idx != -1 and best_dist <= max(6, len(clean) // 3):
        left = clean[:best_idx].strip()
        right = clean[best_idx:].strip()
        return _split_long_clause(left, max_chars) + _split_long_clause(right, max_chars)

    # Greedy token-level packing keeping ASCII words unbroken.
    tokens = _tokenize_keep_ascii(clean)
    chunks: list[str] = []
    cur = ""
    for tok in tokens:
        if not cur and tok.isspace():
            continue
        candidate = cur + tok
        if cur and (_display_units(candidate) > max_chars or len(candidate) > max_chars + 3):
            chunks.append(cur.strip())
            cur = tok.lstrip()
        else:
            cur = candidate
    if cur.strip():
        chunks.append(cur.strip())

    # Rebalance tiny trailing orphan chunk (e.g. 1-2 chars) with predecessor.
    if len(chunks) >= 2 and _display_units(chunks[-1]) <= 3:
        merged = chunks[-2] + chunks[-1]
        if _display_units(merged) <= max_chars + 4:
            chunks[-2] = merged
            chunks.pop()
    return chunks


def split_chinese_clause(text: str, max_chars: int = 16) -> list[str]:
    """Split arbitrary Chinese/bilingual narration into crisp <=16-char subtitle lines."""
    raw = (text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not raw:
        return []

    # Step 1: hard punctuation split.
    segments: list[str] = []
    buf = ""
    for ch in raw:
        buf += ch
        if ch in STRONG_BREAKS:
            seg = buf.strip(" \t\n")
            if seg:
                segments.append(seg)
            buf = ""
    if buf.strip():
        segments.append(buf.strip())

    # Step 2: soft punctuation split if segment exceeds max_chars.
    soft_segments: list[str] = []
    for seg in segments:
        if _display_units(seg) <= max_chars:
            soft_segments.append(seg)
            continue
        sub_buf = ""
        for ch in seg:
            sub_buf += ch
            if ch in SOFT_BREAKS:
                piece = sub_buf.strip()
                if piece:
                    soft_segments.append(piece)
                sub_buf = ""
        if sub_buf.strip():
            soft_segments.append(sub_buf.strip())

    # Step 3: recursively split any remaining long clause and strip trailing commas.
    cues: list[str] = []
    for piece in soft_segments:
        for chunk in _split_long_clause(piece, max_chars=max_chars):
            cleaned = chunk.strip().strip("，,、；;").strip()
            if cleaned:
                cues.append(cleaned)
    return cues


def format_timestamp_srt(seconds: float) -> str:
    ms_total = max(0, int(round(float(seconds) * 1000)))
    hours, rem = divmod(ms_total, 3600000)
    minutes, rem = divmod(rem, 60000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def format_timestamp_vtt(seconds: float) -> str:
    return format_timestamp_srt(seconds).replace(",", ".")


def build_subtitle_cues(scenes: list[dict[str, Any]], max_chars: int = 16) -> list[dict[str, Any]]:
    """Convert timed scenes into millisecond-aligned subtitle cue dicts."""
    cues: list[dict[str, Any]] = []
    idx = 1
    for scene in scenes:
        text = str(scene.get("narration") or scene.get("text") or "").strip()
        start_sec = float(scene.get("start_sec") or 0.0)
        end_sec = float(scene.get("end_sec") or (start_sec + float(scene.get("duration_sec") or 3.0)))
        span = max(0.6, end_sec - start_sec)
        sub_text = str(scene.get("sub_text") or scene.get("english_caption") or "").strip()
        lines = split_chinese_clause(text, max_chars=max_chars)
        if not lines:
            continue

        # Weight duration proportionally to reading units + tiny breath padding at sentence ends.
        weights = []
        for line in lines:
            w = max(2.0, float(_display_units(line)))
            if line.endswith(("。", "！", "？", "!", "?")):
                w += 1.2
            weights.append(w)
        total_w = sum(weights) or 1.0

        cursor = start_sec
        for i, (line, w) in enumerate(zip(lines, weights)):
            dur = span * (w / total_w)
            cue_end = end_sec if i == len(lines) - 1 else min(end_sec, cursor + dur)
            if cue_end - cursor < 0.25 and i < len(lines) - 1:
                cue_end = min(end_sec, cursor + 0.25)
            cues.append(
                {
                    "index": idx,
                    "start_sec": round(cursor, 3),
                    "end_sec": round(max(cursor + 0.12, cue_end), 3),
                    "text": line,
                    "sub_text": sub_text if i == 0 else "",
                    "scene_index": int(scene.get("scene_index", 0) or 0),
                }
            )
            idx += 1
            cursor = cue_end
    return cues


def write_srt(cues: list[dict[str, Any]], out_path: str | Path) -> str:
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    blocks: list[str] = []
    for i, cue in enumerate(cues, start=1):
        start_ts = format_timestamp_srt(float(cue["start_sec"]))
        end_ts = format_timestamp_srt(float(cue["end_sec"]))
        text = str(cue["text"]).strip()
        sub = str(cue.get("sub_text") or "").strip()
        body = f"{text}\n{sub}" if sub else text
        blocks.append(f"{i}\n{start_ts} --> {end_ts}\n{body}")
    target.write_text("\n\n".join(blocks) + ("\n" if blocks else ""), encoding="utf-8")
    return str(target)


def write_vtt(cues: list[dict[str, Any]], out_path: str | Path) -> str:
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = ["WEBVTT", ""]
    for cue in cues:
        start_ts = format_timestamp_vtt(float(cue["start_sec"]))
        end_ts = format_timestamp_vtt(float(cue["end_sec"]))
        text = str(cue["text"]).strip()
        sub = str(cue.get("sub_text") or "").strip()
        lines.append(f"{start_ts} --> {end_ts}")
        lines.append(text)
        if sub:
            lines.append(sub)
        lines.append("")
    target.write_text("\n".join(lines), encoding="utf-8")
    return str(target)


def generate_subtitle_files(
    scenes: list[dict[str, Any]],
    out_dir: str | Path,
    base_name: str = "subtitles",
    max_chars: int = 16,
) -> dict[str, Any]:
    """Generate both .srt and .vtt subtitle files and return cues + paths."""
    odir = Path(out_dir)
    odir.mkdir(parents=True, exist_ok=True)
    cues = build_subtitle_cues(scenes, max_chars=max_chars)
    srt_path = write_srt(cues, odir / f"{base_name}.srt")
    vtt_path = write_vtt(cues, odir / f"{base_name}.vtt")
    return {
        "cues": cues,
        "srt_path": srt_path,
        "vtt_path": vtt_path,
        "cue_count": len(cues),
    }
