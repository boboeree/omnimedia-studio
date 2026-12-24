"""48-hour unique-source voting & 24-hour half-life decay heat engine.

Computes per-cluster:
- ``heat_score`` (48h window, unique-source voting, 24h half-life decay, quality boost)
- ``delta_6h`` (heat gained in the last 6 hours)
- ``is_rising`` (significant 6h surge or multi-source momentum)
- ``is_new`` (cluster first appeared within the last 12 hours)
- ``story_digest`` (concise multi-source narrative summary)
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Dict, List

from packages.core.database import get_conn, rows_to_dicts, utc_now

HALF_LIFE_HOURS = 24.0
WINDOW_HOURS = 48.0
RECENT_DELTA_HOURS = 6.0
NEW_CLUSTER_HOURS = 12.0


def _parse_ts(val: Any) -> datetime:
    if not val:
        return datetime.now(timezone.utc)
    s = str(val).strip().replace("Z", "+00:00")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s[:19], fmt).replace(tzinfo=timezone.utc)
        except Exception:
            continue
    try:
        dt = datetime.fromisoformat(s)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def _decay_weight(age_hours: float) -> float:
    if age_hours < 0:
        age_hours = 0.0
    if age_hours > WINDOW_HOURS:
        return 0.08 * math.exp(-0.693147 * (age_hours - WINDOW_HOURS) / HALF_LIFE_HOURS)
    return math.pow(0.5, age_hours / HALF_LIFE_HOURS)


def _tier_weight(tier: str) -> float:
    t = str(tier or "T2").upper()
    if t == "T1":
        return 1.35
    if t in ("T1_5", "T15"):
        return 1.15
    return 1.0


def _build_story_digest(items: List[Dict[str, Any]], unique_sources: int, heat: float) -> str:
    ordered = sorted(items, key=lambda x: int(x.get("final_score") or 0), reverse=True)
    lead = ordered[0]
    headline = str(lead.get("zh_title") or lead.get("original_title") or "").strip()
    summary = str(lead.get("answer_summary") or lead.get("raw_summary") or "").strip()
    if len(summary) > 160:
        summary = summary[:157] + "..."
    src_names = list(dict.fromkeys(str(x.get("source_name") or "") for x in ordered if x.get("source_name")))[:4]
    src_text = "、".join(src_names) if src_names else "多源情报"
    return f"【{unique_sources}源共振 · 热度{heat:.1f}】{headline}。来源：{src_text}。{summary}"


def compute_cluster_heat(
    items: List[Dict[str, Any]],
    now: datetime | None = None,
) -> Dict[str, Any]:
    """Calculate heat metrics for a single cluster's member items."""
    ref_now = now or datetime.now(timezone.utc)
    if not items:
        return {
            "heat_score": 0.0,
            "delta_6h": 0.0,
            "is_rising": 0,
            "is_new": 0,
            "source_count": 0,
            "item_count": 0,
            "story_digest": "",
        }

    # Unique-source voting within 48h: keep strongest item per source so one noisy feed cannot dominate
    best_per_source: Dict[str, float] = {}
    recent_6h_sources: Dict[str, float] = {}
    all_sources: set[str] = set()
    first_seen: datetime | None = None
    max_item_score = 0

    for it in items:
        src = str(it.get("source_name") or f"src-{it.get('source_id') or it.get('id')}")
        all_sources.add(src)
        ts = _parse_ts(it.get("published_at") or it.get("created_at"))
        if first_seen is None or ts < first_seen:
            first_seen = ts
        age_h = max(0.0, (ref_now - ts).total_seconds() / 3600.0)
        sc = int(it.get("final_score") or 50)
        max_item_score = max(max_item_score, sc)
        vote = (sc / 100.0) * _tier_weight(str(it.get("tier") or "T2")) * _decay_weight(age_h) * 28.0
        if vote > best_per_source.get(src, 0.0):
            best_per_source[src] = vote
        if age_h <= RECENT_DELTA_HOURS and vote > recent_6h_sources.get(src, 0.0):
            recent_6h_sources[src] = vote

    raw_heat = sum(best_per_source.values())
    # Smooth bonus for high editorial quality lead story
    quality_boost = (max_item_score / 100.0) * 18.0
    multi_source_bonus = math.log1p(max(0, len(best_per_source) - 1)) * 12.0
    heat_score = round(min(100.0, raw_heat + quality_boost + multi_source_bonus), 2)

    delta_6h = round(sum(recent_6h_sources.values()), 2)
    age_cluster_h = (ref_now - (first_seen or ref_now)).total_seconds() / 3600.0
    is_new = 1 if age_cluster_h <= NEW_CLUSTER_HOURS else 0
    is_rising = 1 if (delta_6h >= 12.0 or (len(recent_6h_sources) >= 2 and heat_score >= 45.0)) else 0

    digest = _build_story_digest(items, len(all_sources), heat_score)
    return {
        "heat_score": heat_score,
        "delta_6h": delta_6h,
        "is_rising": is_rising,
        "is_new": is_new,
        "unique_source_count": len(all_sources),
        "item_count": len(items),
        "story_digest": digest[:480],
    }


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def refresh_all_cluster_heats() -> Dict[str, Any]:
    """Recompute heat, 6h delta, rising/new flags, and story_digest for all clusters."""
    now_dt = datetime.now(timezone.utc)
    now_str = utc_now()
    updated = 0
    rising_count = 0
    new_count = 0

    with get_conn() as conn:
        ccols = _table_columns(conn, "ai_clusters")
        clusters = rows_to_dicts(conn.execute("SELECT id FROM ai_clusters").fetchall())
        for cl in clusters:
            cid = int(cl["id"])
            members = rows_to_dicts(
                conn.execute("SELECT * FROM ai_items WHERE cluster_id = ?", (cid,)).fetchall()
            )
            metrics = compute_cluster_heat(members, now=now_dt)
            metrics["updated_at"] = now_str
            rising_count += int(metrics["is_rising"])
            new_count += int(metrics["is_new"])
            valid = {k: v for k, v in metrics.items() if k in ccols}
            if valid:
                set_sql = ", ".join(f"{k} = ?" for k in valid)
                conn.execute(f"UPDATE ai_clusters SET {set_sql} WHERE id = ?", (*valid.values(), cid))
                updated += 1
        conn.commit()

    return {
        "clusters_updated": updated,
        "rising_count": rising_count,
        "new_count": new_count,
        "updated_at": now_str,
    }
