"""High-level facade for ``packages.aihot_engine`` consumed by FastAPI routers."""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from packages.aihot_engine import prompts_registry
from packages.aihot_engine.editorial.prefilter import prefilter_item
from packages.aihot_engine.editorial.scoring import score_item
from packages.aihot_engine.editorial.selectbench import (
    list_selectbench_runs as _list_selectbench_runs,
    run_selectbench as _run_selectbench,
)
from packages.aihot_engine.editorial.understanding import understand_item
from packages.aihot_engine.events.clustering import cluster_items
from packages.aihot_engine.events.heat_engine import refresh_all_cluster_heats
from packages.aihot_engine.ingest.connectors import (
    ingest_all_sources,
    ingest_source,
    ingest_webhook_payload,
)
from packages.aihot_engine.ingest.fulltext import fetch_fulltext_markdown
from packages.aihot_engine.leaderboard.board import build_leaderboard as _build_leaderboard
from packages.aihot_engine.periodicals.compiler import (
    compile_periodical as _compile_periodical,
    list_periodicals as _list_periodicals,
)
from packages.aihot_engine.syndication.feeds import (
    generate_daily_rss,
    generate_llms_txt,
    generate_selected_rss,
)
from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def list_sources(enabled_only: bool = False) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        cols = _table_columns(conn, "ai_sources")
        if enabled_only and "enabled" in cols:
            rows = conn.execute("SELECT * FROM ai_sources WHERE enabled = 1 ORDER BY id ASC").fetchall()
        else:
            rows = conn.execute("SELECT * FROM ai_sources ORDER BY id ASC").fetchall()
    return rows_to_dicts(rows)


def list_items(
    selected_only: bool = False,
    category: Optional[str] = None,
    prefilter_status: Optional[str] = None,
    query: Optional[str] = None,
    min_score: int = 0,
    limit: int = 60,
    offset: int = 0,
    ordering: str = "timeline",
) -> List[Dict[str, Any]]:
    clauses: List[str] = []
    params: List[Any] = []
    if selected_only:
        clauses.append("selected = 1")
    if category and category not in ("all", "firstParty"):
        clauses.append("category = ?")
        params.append(category)
    if prefilter_status and prefilter_status != "all":
        clauses.append("prefilter_status = ?")
        params.append(prefilter_status.upper())
    if min_score > 0:
        clauses.append("final_score >= ?")
        params.append(int(min_score))
    if query:
        like = f"%{query.strip()}%"
        clauses.append("(original_title LIKE ? OR zh_title LIKE ? OR raw_summary LIKE ? OR answer_summary LIKE ? OR recommend_reason LIKE ? OR source_name LIKE ?)")
        params.extend([like, like, like, like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    if ordering == "score":
        order_by = "selected DESC, final_score DESC, published_at DESC, id DESC"
    else:
        order_by = "published_at DESC, selected DESC, final_score DESC, id DESC"
    sql = f"SELECT * FROM ai_items {where} ORDER BY {order_by} LIMIT ? OFFSET ?"
    params.extend([int(limit), int(offset)])
    with get_conn() as conn:
        rows = conn.execute(sql, tuple(params)).fetchall()
    items = rows_to_dicts(rows)
    if category == "firstParty":
        from packages.aihot_engine.ingest.aihot_upstream_sync import is_first_party_source
        items = [
            it
            for it in items
            if is_first_party_source(str(it.get("source_name") or ""), str(it.get("tier") or ""), str(it.get("url") or ""))
            or '"first_party": true' in str(it.get("dim_scores_json") or "").lower()
            or "一手" in str(it.get("tags_json") or "")
        ]
    return items


def get_item_detail(item_id: int) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM ai_items WHERE id = ? LIMIT 1", (int(item_id),)).fetchone()
    return row_to_dict(row) if row else None


def update_item_manual(item_id: int, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    allowed = {"selected", "category", "zh_title", "answer_summary", "recommend_reason", "prefilter_status", "cluster_id"}
    with get_conn() as conn:
        cols = _table_columns(conn, "ai_items")
        valid = {k: v for k, v in updates.items() if k in allowed and k in cols}
        if not valid:
            row = conn.execute("SELECT * FROM ai_items WHERE id = ? LIMIT 1", (int(item_id),)).fetchone()
            return row_to_dict(row) if row else None
        set_sql = ", ".join(f"{k} = ?" for k in valid)
        conn.execute(f"UPDATE ai_items SET {set_sql} WHERE id = ?", (*valid.values(), int(item_id)))
        conn.commit()
        row = conn.execute("SELECT * FROM ai_items WHERE id = ? LIMIT 1", (int(item_id),)).fetchone()
    return row_to_dict(row) if row else None


def process_pending_items(
    limit: int = 80,
    use_llm: bool = True,
    fetch_fulltext: bool = False,
) -> Dict[str, Any]:
    """Run prefilter -> dual scoring -> understanding on PENDING items in ``ai_items``."""
    with get_conn() as conn:
        cols = _table_columns(conn, "ai_items")
        rows = conn.execute(
            "SELECT * FROM ai_items WHERE prefilter_status IN ('PENDING', '') OR final_score = 0 "
            "ORDER BY id DESC LIMIT ?",
            (int(limit),),
        ).fetchall()
        items = rows_to_dicts(rows)

    passed = unknown = blocked = understood = selected_count = 0
    for it in items:
        pf = prefilter_item(it, use_llm=use_llm)
        status = pf["status"]
        updates: Dict[str, Any] = {
            "prefilter_status": status,
            "prompt_hash": pf.get("prompt_hash", ""),
        }
        if status == "BLOCK":
            blocked += 1
            updates["selected"] = 0
            updates["final_score"] = 0
        else:
            if status == "PASS":
                passed += 1
            else:
                unknown += 1
            sc = score_item(it, use_llm=use_llm)
            updates.update(
                {
                    "item_type": sc["item_type"],
                    "dim_scores_json": json.dumps(
                        {"avg": sc["dims"], "r1": sc["dims_1"], "r2": sc["dims_2"], "weights": sc["weights"]},
                        ensure_ascii=False,
                    ),
                    "score_1": sc["score_1"],
                    "score_2": sc["score_2"],
                    "final_score": sc["final_score"],
                    "selected": sc["selected"],
                    "prompt_hash": sc["prompt_hash"],
                }
            )
            selected_count += int(sc["selected"])
            if sc["should_understand"]:
                if fetch_fulltext and not (it.get("body_original") and len(str(it["body_original"])) > 400):
                    try:
                        ft = fetch_fulltext_markdown(str(it.get("url") or ""), timeout_sec=8.0)
                        if ft.get("markdown"):
                            it["body_original"] = ft["markdown"][:6000]
                            updates["body_original"] = it["body_original"]
                    except Exception:
                        pass
                ud = understand_item(it, final_score=sc["final_score"], use_llm=use_llm)
                updates.update(
                    {
                        "zh_title": ud["zh_title"],
                        "answer_summary": ud["answer_summary"],
                        "recommend_reason": ud["recommend_reason"],
                        "category": ud["category"],
                        "tags_json": json.dumps(ud["tags"], ensure_ascii=False),
                        "entities_json": json.dumps(ud["entities"], ensure_ascii=False),
                        "facts_json": json.dumps(ud["facts"], ensure_ascii=False),
                        "prompt_hash": ud["prompt_hash"],
                    }
                )
                understood += 1

        with get_conn() as conn:
            valid = {k: v for k, v in updates.items() if k in cols}
            if valid:
                set_sql = ", ".join(f"{k} = ?" for k in valid)
                conn.execute(f"UPDATE ai_items SET {set_sql} WHERE id = ?", (*valid.values(), it["id"]))
                conn.commit()

    return {
        "processed": len(items),
        "passed": passed,
        "unknown": unknown,
        "blocked": blocked,
        "understood": understood,
        "selected": selected_count,
    }


async def run_ingest(per_source_limit: int = 8, max_concurrency: int = 8) -> Dict[str, Any]:
    return await ingest_all_sources(
        enabled_only=True,
        per_source_limit=per_source_limit,
        max_concurrency=max_concurrency,
    )


async def run_full_pipeline(
    per_source_limit: int = 8,
    use_llm: bool = True,
    fetch_fulltext: bool = False,
    compile_daily: bool = True,
) -> Dict[str, Any]:
    """End-to-end 6-stage AIHOT pipeline: ingest -> editorial -> cluster -> heat -> daily digest."""
    ingest_stats = await run_ingest(per_source_limit=per_source_limit)
    editorial_stats = process_pending_items(limit=120, use_llm=use_llm, fetch_fulltext=fetch_fulltext)
    cluster_stats = cluster_items(window_days=14)
    heat_stats = refresh_all_cluster_heats()
    periodical = _compile_periodical("daily") if compile_daily else None
    return {
        "timestamp": utc_now(),
        "ingest": ingest_stats,
        "editorial": editorial_stats,
        "clustering": cluster_stats,
        "heat": heat_stats,
        "daily_periodical_id": periodical["id"] if periodical else None,
    }


def list_clusters(limit: int = 40, rising_only: bool = False) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        cols = _table_columns(conn, "ai_clusters")
        where = "WHERE is_rising = 1" if (rising_only and "is_rising" in cols) else ""
        order = "heat_score DESC, id DESC" if "heat_score" in cols else "id DESC"
        rows = conn.execute(f"SELECT * FROM ai_clusters {where} ORDER BY {order} LIMIT ?", (int(limit),)).fetchall()
    return rows_to_dicts(rows)


def get_cluster_detail(cluster_id: int) -> Optional[Dict[str, Any]]:
    with get_conn() as conn:
        cl = conn.execute("SELECT * FROM ai_clusters WHERE id = ? LIMIT 1", (int(cluster_id),)).fetchone()
        if not cl:
            return None
        members = conn.execute(
            "SELECT * FROM ai_items WHERE cluster_id = ? ORDER BY final_score DESC, published_at DESC",
            (int(cluster_id),),
        ).fetchall()
    result = row_to_dict(cl)
    result["items"] = rows_to_dicts(members)
    return result


def recluster_events(window_days: int = 14) -> Dict[str, Any]:
    cl_stats = cluster_items(window_days=window_days)
    heat_stats = refresh_all_cluster_heats()
    return {"clustering": cl_stats, "heat": heat_stats}


def refresh_heats() -> Dict[str, Any]:
    return refresh_all_cluster_heats()


def compile_periodical(period_type: str = "daily", issue_key: Optional[str] = None) -> Dict[str, Any]:
    return _compile_periodical(period_type=period_type, issue_key=issue_key)


def list_periodicals(period_type: Optional[str] = None, limit: int = 20) -> List[Dict[str, Any]]:
    return _list_periodicals(period_type=period_type, limit=limit)


def build_leaderboard(
    category: Optional[str] = None,
    sort_by: str = "priced_first",
    limit: int = 200,
    query: Optional[str] = None,
) -> Dict[str, Any]:
    return _build_leaderboard(category=category, sort_by=sort_by, limit=limit, query=query)


def run_selectbench(
    samples: Optional[List[Dict[str, Any]]] = None,
    use_llm: bool = False,
    run_name: str = "",
) -> Dict[str, Any]:
    return _run_selectbench(samples=samples, use_llm=use_llm, run_name=run_name)


def list_selectbench_runs(limit: int = 20) -> List[Dict[str, Any]]:
    return _list_selectbench_runs(limit=limit)


def list_prompts() -> List[Dict[str, Any]]:
    return prompts_registry.list_prompts()


def get_prompt(name: str) -> Dict[str, Any]:
    return prompts_registry.load_prompt(name)


def save_prompt(name: str, content: str) -> Dict[str, Any]:
    return prompts_registry.save_prompt(name, content)


def get_selected_rss(base_url: str = "http://localhost:8000", limit: int = 40) -> str:
    return generate_selected_rss(base_url=base_url, limit=limit)


def get_digest_xml(base_url: str = "http://localhost:8000", limit: int = 20) -> str:
    return generate_daily_rss(base_url=base_url, limit=limit)


def get_llms_txt(base_url: str = "http://localhost:8000", limit: int = 25) -> str:
    return generate_llms_txt(base_url=base_url, limit=limit)


__all__ = [
    "build_leaderboard",
    "compile_periodical",
    "fetch_fulltext_markdown",
    "get_cluster_detail",
    "get_digest_xml",
    "get_item_detail",
    "get_llms_txt",
    "get_prompt",
    "get_selected_rss",
    "ingest_source",
    "ingest_webhook_payload",
    "list_clusters",
    "list_items",
    "list_periodicals",
    "list_prompts",
    "list_selectbench_runs",
    "list_sources",
    "process_pending_items",
    "recluster_events",
    "refresh_heats",
    "run_full_pipeline",
    "run_ingest",
    "run_selectbench",
    "save_prompt",
    "update_item_manual",
]
