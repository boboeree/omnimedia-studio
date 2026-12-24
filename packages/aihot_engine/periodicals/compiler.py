"""Compiles ``daily``, ``weekly``, and ``monthly`` AI digests into ``ai_periodicals``."""
from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from packages.core.config import AIHOT_CATEGORIES
from packages.core.database import get_conn, rows_to_dicts, utc_now

_PERIOD_DAYS = {"daily": 1, "weekly": 7, "monthly": 30}
_PERIOD_LABELS = {"daily": "AI 情报日报", "weekly": "AI 情报周刊", "monthly": "AI 情报月报"}


def _category_label_map() -> Dict[str, str]:
    out: Dict[str, str] = {}
    if isinstance(AIHOT_CATEGORIES, list):
        for c in AIHOT_CATEGORIES:
            if isinstance(c, dict):
                out[str(c.get("key"))] = str(c.get("label") or c.get("name") or c.get("key"))
    elif isinstance(AIHOT_CATEGORIES, dict):
        for k, v in AIHOT_CATEGORIES.items():
            out[str(k)] = str(v.get("label") or v.get("name") or k) if isinstance(v, dict) else str(v)
    defaults = {
        "ai-models": "模型发布",
        "ai-products": "AI 产品",
        "paper": "前沿论文",
        "industry": "产业动态",
        "tip": "实战技巧",
        "opinion": "深度观点",
    }
    for k, v in defaults.items():
        out.setdefault(k, v)
    return out


def _default_issue_key(period_type: str, ref_dt: datetime) -> str:
    if period_type == "weekly":
        iso = ref_dt.isocalendar()
        return f"{iso.year}-W{iso.week:02d}"
    if period_type == "monthly":
        return ref_dt.strftime("%Y-%m")
    return ref_dt.strftime("%Y-%m-%d")


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def compile_periodical(
    period_type: str = "daily",
    issue_key: Optional[str] = None,
    max_items: int = 30,
    selected_only: bool = False,
) -> Dict[str, Any]:
    """Build and store a ``daily``, ``weekly``, or ``monthly`` digest in ``ai_periodicals``."""
    ptype = str(period_type or "daily").lower().strip()
    if ptype not in _PERIOD_DAYS:
        ptype = "daily"
    days = _PERIOD_DAYS[ptype]
    ref_dt = datetime.now(timezone.utc)
    ikey = (issue_key or _default_issue_key(ptype, ref_dt)).strip()
    cutoff = (ref_dt - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
    label = _category_label_map()

    with get_conn() as conn:
        icols = _table_columns(conn, "ai_items")
        ts_col = "published_at" if "published_at" in icols else "created_at"
        where = f"prefilter_status != 'BLOCK' AND {ts_col} >= ?"
        params: List[Any] = [cutoff]
        if selected_only:
            where += " AND selected = 1"
        rows = conn.execute(
            f"SELECT * FROM ai_items WHERE {where} ORDER BY selected DESC, final_score DESC, id DESC LIMIT ?",
            (*params, int(max_items)),
        ).fetchall()
        items = rows_to_dicts(rows)

        # If window has no items yet (fresh DB / old feed dates), grab latest non-blocked items
        if not items:
            fallback_sql = "SELECT * FROM ai_items WHERE prefilter_status != 'BLOCK'"
            if selected_only:
                fallback_sql += " AND selected = 1"
            fallback_sql += " ORDER BY selected DESC, final_score DESC, id DESC LIMIT ?"
            items = rows_to_dicts(conn.execute(fallback_sql, (int(max_items),)).fetchall())

        grouped: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for it in items:
            cat = str(it.get("category") or "industry")
            grouped[cat].append(
                {
                    "id": it.get("id"),
                    "title": str(it.get("zh_title") or it.get("original_title") or ""),
                    "original_title": str(it.get("original_title") or ""),
                    "url": str(it.get("url") or ""),
                    "source_name": str(it.get("source_name") or ""),
                    "tier": str(it.get("tier") or "T2"),
                    "score": int(it.get("final_score") or 0),
                    "selected": int(it.get("selected") or 0),
                    "answer_summary": str(it.get("answer_summary") or it.get("raw_summary") or "")[:320],
                    "recommend_reason": str(it.get("recommend_reason") or "")[:200],
                    "published_at": str(it.get("published_at") or ""),
                }
            )

        sections: List[Dict[str, Any]] = []
        order = ["ai-models", "ai-products", "paper", "tip", "industry", "opinion"]
        for key in order + [k for k in grouped if k not in order]:
            sec_items = grouped.get(key)
            if not sec_items:
                continue
            sections.append(
                {
                    "category": key,
                    "label": label.get(key, key),
                    "count": len(sec_items),
                    "items": sec_items,
                }
            )

        title = f"OmniMedia {_PERIOD_LABELS[ptype]} · {ikey}"
        if items:
            top3 = [str(it.get("zh_title") or it.get("original_title") or "")[:40] for it in items[:3]]
            lead_summary = (
                f"本期共收录 {len(items)} 条高信噪比 AI 情报（覆盖 {len(sections)} 大板块），"
                f"重点聚焦：{'；'.join(top3)}。"
            )
        else:
            lead_summary = f"本期（{ikey}）暂无达到门槛的新增 AI 情报，建议先执行多源抓取。"

        md_lines = [
            f"# {title}",
            "",
            f"> {lead_summary}",
            "",
        ]
        for sec in sections:
            md_lines.append(f"## {sec['label']}（{sec['count']}）")
            md_lines.append("")
            for idx, entry in enumerate(sec["items"], start=1):
                badge = "精选" if entry["selected"] else f"{entry['score']}分"
                md_lines.append(f"### {idx}. [{entry['title']}]({entry['url']})")
                md_lines.append(f"- **来源**：{entry['source_name']}（{entry['tier']} · {badge}）")
                if entry["answer_summary"]:
                    md_lines.append(f"- **核心结论**：{entry['answer_summary']}")
                if entry["recommend_reason"]:
                    md_lines.append(f"- **创作切入**：{entry['recommend_reason']}")
                md_lines.append("")
        markdown_content = "\n".join(md_lines).strip()
        now = utc_now()

        pcols = _table_columns(conn, "ai_periodicals")
        payload = {
            "period_type": ptype,
            "issue_key": ikey,
            "title": title,
            "lead_summary": lead_summary,
            "sections_json": json.dumps(sections, ensure_ascii=False),
            "markdown_content": markdown_content,
            "item_count": len(items),
            "created_at": now,
        }
        valid = {k: v for k, v in payload.items() if k in pcols}
        existing = conn.execute(
            "SELECT id FROM ai_periodicals WHERE period_type = ? AND issue_key = ? LIMIT 1",
            (ptype, ikey),
        ).fetchone()
        if existing:
            pid = int(existing[0])
            set_sql = ", ".join(f"{k} = ?" for k in valid)
            conn.execute(f"UPDATE ai_periodicals SET {set_sql} WHERE id = ?", (*valid.values(), pid))
        else:
            cur = conn.execute(
                f"INSERT INTO ai_periodicals ({', '.join(valid.keys())}) VALUES ({', '.join('?' for _ in valid)})",
                tuple(valid.values()),
            )
            pid = int(cur.lastrowid)
        conn.commit()

    return {
        "id": pid,
        "period_type": ptype,
        "issue_key": ikey,
        "title": title,
        "lead_summary": lead_summary,
        "sections": sections,
        "markdown_content": markdown_content,
        "item_count": len(items),
        "created_at": now,
    }


def list_periodicals(period_type: Optional[str] = None, limit: int = 20) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        if period_type:
            rows = conn.execute(
                "SELECT * FROM ai_periodicals WHERE period_type = ? ORDER BY id DESC LIMIT ?",
                (str(period_type).lower(), int(limit)),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM ai_periodicals ORDER BY id DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
    return rows_to_dicts(rows)
