"""14-day window event clustering using BM25 + character n-gram cosine similarity.

Classifies pairs as ``same_event``, ``followup``, or ``distinct``. Respects
``manual_locked`` clusters/items so human curation is never overwritten.
"""
from __future__ import annotations

import json
import math
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from packages.core.database import get_conn, rows_to_dicts, utc_now

try:
    from rank_bm25 import BM25Okapi  # type: ignore
except ImportError:  # pragma: no cover
    BM25Okapi = None

_STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "into", "over", "after",
    "about", "your", "their", "will", "have", "has", "been", "are", "was", "were",
    "new", "how", "why", "its", "our", "you", "can", "all", "out", "now", "more",
    "via", "app", "api", "ai", "大模型", "人工智能", "发布", "最新", "正式",
}


class _SimpleBM25:
    """Pure-Python BM25Okapi fallback used when ``rank_bm25`` is not installed."""

    def __init__(self, corpus: List[List[str]], k1: float = 1.5, b: float = 0.75) -> None:
        self.corpus = corpus
        self.k1 = k1
        self.b = b
        self.n_docs = len(corpus)
        self.doc_lens = [len(doc) for doc in corpus]
        self.avgdl = (sum(self.doc_lens) / self.n_docs) if self.n_docs else 1.0
        self.tf: List[Counter[str]] = [Counter(doc) for doc in corpus]
        df: Counter[str] = Counter()
        for counts in self.tf:
            for term in counts:
                df[term] += 1
        self.idf: Dict[str, float] = {
            term: math.log(1.0 + (self.n_docs - freq + 0.5) / (freq + 0.5))
            for term, freq in df.items()
        }

    def get_scores(self, query: List[str]) -> List[float]:
        scores = [0.0] * self.n_docs
        if not query or not self.n_docs:
            return scores
        for term in query:
            idf = self.idf.get(term)
            if idf is None:
                continue
            for idx, counts in enumerate(self.tf):
                freq = counts.get(term, 0)
                if not freq:
                    continue
                dl = self.doc_lens[idx]
                denom = freq + self.k1 * (1.0 - self.b + self.b * dl / max(1.0, self.avgdl))
                scores[idx] += idf * (freq * (self.k1 + 1.0) / denom)
        return scores


def _parse_ts(val: str | None) -> datetime:
    if not val:
        return datetime.now(timezone.utc)
    s = str(val).strip().replace("Z", "+00:00")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(s[:19], fmt)
            return dt.replace(tzinfo=timezone.utc)
        except Exception:
            continue
    try:
        dt = datetime.fromisoformat(s)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def tokenise_mixed(text: str) -> List[str]:
    """Tokenize mixed English/Chinese text into words and CJK bigrams."""
    s = (text or "").lower()
    en_tokens = [w for w in re.findall(r"[a-z0-9][a-z0-9._+-]{1,}", s) if w not in _STOPWORDS]
    zh_runs = re.findall(r"[\u4e00-\u9fff]+", s)
    zh_tokens: List[str] = []
    for run in zh_runs:
        if len(run) == 1:
            zh_tokens.append(run)
        else:
            zh_tokens.extend(run[i : i + 2] for i in range(len(run) - 1))
    return [t for t in (en_tokens + zh_tokens) if t not in _STOPWORDS]


def _char_ngrams(text: str, n: int = 3) -> Counter[str]:
    cleaned = re.sub(r"\s+", " ", re.sub(r"[^\w\u4e00-\u9fff ]+", " ", (text or "").lower())).strip()
    if not cleaned:
        return Counter()
    if len(cleaned) <= n:
        return Counter({cleaned: 1})
    return Counter(cleaned[i : i + n] for i in range(len(cleaned) - n + 1))


def char_ngram_cosine(a: str, b: str, n: int = 3) -> float:
    """Compute character n-gram cosine similarity in ``[0, 1]``."""
    ca = _char_ngrams(a, n=n)
    cb = _char_ngrams(b, n=n)
    if not ca or not cb:
        return 0.0
    common = set(ca) & set(cb)
    dot = sum(ca[k] * cb[k] for k in common)
    norm_a = math.sqrt(sum(v * v for v in ca.values()))
    norm_b = math.sqrt(sum(v * v for v in cb.values()))
    if not norm_a or not norm_b:
        return 0.0
    return dot / (norm_a * norm_b)


def _entity_overlap(e1: List[str], e2: List[str]) -> float:
    s1 = {str(x).lower() for x in e1 if x}
    s2 = {str(x).lower() for x in e2 if x}
    if not s1 or not s2:
        return 0.0
    return len(s1 & s2) / max(1, min(len(s1), len(s2)))


def classify_relation(
    bm25_norm: float,
    cosine_sim: float,
    entity_jaccard: float,
    hours_apart: float,
) -> Tuple[str, float]:
    """Return ``(relation, combined_score)`` in ``same_event | followup | distinct``."""
    combined = 0.45 * cosine_sim + 0.35 * bm25_norm + 0.20 * entity_jaccard
    if (combined >= 0.56 or (cosine_sim >= 0.52 and bm25_norm >= 0.45)) and hours_apart <= 72:
        return "same_event", round(combined, 4)
    if combined >= 0.38 or (entity_jaccard >= 0.65 and cosine_sim >= 0.28 and hours_apart <= 24 * 14):
        return "followup", round(combined, 4)
    return "distinct", round(combined, 4)


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def _parse_json_list(val: Any) -> List[str]:
    if isinstance(val, list):
        return [str(x) for x in val]
    if not val:
        return []
    try:
        parsed = json.loads(str(val))
        return [str(x) for x in parsed] if isinstance(parsed, list) else []
    except Exception:
        return []


def _item_text(item: Dict[str, Any]) -> str:
    return " ".join(
        part
        for part in (
            str(item.get("zh_title") or ""),
            str(item.get("original_title") or ""),
            str(item.get("answer_summary") or item.get("raw_summary") or "")[:240],
        )
        if part
    )


def cluster_items(window_days: int = 14, max_items: int = 400) -> Dict[str, Any]:
    """Cluster recent ``ai_items`` into ``ai_clusters`` and ``ai_cluster_relations``."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=window_days)).strftime("%Y-%m-%d %H:%M:%S")
    now = utc_now()

    with get_conn() as conn:
        item_cols = _table_columns(conn, "ai_items")
        cluster_cols = _table_columns(conn, "ai_clusters")
        rel_cols = _table_columns(conn, "ai_cluster_relations")

        order_col = "published_at" if "published_at" in item_cols else "created_at"
        rows = conn.execute(
            f"SELECT * FROM ai_items WHERE prefilter_status != 'BLOCK' AND {order_col} >= ? "
            f"ORDER BY {order_col} ASC, id ASC LIMIT ?",
            (cutoff, int(max_items)),
        ).fetchall()
        items = rows_to_dicts(rows)

        # Load existing locked clusters so manual curation is respected
        existing_clusters = rows_to_dicts(conn.execute("SELECT * FROM ai_clusters").fetchall())
        locked_cluster_ids = {
            int(c["id"]) for c in existing_clusters if int(c.get("manual_locked") or 0) == 1
        }
        cluster_by_id: Dict[int, Dict[str, Any]] = {int(c["id"]): c for c in existing_clusters}

        if not items:
            return {
                "items_processed": 0,
                "clusters_created": 0,
                "clusters_updated": 0,
                "relations_written": 0,
                "bm25_backend": "rank_bm25" if BM25Okapi is not None else "builtin_okapi",
            }

        # Build representative documents for items & locked clusters
        docs_text: List[str] = [_item_text(it) for it in items]
        docs_tokens: List[List[str]] = [tokenise_mixed(t) for t in docs_text]
        docs_entities: List[List[str]] = [
            _parse_json_list(it.get("entities_json") or it.get("entities")) for it in items
        ]
        docs_ts: List[datetime] = [
            _parse_ts(it.get("published_at") or it.get("created_at")) for it in items
        ]

        # Ensure non-empty corpus for BM25
        safe_corpus = [toks if toks else ["empty"] for toks in docs_tokens]
        bm25 = BM25Okapi(safe_corpus) if BM25Okapi is not None else _SimpleBM25(safe_corpus)

        # Assign items sequentially to an existing cluster (by max similarity) or create new cluster
        cluster_members: Dict[int, List[int]] = {}
        cluster_rep_idx: Dict[int, int] = {}
        for cid in locked_cluster_ids:
            cluster_members[cid] = []

        # Preserve locked assignments first
        for idx, it in enumerate(items):
            cid = it.get("cluster_id")
            if cid is not None and int(cid) in locked_cluster_ids:
                c_int = int(cid)
                cluster_members.setdefault(c_int, []).append(idx)
                cluster_rep_idx.setdefault(c_int, idx)

        clusters_created = 0
        clusters_updated = 0
        relations_to_insert: List[Tuple[int, int, str, float]] = []

        # Map each unlocked item index to its assigned cluster_id
        assigned_cluster: Dict[int, int] = {}
        for idx, it in enumerate(items):
            existing_cid = it.get("cluster_id")
            if existing_cid is not None and int(existing_cid) in locked_cluster_ids:
                assigned_cluster[idx] = int(existing_cid)
                continue

            q_tokens = docs_tokens[idx]
            raw_scores = bm25.get_scores(q_tokens) if q_tokens else [0.0] * len(items)
            max_bm25 = max([float(s) for i, s in enumerate(raw_scores) if i != idx], default=1.0)
            if max_bm25 <= 0:
                max_bm25 = 1.0

            best_cid: Optional[int] = None
            best_rel = "distinct"
            best_score = 0.0
            best_match_idx: Optional[int] = None

            for cid, member_idxs in cluster_members.items():
                if not member_idxs:
                    continue
                rep_i = member_idxs[0]
                hours_apart = abs((docs_ts[idx] - docs_ts[rep_i]).total_seconds()) / 3600.0
                if hours_apart > window_days * 24:
                    continue
                bm25_norm = min(1.0, max(0.0, float(raw_scores[rep_i]) / max_bm25))
                cos = char_ngram_cosine(docs_text[idx], docs_text[rep_i], n=3)
                ent = _entity_overlap(docs_entities[idx], docs_entities[rep_i])
                rel, comb = classify_relation(bm25_norm, cos, ent, hours_apart)
                if rel != "distinct" and comb > best_score:
                    best_score = comb
                    best_rel = rel
                    best_cid = cid
                    best_match_idx = rep_i

            if best_cid is None:
                # Re-use item's existing unlocked cluster when possible to keep IDs stable
                reuse_cid = int(existing_cid) if (existing_cid and int(existing_cid) in cluster_by_id and int(existing_cid) not in locked_cluster_ids) else None
                if reuse_cid is not None and reuse_cid not in cluster_members:
                    cid = reuse_cid
                    clusters_updated += 1
                else:
                    title = str(it.get("zh_title") or it.get("original_title") or "AI 事件")[:180]
                    src_name = str(it.get("source_name") or "")
                    payload: Dict[str, Any] = {
                        "title": title,
                        "story_digest": str(it.get("answer_summary") or it.get("raw_summary") or "")[:400],
                        "primary_item_id": it.get("id"),
                        "item_ids_json": json.dumps([it.get("id")], ensure_ascii=False),
                        "source_names_json": json.dumps([src_name] if src_name else [], ensure_ascii=False),
                        "unique_source_count": 1 if src_name else 0,
                        "item_count": 1,
                        "heat_score": float(it.get("final_score") or 50),
                        "delta_6h": 0.0,
                        "is_rising": 0,
                        "is_new": 1,
                        "category": str(it.get("category") or "industry"),
                        "entities_json": json.dumps(docs_entities[idx], ensure_ascii=False),
                        "manual_locked": 0,
                        "first_seen_at": str(it.get("published_at") or now),
                        "last_seen_at": str(it.get("published_at") or now),
                        "updated_at": now,
                        "created_at": now,
                    }
                    valid = {k: v for k, v in payload.items() if k in cluster_cols}
                    cur = conn.execute(
                        f"INSERT INTO ai_clusters ({', '.join(valid.keys())}) VALUES ({', '.join('?' for _ in valid)})",
                        tuple(valid.values()),
                    )
                    cid = int(cur.lastrowid)
                    clusters_created += 1
                cluster_members[cid] = [idx]
                cluster_rep_idx[cid] = idx
                assigned_cluster[idx] = cid
            else:
                cluster_members[best_cid].append(idx)
                assigned_cluster[idx] = best_cid
                if best_match_idx is not None:
                    relations_to_insert.append(
                        (best_cid, int(it["id"]), int(items[best_match_idx]["id"]), best_rel, best_score)
                    )

            conn.execute("UPDATE ai_items SET cluster_id = ? WHERE id = ?", (assigned_cluster[idx], it["id"]))

        # Update cluster counts/timestamps for unlocked clusters
        for cid, member_idxs in cluster_members.items():
            if cid in locked_cluster_ids or not member_idxs:
                continue
            member_items = [items[i] for i in member_idxs]
            member_items.sort(key=lambda x: int(x.get("final_score") or 0), reverse=True)
            rep = member_items[0]
            src_names = list(dict.fromkeys(str(x.get("source_name") or "") for x in member_items if x.get("source_name")))
            merged_entities: List[str] = []
            for mi in member_idxs:
                for ent in docs_entities[mi]:
                    if ent not in merged_entities:
                        merged_entities.append(ent)
            times = sorted(str(x.get("published_at") or x.get("created_at") or now) for x in member_items)
            updates: Dict[str, Any] = {
                "title": str(rep.get("zh_title") or rep.get("original_title") or "AI 事件")[:180],
                "primary_item_id": rep.get("id"),
                "item_ids_json": json.dumps([int(x["id"]) for x in member_items], ensure_ascii=False),
                "source_names_json": json.dumps(src_names, ensure_ascii=False),
                "unique_source_count": len(src_names),
                "item_count": len(member_items),
                "category": str(rep.get("category") or "industry"),
                "entities_json": json.dumps(merged_entities[:8], ensure_ascii=False),
                "first_seen_at": times[0],
                "last_seen_at": times[-1],
                "updated_at": now,
            }
            valid_u = {k: v for k, v in updates.items() if k in cluster_cols}
            if valid_u:
                set_sql = ", ".join(f"{k} = ?" for k in valid_u)
                conn.execute(f"UPDATE ai_clusters SET {set_sql} WHERE id = ?", (*valid_u.values(), cid))
                clusters_updated += 1

        # Write exact ai_cluster_relations records
        relations_written = 0
        if rel_cols and relations_to_insert:
            for cid, item_id, other_id, rel, score in relations_to_insert:
                row_d = {
                    "cluster_id": cid,
                    "item_id": item_id,
                    "other_item_id": other_id,
                    "relation": rel,
                    "similarity": score,
                    "reason": f"BM25 + char 3-gram cosine ({score:.2f})",
                    "manual_locked": 0,
                    "created_at": now,
                }
                vd = {k: v for k, v in row_d.items() if k in rel_cols}
                if vd:
                    try:
                        conn.execute(
                            f"INSERT INTO ai_cluster_relations ({', '.join(vd.keys())}) VALUES ({', '.join('?' for _ in vd)})",
                            tuple(vd.values()),
                        )
                        relations_written += 1
                    except Exception:
                        pass
        conn.commit()

    return {
        "items_processed": len(items),
        "clusters_created": clusters_created,
        "clusters_updated": clusters_updated,
        "relations_written": relations_written,
        "locked_clusters_preserved": len(locked_cluster_ids),
        "bm25_backend": "rank_bm25" if BM25Okapi is not None else "builtin_okapi",
    }
