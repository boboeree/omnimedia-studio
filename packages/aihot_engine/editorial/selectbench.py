"""SelectBench calibration runner scanning scoring thresholds 40..90 (step 2).

Reads labeled evaluation rows from ``INDUSTRY_DIR/gold.example.jsonl`` (supports
both flat records and upstream AIHOT nested ``material/sourceFacts/gold`` rows),
computes precision/recall/F1 across thresholds ``40..90`` step ``2``, and stores
results into ``ai_selectbench_runs``.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from packages.aihot_engine.editorial.scoring import score_item
from packages.aihot_engine.prompts_registry import get_combined_prompt_hash
from packages.core.config import INDUSTRY_DIR
from packages.core.database import get_conn, rows_to_dicts, utc_now

_BUILTIN_FALLBACK_SAMPLES: List[Dict[str, Any]] = [
    {
        "title": "Anthropic releases Claude 4.5 Sonnet with 2x faster coding benchmark scores",
        "summary": "Frontier model update with open evaluation numbers and reduced API token pricing.",
        "source_name": "Anthropic Blog",
        "tier": "T1",
        "label": 1,
    },
    {
        "title": "DeepSeek open-weights R2 reasoning model under MIT license",
        "summary": "Technical report, reproducible benchmarks, and quantized weights on Hugging Face.",
        "source_name": "Hugging Face",
        "tier": "T1",
        "label": 1,
    },
    {
        "title": "Register now for our sponsored AI leadership webinar",
        "summary": "Join our marketing team for a booth preview and exclusive discount code.",
        "source_name": "Promo Wire",
        "tier": "T2",
        "label": 0,
    },
]


def _normalize_gold_row(row: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize either flat dicts or nested AIHOT ``gold.example.jsonl`` records."""
    mat = row.get("material") if isinstance(row.get("material"), dict) else {}
    sf = row.get("sourceFacts") if isinstance(row.get("sourceFacts"), dict) else {}
    gold_obj = row.get("gold") if isinstance(row.get("gold"), dict) else {}

    title = str(
        mat.get("title")
        or mat.get("originalTitle")
        or row.get("original_title")
        or row.get("title")
        or ""
    ).strip()
    summary = str(
        mat.get("bodyZh")
        or mat.get("bodyOriginal")
        or row.get("raw_summary")
        or row.get("summary")
        or ""
    ).strip()
    source_name = str(mat.get("sourceName") or row.get("source_name") or row.get("source") or "GoldSet")
    tier = str(sf.get("sourceTier") or row.get("tier") or "T1_5")

    label = 0
    raw_decision = gold_obj.get("decision")
    if raw_decision is not None:
        ds = str(raw_decision).strip().lower()
        label = 1 if ds in ("select", "selected", "keep", "pass", "1", "true", "yes") else 0
    else:
        for key in ("label", "selected", "gold", "is_selected", "expected"):
            if key in row:
                val = row[key]
                if isinstance(val, bool):
                    label = 1 if val else 0
                elif isinstance(val, (int, float)):
                    label = 1 if val > 0 else 0
                else:
                    label = 1 if str(val).strip().lower() in ("1", "true", "yes", "select", "selected", "pass", "keep") else 0
                break

    return {
        "case_id": str(row.get("caseId") or row.get("id") or ""),
        "original_title": title,
        "raw_summary": summary,
        "source_name": source_name,
        "tier": tier,
        "item_type": str(row.get("item_type") or ""),
        "gold": label,
    }


def load_gold_samples(path: Optional[str | Path] = None) -> List[Dict[str, Any]]:
    """Load gold JSONL samples from disk, falling back to built-in smoke cases."""
    target = Path(path) if path else (Path(INDUSTRY_DIR) / "gold.example.jsonl")
    samples: List[Dict[str, Any]] = []
    if target.exists() and target.is_file():
        for line in target.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if not s:
                continue
            try:
                obj = json.loads(s)
                if isinstance(obj, dict):
                    samples.append(obj)
            except Exception:
                continue
    return samples or list(_BUILTIN_FALLBACK_SAMPLES)


def _table_columns(conn: Any, table: str) -> set[str]:
    return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def run_selectbench(
    samples: Optional[List[Dict[str, Any]]] = None,
    gold_path: Optional[str | Path] = None,
    use_llm: bool = False,
    run_name: str = "",
) -> Dict[str, Any]:
    """Scan thresholds 40..90 (step 2) and persist metrics to ``ai_selectbench_runs``."""
    raw_dataset = samples if samples else load_gold_samples(gold_path)
    dataset = [_normalize_gold_row(r) for r in raw_dataset]
    prompt_hash = get_combined_prompt_hash("prefilter", "selection-score")

    evaluated: List[Dict[str, Any]] = []
    for item in dataset:
        sc = score_item(item, use_llm=use_llm)
        evaluated.append(
            {
                "case_id": item["case_id"],
                "title": item["original_title"][:160],
                "tier": item["tier"],
                "item_type": sc["item_type"],
                "gold": item["gold"],
                "final_score": sc["final_score"],
                "score_1": sc["score_1"],
                "score_2": sc["score_2"],
            }
        )

    curve: List[Dict[str, Any]] = []
    best: Dict[str, Any] | None = None
    n = max(1, len(evaluated))
    for threshold in range(40, 91, 2):
        tp = fp = tn = fn = 0
        for ev in evaluated:
            pred = 1 if ev["final_score"] >= threshold else 0
            gold = ev["gold"]
            if pred == 1 and gold == 1:
                tp += 1
            elif pred == 1 and gold == 0:
                fp += 1
            elif pred == 0 and gold == 0:
                tn += 1
            else:
                fn += 1
        precision = tp / (tp + fp) if (tp + fp) else 0.0
        recall = tp / (tp + fn) if (tp + fn) else 0.0
        f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
        acc = (tp + tn) / n
        point = {
            "threshold": threshold,
            "tp": tp,
            "fp": fp,
            "tn": tn,
            "fn": fn,
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
            "accuracy": round(acc, 4),
        }
        curve.append(point)
        if best is None or (point["f1"], point["precision"], -abs(threshold - 65)) > (
            best["f1"],
            best["precision"],
            -abs(best["threshold"] - 65),
        ):
            best = point

    best = best or {"threshold": 65, "precision": 0.0, "recall": 0.0, "f1": 0.0, "accuracy": 0.0}
    now = utc_now()
    label = run_name or (Path(gold_path).name if gold_path else "gold.example.jsonl")

    result = {
        "dataset_name": label,
        "prompt_hash": prompt_hash,
        "sample_count": len(evaluated),
        "best_threshold": best["threshold"],
        "best_f1": best["f1"],
        "best_precision": best["precision"],
        "best_recall": best["recall"],
        "best_accuracy": best["accuracy"],
        "use_llm": bool(use_llm),
        "curve": curve,
        "cases": evaluated[:80],
        "created_at": now,
    }

    run_id: Optional[int] = None
    with get_conn() as conn:
        cols = _table_columns(conn, "ai_selectbench_runs")
        payload: Dict[str, Any] = {
            "dataset_name": label,
            "prompt_hash": prompt_hash,
            "sample_count": len(evaluated),
            "best_threshold": best["threshold"],
            "best_f1": best["f1"],
            "best_precision": best["precision"],
            "best_recall": best["recall"],
            "curve_json": json.dumps(curve, ensure_ascii=False),
            "cases_json": json.dumps(evaluated[:80], ensure_ascii=False),
            "created_at": now,
        }
        valid = {k: v for k, v in payload.items() if k in cols}
        if valid:
            keys_sql = ", ".join(valid.keys())
            ph = ", ".join("?" for _ in valid)
            cur = conn.execute(f"INSERT INTO ai_selectbench_runs ({keys_sql}) VALUES ({ph})", tuple(valid.values()))
            run_id = int(cur.lastrowid)
            conn.commit()

    result["id"] = run_id
    return result


def list_selectbench_runs(limit: int = 20) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM ai_selectbench_runs ORDER BY id DESC LIMIT ?",
            (int(limit),),
        ).fetchall()
    return rows_to_dicts(rows)
