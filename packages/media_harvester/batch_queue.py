"""Bounded-concurrency multi-URL & copy-paste share text batch harvester."""

from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
import time
import uuid
from pathlib import Path
from typing import Any

from .broll_search import download_broll_item
from .storage_repo import normalize_tags
from .url_router import parse_and_route_url
from .ytdlp_engine import harvest_with_ytdlp


def _split_raw_batch_lines(raw_lines: str | list[str] | tuple[str, ...]) -> list[str]:
    if isinstance(raw_lines, str):
        candidates = raw_lines.splitlines()
    elif isinstance(raw_lines, (list, tuple)):
        candidates = []
        for item in raw_lines:
            if isinstance(item, str):
                candidates.extend(item.splitlines())
            elif item is not None:
                candidates.append(str(item))
    else:
        return []

    out: list[str] = []
    for line in candidates:
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        out.append(s)
    return out


def _deduplicate_batch_inputs(lines: list[str]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Parse and deduplicate mixed share texts/URLs while preserving input order."""
    seen_keys: set[str] = set()
    unique_entries: list[dict[str, Any]] = []
    skipped_entries: list[dict[str, Any]] = []

    for idx, line in enumerate(lines):
        routed = parse_and_route_url(line, resolve_redirects=False)
        if not routed.get("valid") or not routed.get("url"):
            skipped_entries.append(
                {
                    "index": idx,
                    "raw_input": line,
                    "platform": "unknown",
                    "url": "",
                    "status": "invalid_url",
                    "error": "未能从该行识别有效链接或分享口令",
                }
            )
            continue

        dedup_key = (
            f"{routed['platform']}:{routed['item_id']}"
            if routed.get("item_id")
            else f"{routed['platform']}:{routed['url']}"
        )
        if dedup_key in seen_keys:
            skipped_entries.append(
                {
                    "index": idx,
                    "raw_input": line,
                    "platform": routed["platform"],
                    "url": routed["url"],
                    "status": "skipped_duplicate",
                    "error": "重复链接已自动去重跳过",
                }
            )
            continue

        seen_keys.add(dedup_key)
        unique_entries.append(
            {
                "index": idx,
                "raw_input": line,
                "route": routed,
            }
        )

    return unique_entries, skipped_entries


def _harvest_one_entry(
    entry: dict[str, Any],
    *,
    quality: str,
    mode: str,
    max_seconds: float | int | None,
    auto_dewatermark: bool,
    tags: list[str],
    cookies_path: str | Path | None,
) -> dict[str, Any]:
    t0 = time.monotonic()
    route = entry["route"]
    try:
        raw_url = str(route.get("url") or entry["raw_input"]).strip()
        if raw_url.startswith(("procedural://", "archive://item/")):
            res = download_broll_item(
                raw_url,
                tags=tags,
                max_seconds=float(max_seconds or 12),
            )
        else:
            res = harvest_with_ytdlp(
                entry["raw_input"],
                quality=quality,
                mode=mode,
                max_seconds=max_seconds,
                auto_dewatermark=auto_dewatermark,
                cookies_path=cookies_path,
                tags=tags,
            )
        return {
            "index": entry["index"],
            "raw_input": entry["raw_input"],
            "platform": res.get("source_platform") or route["platform"],
            "url": res.get("source_url") or route["url"],
            "status": "completed",
            "elapsed_sec": round(time.monotonic() - t0, 2),
            "asset_id": res.get("asset_id"),
            "broll_id": res.get("broll_id"),
            "title": res.get("title"),
            "media_url": res.get("media_url"),
            "cover_url": res.get("cover_url"),
            "asset": res.get("asset") or res,
            "error": "",
        }
    except Exception as exc:
        return {
            "index": entry["index"],
            "raw_input": entry["raw_input"],
            "platform": route["platform"],
            "url": route["url"],
            "status": "failed",
            "elapsed_sec": round(time.monotonic() - t0, 2),
            "asset_id": 0,
            "broll_id": 0,
            "title": route.get("share_title_hint") or "",
            "media_url": "",
            "cover_url": "",
            "asset": None,
            "error": str(exc)[:360],
        }


def batch_harvest_urls(
    raw_lines: str | list[str] | tuple[str, ...],
    quality: str = "720p",
    mode: str = "video",
    max_seconds: float | int | None = 45,
    auto_dewatermark: bool = False,
    tags: list[str] | str | None = None,
    max_workers: int = 3,
    cookies_path: str | Path | None = None,
) -> dict[str, Any]:
    """Parse multi-line share texts/URLs, deduplicate, and harvest with `ThreadPoolExecutor(max_workers=3)`."""
    batch_id = f"batch_{uuid.uuid4().hex[:10]}"
    lines = _split_raw_batch_lines(raw_lines)
    unique_entries, skipped_entries = _deduplicate_batch_inputs(lines)
    norm_tags = normalize_tags(["batch_harvest", *(normalize_tags(tags))])
    safe_workers = max(1, min(6, int(max_workers or 3)))

    executed_results: list[dict[str, Any]] = []
    if unique_entries:
        with ThreadPoolExecutor(max_workers=min(safe_workers, len(unique_entries))) as pool:
            futures = [
                pool.submit(
                    _harvest_one_entry,
                    entry,
                    quality=quality,
                    mode=mode,
                    max_seconds=max_seconds,
                    auto_dewatermark=auto_dewatermark,
                    tags=norm_tags,
                    cookies_path=cookies_path,
                )
                for entry in unique_entries
            ]
            for fut in futures:
                executed_results.append(fut.result())

    all_results = sorted([*executed_results, *skipped_entries], key=lambda r: int(r.get("index", 0)))
    assets = [r["asset"] for r in executed_results if r.get("status") == "completed" and r.get("asset")]
    succeeded = sum(1 for r in executed_results if r.get("status") == "completed")
    failed = sum(1 for r in executed_results if r.get("status") == "failed")
    dups = sum(1 for r in skipped_entries if r.get("status") == "skipped_duplicate")

    return {
        "ok": succeeded > 0 or len(unique_entries) == 0,
        "batch_id": batch_id,
        "total_inputs": len(lines),
        "unique_urls": len(unique_entries),
        "duplicates_skipped": dups,
        "succeeded": succeeded,
        "failed": failed,
        "results": all_results,
        "assets": assets,
        "items": assets,
    }


async def batch_harvest_urls_async(
    raw_lines: str | list[str] | tuple[str, ...],
    quality: str = "720p",
    mode: str = "video",
    max_seconds: float | int | None = 45,
    auto_dewatermark: bool = False,
    tags: list[str] | str | None = None,
    max_workers: int = 3,
    cookies_path: str | Path | None = None,
) -> dict[str, Any]:
    """Async counterpart using `asyncio.gather` + bounded `asyncio.Semaphore(3)`."""
    batch_id = f"batch_{uuid.uuid4().hex[:10]}"
    lines = _split_raw_batch_lines(raw_lines)
    unique_entries, skipped_entries = _deduplicate_batch_inputs(lines)
    norm_tags = normalize_tags(["batch_harvest", *(normalize_tags(tags))])
    sem = asyncio.Semaphore(max(1, min(6, int(max_workers or 3))))

    async def _run_entry(entry: dict[str, Any]) -> dict[str, Any]:
        async with sem:
            return await asyncio.to_thread(
                _harvest_one_entry,
                entry,
                quality=quality,
                mode=mode,
                max_seconds=max_seconds,
                auto_dewatermark=auto_dewatermark,
                tags=norm_tags,
                cookies_path=cookies_path,
            )

    executed_results = list(await asyncio.gather(*(_run_entry(e) for e in unique_entries))) if unique_entries else []
    all_results = sorted([*executed_results, *skipped_entries], key=lambda r: int(r.get("index", 0)))
    assets = [r["asset"] for r in executed_results if r.get("status") == "completed" and r.get("asset")]
    succeeded = sum(1 for r in executed_results if r.get("status") == "completed")
    failed = sum(1 for r in executed_results if r.get("status") == "failed")
    dups = sum(1 for r in skipped_entries if r.get("status") == "skipped_duplicate")

    return {
        "ok": succeeded > 0 or len(unique_entries) == 0,
        "batch_id": batch_id,
        "total_inputs": len(lines),
        "unique_urls": len(unique_entries),
        "duplicates_skipped": dups,
        "succeeded": succeeded,
        "failed": failed,
        "results": all_results,
        "assets": assets,
        "items": assets,
    }
