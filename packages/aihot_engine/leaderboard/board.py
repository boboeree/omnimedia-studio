"""Parses ``SEEDS_DIR/lb-*.json`` into a sorted AI model capability & official API pricing leaderboard.

Supports upstream AIHOT seed formats:
- ``lb-models-*.json``: ``{"models": [[slug, display_name, provider, family, ...]], "aliases": {...}}``
- ``lb-official-prices-*.json``: ``{"verifiedOn": ..., "prices": {slug: [currency, in_1m, out_1m, cache_1m, url]}}``
as well as generic object-list leaderboard JSON files.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from packages.core.config import SEEDS_DIR


def _to_float(val: Any) -> Optional[float]:
    if val is None or val == "" or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    try:
        return float(str(val).strip().lstrip("$¥").replace(",", ""))
    except Exception:
        return None


def _resolve_canonical_slug(slug: str, aliases: Dict[str, str]) -> str:
    cur = slug.lower().strip()
    seen: set[str] = set()
    while cur in aliases and cur not in seen:
        seen.add(cur)
        cur = str(aliases[cur]).lower().strip()
    return cur


def build_leaderboard(
    category: Optional[str] = None,
    sort_by: str = "priced_first",
    limit: int = 200,
    query: Optional[str] = None,
) -> Dict[str, Any]:
    """Load and merge ``lb-models-*.json`` and ``lb-official-prices-*.json`` into a unified table."""
    root = Path(SEEDS_DIR)
    files = sorted(root.glob("lb-*.json")) if root.exists() else []

    models_map: Dict[str, Dict[str, Any]] = {}
    aliases: Dict[str, str] = {}
    price_verified_on = ""
    raw_model_count = 0
    priced_count = 0

    # Pass 1: model catalog files
    for path in files:
        if "price" in path.name.lower():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        if isinstance(data, dict):
            if isinstance(data.get("aliases"), dict):
                for k, v in data["aliases"].items():
                    if isinstance(v, str):
                        aliases[str(k).lower().strip()] = v.lower().strip()
            raw_list = data.get("models") or data.get("items") or []
        elif isinstance(data, list):
            raw_list = data
        else:
            raw_list = []

        for entry in raw_list:
            if isinstance(entry, list) and len(entry) >= 3:
                slug = str(entry[0] or "").strip()
                if not slug:
                    continue
                display = str(entry[1] or slug).strip()
                provider = str(entry[2] or "Other").strip()
                family = str(entry[3] or "").strip() if len(entry) > 3 else ""
                score = _to_float(entry[4]) if len(entry) > 4 else None
                models_map[slug.lower()] = {
                    "slug": slug,
                    "model": display,
                    "provider": provider,
                    "family": family,
                    "score": round(score, 2) if score is not None else None,
                    "currency": "",
                    "input_price_per_1m": None,
                    "output_price_per_1m": None,
                    "cache_read_per_1m": None,
                    "pricing_url": "",
                }
                raw_model_count += 1
            elif isinstance(entry, dict):
                slug = str(entry.get("slug") or entry.get("id") or entry.get("model") or entry.get("name") or "").strip()
                if not slug:
                    continue
                models_map[slug.lower()] = {
                    "slug": slug,
                    "model": str(entry.get("name") or entry.get("model") or slug).strip(),
                    "provider": str(entry.get("provider") or entry.get("org") or "Other").strip(),
                    "family": str(entry.get("family") or "").strip(),
                    "score": _to_float(entry.get("score") or entry.get("elo") or entry.get("rating")),
                    "currency": str(entry.get("currency") or ""),
                    "input_price_per_1m": _to_float(entry.get("input_price") or entry.get("input_per_1m")),
                    "output_price_per_1m": _to_float(entry.get("output_price") or entry.get("output_per_1m")),
                    "cache_read_per_1m": _to_float(entry.get("cache_price") or entry.get("cache_read_per_1m")),
                    "pricing_url": str(entry.get("pricing_url") or ""),
                }
                raw_model_count += 1

    # Pass 2: official API pricing files
    for path in files:
        if "price" not in path.name.lower():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(data, dict):
            continue
        price_verified_on = str(data.get("verifiedOn") or price_verified_on)
        prices = data.get("prices") or {}
        if not isinstance(prices, dict):
            continue
        for slug, val in prices.items():
            key = _resolve_canonical_slug(str(slug), aliases)
            if not isinstance(val, list) or len(val) < 3:
                continue
            currency = str(val[0] or "USD")
            in_p = _to_float(val[1])
            out_p = _to_float(val[2])
            cache_p = _to_float(val[3]) if len(val) > 3 else None
            doc_url = str(val[4] or "") if len(val) > 4 else ""
            if key not in models_map:
                # Infer provider from slug prefix
                low_s = str(slug).lower()
                provider = (
                    "Anthropic" if "claude" in low_s
                    else "OpenAI" if any(k in low_s for k in ("gpt", "o3", "o4", "codex"))
                    else "Google" if "gemini" in low_s
                    else "DeepSeek" if "deepseek" in low_s
                    else "Alibaba/Qwen" if "qwen" in low_s
                    else "xAI" if "grok" in low_s
                    else "Moonshot/Kimi" if "kimi" in low_s
                    else "Zhipu/GLM" if "glm" in low_s
                    else "MiniMax" if "minimax" in low_s
                    else "Other"
                )
                models_map[key] = {
                    "slug": str(slug),
                    "model": str(slug).replace("-", " ").title(),
                    "provider": provider,
                    "family": "",
                    "score": None,
                    "currency": currency,
                    "input_price_per_1m": in_p,
                    "output_price_per_1m": out_p,
                    "cache_read_per_1m": cache_p,
                    "pricing_url": doc_url,
                }
            else:
                target = models_map[key]
                target["currency"] = currency
                target["input_price_per_1m"] = in_p
                target["output_price_per_1m"] = out_p
                target["cache_read_per_1m"] = cache_p
                target["pricing_url"] = doc_url
            priced_count += 1

    rows = list(models_map.values())
    if category and category.lower() not in ("all", ""):
        cat_l = category.lower().strip()
        if cat_l in ("priced", "pricing", "prices"):
            rows = [r for r in rows if r["input_price_per_1m"] is not None]
        else:
            rows = [r for r in rows if cat_l in r["provider"].lower() or cat_l in r["family"].lower()]
    if query:
        q_l = query.lower().strip()
        rows = [r for r in rows if q_l in r["model"].lower() or q_l in r["slug"].lower() or q_l in r["provider"].lower()]

    if sort_by == "price":
        rows.sort(
            key=lambda x: (
                x["input_price_per_1m"] is not None,
                -(x["input_price_per_1m"] if x["input_price_per_1m"] is not None else 9999.0),
                x["model"].lower(),
            ),
            reverse=True,
        )
    elif sort_by == "score":
        rows.sort(
            key=lambda x: (
                x["score"] is not None,
                x["score"] or -1.0,
                x["input_price_per_1m"] is not None,
            ),
            reverse=True,
        )
    else:
        rows.sort(
            key=lambda x: (
                x["input_price_per_1m"] is not None,
                x["score"] is not None,
                x["score"] or 0.0,
                -(x["input_price_per_1m"] if x["input_price_per_1m"] is not None else 9999.0),
            ),
            reverse=True,
        )

    providers = sorted({r["provider"] for r in models_map.values() if r["provider"]})
    limited = rows[: int(limit)]
    for idx, r in enumerate(limited, start=1):
        r["rank"] = idx

    return {
        "seed_files": [p.name for p in files],
        "price_verified_on": price_verified_on,
        "total_catalog_models": len(models_map),
        "raw_model_entries": raw_model_count,
        "priced_model_count": sum(1 for r in models_map.values() if r["input_price_per_1m"] is not None),
        "providers": providers,
        "model_count": len(rows),
        "models": limited,
    }
