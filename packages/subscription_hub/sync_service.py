"""Subscription persistence and concurrent HTTPX synchronization service.

Manages ``creator_subscriptions`` rows with a defensive schema helper so it runs
cleanly before or after ``packages.core.migrations``, pulls latest creator feed
items concurrently via ``httpx.AsyncClient``, and optionally promotes top items
into ``scraped_articles`` or ``topic_dossiers``.
"""

from __future__ import annotations

import asyncio
import json
import sqlite3
from typing import Any

import httpx

from packages.core.database import get_conn, row_to_dict, rows_to_dicts, utc_now

from .feed_parsers import (
    parse_bilibili_archives_json,
    parse_hn_algolia_json,
    parse_json_feed,
    parse_juejin_json,
    parse_sogou_wechat_html,
    parse_xml_feed,
)
from .reader_extractor import (
    READER_UA,
    _run_coro_sync,
    extract_clean_reader_view_async,
    persist_reader_to_scraped_articles,
)
from .templates import DEFAULT_SEED_SUBSCRIPTIONS, resolve_subscription_spec

_CREATOR_SUBSCRIPTIONS_DDL = """
CREATE TABLE IF NOT EXISTS creator_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    sub_type TEXT NOT NULL,
    target_id_or_url TEXT NOT NULL,
    category TEXT DEFAULT '科技',
    check_interval_min INTEGER DEFAULT 60,
    enabled INTEGER DEFAULT 1,
    last_synced_at TEXT DEFAULT '',
    last_item_count INTEGER DEFAULT 0,
    items_preview_json TEXT DEFAULT '[]',
    created_at TEXT NOT NULL
);
"""

_SEED_FLAG_KEY = "subscriptions_seeded_v3"


def ensure_subscriptions_table(conn: sqlite3.Connection, seed_defaults: bool = True) -> None:
    """Idempotently ensure ``creator_subscriptions`` exists and optionally seed 3 defaults once."""
    conn.executescript(_CREATOR_SUBSCRIPTIONS_DDL)
    if not seed_defaults:
        return

    already_seeded = False
    has_settings = (
        conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings' LIMIT 1"
        ).fetchone()
        is not None
    )
    if has_settings:
        flag_row = conn.execute(
            "SELECT value FROM settings WHERE key = ? LIMIT 1", (_SEED_FLAG_KEY,)
        ).fetchone()
        if flag_row and str(flag_row[0]) == "1":
            already_seeded = True

    count_row = conn.execute("SELECT COUNT(*) FROM creator_subscriptions").fetchone()
    row_count = int(count_row[0]) if count_row else 0

    if row_count == 0 and not already_seeded:
        now = utc_now()
        for seed in DEFAULT_SEED_SUBSCRIPTIONS:
            conn.execute(
                """
                INSERT INTO creator_subscriptions (
                    name, sub_type, target_id_or_url, category,
                    check_interval_min, enabled, last_synced_at,
                    last_item_count, items_preview_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, '', 0, '[]', ?)
                """,
                (
                    str(seed["name"]),
                    str(seed["sub_type"]),
                    str(seed["target_id_or_url"]),
                    str(seed.get("category", "科技")),
                    int(seed.get("check_interval_min", 60)),
                    int(seed.get("enabled", 1)),
                    now,
                ),
            )
        if has_settings:
            conn.execute(
                """
                INSERT INTO settings (key, value, updated_at)
                VALUES (?, '1', ?)
                ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
                """,
                (_SEED_FLAG_KEY, now),
            )
        conn.commit()
    elif row_count > 0 and has_settings and not already_seeded:
        conn.execute(
            """
            INSERT INTO settings (key, value, updated_at)
            VALUES (?, '1', ?)
            ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
            """,
            (_SEED_FLAG_KEY, utc_now()),
        )
        conn.commit()


def _enrich_subscription_dict(row_dict: dict[str, Any] | None) -> dict[str, Any] | None:
    if row_dict is None:
        return None
    enriched = dict(row_dict)
    preview = enriched.get("items_preview")
    if not isinstance(preview, list):
        try:
            preview = json.loads(str(enriched.get("items_preview_json") or "[]"))
        except json.JSONDecodeError:
            preview = []
    enriched["items_preview"] = preview if isinstance(preview, list) else []
    enriched["items"] = enriched["items_preview"]
    enriched["enabled"] = int(bool(enriched.get("enabled", 1)))
    return enriched


def _emit_event_safe(event_type: str, entity_id: str, payload: dict[str, Any]) -> None:
    """Publish a domain event if ``packages.core.events`` is available."""
    try:
        from packages.core import events as core_events  # type: ignore

        bus = getattr(core_events, "event_bus", None) or getattr(core_events, "get_event_bus", lambda: None)()
        if bus is not None and hasattr(bus, "publish_sync"):
            bus.publish_sync(event_type, "subscription_hub", entity_id=entity_id, payload=payload)
        elif hasattr(core_events, "publish_event"):
            core_events.publish_event(event_type, "subscription_hub", entity_id=entity_id, payload=payload)
    except Exception:
        pass


def list_subscriptions(
    enabled_only: bool = False,
    category: str | None = None,
    sub_type: str | None = None,
) -> list[dict[str, Any]]:
    """List creator subscriptions ordered by enabled status and ID."""
    clauses: list[str] = []
    params: list[Any] = []
    if enabled_only:
        clauses.append("enabled = 1")
    if category and category != "all":
        clauses.append("category = ?")
        params.append(category.strip())
    if sub_type and sub_type != "all":
        clauses.append("sub_type = ?")
        params.append(sub_type.strip())
    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    with get_conn() as conn:
        ensure_subscriptions_table(conn, seed_defaults=True)
        rows = conn.execute(
            f"SELECT * FROM creator_subscriptions {where_sql} ORDER BY enabled DESC, id DESC",
            tuple(params),
        ).fetchall()
    return [d for d in (_enrich_subscription_dict(r) for r in rows_to_dicts(rows)) if d is not None]


def get_subscription(sub_id: int) -> dict[str, Any] | None:
    """Fetch a single subscription row by ID."""
    with get_conn() as conn:
        ensure_subscriptions_table(conn, seed_defaults=True)
        row = conn.execute(
            "SELECT * FROM creator_subscriptions WHERE id = ? LIMIT 1",
            (int(sub_id),),
        ).fetchone()
    return _enrich_subscription_dict(row_to_dict(row))


def add_subscription(
    name: str,
    sub_type: str,
    target_id_or_url: str,
    category: str = "科技",
    check_interval_min: int = 60,
    enabled: bool | int = 1,
    auto_sync: bool = False,
) -> dict[str, Any]:
    """Validate and insert a new creator subscription."""
    clean_name = (name or "").strip()
    clean_type = (sub_type or "custom_rss").strip().lower()
    clean_target = (target_id_or_url or "").strip()
    if not clean_target:
        raise ValueError("订阅目标 (target_id_or_url) 不能为空")

    # Validate target syntax early via template spec resolver
    spec = resolve_subscription_spec(clean_type, clean_target)
    if not clean_name:
        clean_name = f"{clean_type} · {spec['normalized_target']}"[:100]

    interval = max(5, min(1440, int(check_interval_min or 60)))
    enabled_int = 1 if enabled else 0
    now = utc_now()

    with get_conn() as conn:
        ensure_subscriptions_table(conn, seed_defaults=True)
        cur = conn.execute(
            """
            INSERT INTO creator_subscriptions (
                name, sub_type, target_id_or_url, category,
                check_interval_min, enabled, last_synced_at,
                last_item_count, items_preview_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, '', 0, '[]', ?)
            """,
            (
                clean_name,
                clean_type,
                clean_target,
                (category or "科技").strip() or "科技",
                interval,
                enabled_int,
                now,
            ),
        )
        new_id = int(cur.lastrowid)
        conn.commit()

    _emit_event_safe("subscription.created", str(new_id), {"name": clean_name, "sub_type": clean_type})
    if auto_sync:
        return sync_subscription(new_id)
    created = get_subscription(new_id)
    assert created is not None
    return created


def toggle_subscription(sub_id: int, enabled: bool | int | None = None) -> dict[str, Any]:
    """Enable/disable a subscription (flips current state when ``enabled`` is None)."""
    with get_conn() as conn:
        ensure_subscriptions_table(conn, seed_defaults=True)
        row = conn.execute(
            "SELECT * FROM creator_subscriptions WHERE id = ? LIMIT 1",
            (int(sub_id),),
        ).fetchone()
        if row is None:
            raise ValueError(f"未找到订阅源 #{sub_id}")
        new_enabled = (0 if int(row["enabled"]) else 1) if enabled is None else (1 if enabled else 0)
        conn.execute(
            "UPDATE creator_subscriptions SET enabled = ? WHERE id = ?",
            (new_enabled, int(sub_id)),
        )
        conn.commit()

    updated = get_subscription(int(sub_id))
    assert updated is not None
    _emit_event_safe("subscription.toggled", str(sub_id), {"enabled": new_enabled})
    return updated


def delete_subscription(sub_id: int) -> dict[str, Any]:
    """Delete a subscription by ID."""
    with get_conn() as conn:
        ensure_subscriptions_table(conn, seed_defaults=True)
        cur = conn.execute("DELETE FROM creator_subscriptions WHERE id = ?", (int(sub_id),))
        conn.commit()
        deleted = cur.rowcount > 0
    if not deleted:
        raise ValueError(f"未找到订阅源 #{sub_id}")
    _emit_event_safe("subscription.deleted", str(sub_id), {"deleted": True})
    return {"ok": True, "deleted": int(sub_id)}


async def _fetch_items_for_subscription(
    client: httpx.AsyncClient,
    sub: dict[str, Any],
    limit: int = 12,
) -> tuple[list[dict[str, Any]], str]:
    """Execute HTTP fetch and parsing for a single subscription row."""
    spec = resolve_subscription_spec(str(sub["sub_type"]), str(sub["target_id_or_url"]))
    mode = spec["mode"]
    primary_url = spec["primary_url"]
    fallback_url = spec.get("fallback_url") or ""
    sub_name = str(sub.get("name") or "")
    headers = {
        "User-Agent": READER_UA,
        "Accept": "application/atom+xml,application/rss+xml,application/xml,application/json,text/html;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }

    last_error = ""

    if mode == "wechat_article_urls":
        urls: list[str] = spec.get("meta", {}).get("urls") or [primary_url]
        items: list[dict[str, Any]] = []
        for u in urls[:limit]:
            try:
                rv = await extract_clean_reader_view_async(u, timeout_sec=12.0, save_to_scraped=False)
                items.append(
                    {
                        "title": rv["title"],
                        "url": rv["url"],
                        "summary": rv["lead"],
                        "author": rv["author"],
                        "published_at": rv["published_at"] or utc_now(),
                        "tags": ["微信公众号", "全文已抽取"],
                        "source_name": rv["site_name"],
                    }
                )
            except Exception as exc:
                last_error = str(exc)
        return items, last_error

    if mode == "juejin_json":
        try:
            resp = await client.post(
                primary_url,
                json={"id_type": 2, "client_type": 2608, "sort_type": 200, "cursor": "0", "limit": limit},
                headers={**headers, "Content-Type": "application/json", "Referer": "https://juejin.cn/"},
            )
            resp.raise_for_status()
            return parse_juejin_json(resp.text, limit=limit), ""
        except Exception as exc:
            return [], str(exc)

    if mode == "bilibili_uid":
        uid = str(spec.get("meta", {}).get("uid") or spec["normalized_target"])
        bili_headers = {
            **headers,
            "Referer": f"https://space.bilibili.com/{uid}",
            "Origin": "https://space.bilibili.com",
        }
        for candidate_url in [u for u in (primary_url, fallback_url) if u]:
            try:
                resp = await client.get(candidate_url, headers=bili_headers)
                if resp.status_code == 200:
                    parsed = parse_bilibili_archives_json(
                        resp.text, uid=uid, author_hint=sub_name, limit=limit
                    )
                    if parsed:
                        return parsed, ""
            except Exception as exc:
                last_error = str(exc)
        # Graceful degradation if Bilibili WBI / anti-bot challenges unauthenticated cloud IP
        space_url = f"https://space.bilibili.com/{uid}/video"
        return (
            [
                {
                    "title": f"{sub_name or ('B站UP主 ' + uid)} · 投稿空间直达",
                    "url": space_url,
                    "summary": (
                        f"B站公开接口对当前无 Cookie IP 启用了 WBI 风控校验；可粘贴单条 BV 视频链接至去水印/拆解工坊，或接入自建 RSSHub /bilibili/user/video/{uid}。"
                    ),
                    "author": sub_name or f"UID:{uid}",
                    "published_at": utc_now(),
                    "tags": ["Bilibili", "空间观察"],
                    "source_name": sub_name or f"Bilibili {uid}",
                }
            ],
            last_error,
        )

    if mode == "wechat_keyword":
        kw = str(spec.get("meta", {}).get("account_or_keyword") or spec["normalized_target"])
        try:
            resp = await client.get(
                primary_url,
                headers={**headers, "Referer": "https://weixin.sogou.com/"},
            )
            resp.raise_for_status()
            items = parse_sogou_wechat_html(resp.text, keyword=kw, limit=limit)
            if items:
                return items, ""
        except Exception as exc:
            last_error = str(exc)
        return (
            [
                {
                    "title": f"公众号观察清单：{kw}",
                    "url": primary_url,
                    "summary": f"已建立公众号「{kw}」观察项；支持接入自建 WeWe-RSS (.atom/.json) 链接或直接粘贴 mp.weixin.qq.com/s/... 提取纯净全文。",
                    "author": kw,
                    "published_at": utc_now(),
                    "tags": ["公众号观察", kw],
                    "source_name": sub_name or kw,
                }
            ],
            last_error,
        )

    # Generic HTTP GET modes: hn_algolia, json_feed, xml_feed
    for idx, candidate_url in enumerate([u for u in (primary_url, fallback_url) if u]):
        try:
            resp = await client.get(candidate_url, headers=headers)
            resp.raise_for_status()
            body = resp.text
            if mode == "hn_algolia" and idx == 0:
                kw = str(spec.get("meta", {}).get("keyword") or spec.get("meta", {}).get("topic") or "")
                items = parse_hn_algolia_json(body, keyword=kw, limit=limit)
            elif mode == "json_feed" and idx == 0:
                items = parse_json_feed(body, source_name=sub_name, limit=limit)
            else:
                items = parse_xml_feed(body, source_name=sub_name, limit=limit)
            if items:
                return items, ""
        except Exception as exc:
            last_error = str(exc)

    return [], last_error


def _promote_items_to_scraped(items: list[dict[str, Any]], category: str, max_items: int = 3) -> list[int]:
    """Persist top feed items into ``scraped_articles`` so downstream writers/dossiers can cite them."""
    saved_ids: list[int] = []
    for item in items[:max_items]:
        url = str(item.get("url") or "").strip()
        title = str(item.get("title") or "").strip()
        if not url.startswith(("http://", "https://")) or not title:
            continue
        summary = str(item.get("summary") or title)
        md = f"# {title}\n\n> 来源：{item.get('source_name') or item.get('author') or category}\n\n{summary}\n\n原文链接：{url}"
        rec_id = persist_reader_to_scraped_articles(
            {
                "url": url,
                "title": title,
                "author": str(item.get("author") or ""),
                "site_name": str(item.get("source_name") or category or "订阅源"),
                "published_at": str(item.get("published_at") or utc_now()),
                "lead": summary[:260],
                "markdown": md,
                "plain_text": f"{title} {summary}",
                "headings": [{"level": 1, "text": title, "anchor": "title"}],
                "links": [{"text": title, "url": url, "is_external": True}],
                "images": [],
                "word_count": len(title) + len(summary),
                "reading_time_min": 1,
                "noise_stripped_ratio": 0.0,
                "extractor": "subscription_feed_item",
            }
        )
        if rec_id:
            saved_ids.append(rec_id)
    return saved_ids


def _promote_items_to_dossier(sub: dict[str, Any], items: list[dict[str, Any]], article_ids: list[int]) -> int:
    """Build or insert a ``topic_dossiers`` record from a synced subscription's top items."""
    if not items:
        return 0
    topic_title = f"{sub.get('name') or '订阅专题'}：{items[0].get('title', '')[:48]}"
    try:
        from packages.viral_replicator.dossier_builder import build_topic_dossier

        dossier = build_topic_dossier(
            topic=topic_title,
            keywords=[str(sub.get("category") or "科技"), str(sub.get("target_id_or_url") or "")[:30]],
        )
        if isinstance(dossier, dict) and dossier.get("id"):
            return int(dossier["id"])
    except Exception:
        pass

    now = utc_now()
    evidence = [
        {
            "title": str(it.get("title") or ""),
            "url": str(it.get("url") or ""),
            "summary": str(it.get("summary") or "")[:200],
            "source": str(it.get("source_name") or sub.get("name") or ""),
        }
        for it in items[:5]
    ]
    with get_conn() as conn:
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='topic_dossiers' LIMIT 1"
        ).fetchone()
        if not has_table:
            return 0
        cur = conn.execute(
            """
            INSERT INTO topic_dossiers (
                topic, keywords_json, summary, core_angle, hv_json,
                evidence_items_json, article_refs_json, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, '{}', ?, ?, 'ready', ?, ?)
            """,
            (
                topic_title,
                json.dumps([str(sub.get("category") or "科技")], ensure_ascii=False),
                f"基于订阅源「{sub.get('name')}」最新 {len(items)} 条动态自动聚合的选题档案。",
                "从一手订阅动态切入，提炼最新技术/商业变量与可执行结论。",
                json.dumps(evidence, ensure_ascii=False),
                json.dumps(article_ids, ensure_ascii=False),
                now,
                now,
            ),
        )
        conn.commit()
        return int(cur.lastrowid)


async def sync_subscription_async(
    sub_id: int,
    *,
    limit: int = 12,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
    timeout_sec: float = 12.0,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Pull latest feed items for one subscription and update SQLite preview cache."""
    sub = get_subscription(int(sub_id))
    if sub is None:
        raise ValueError(f"未找到订阅源 #{sub_id}")

    owns_client = client is None
    http_client = client or httpx.AsyncClient(timeout=timeout_sec, follow_redirects=True)
    try:
        items, err_msg = await _fetch_items_for_subscription(http_client, sub, limit=limit)
    finally:
        if owns_client:
            await http_client.aclose()

    now = utc_now()
    # Preserve prior cached items if transient network failure returned 0 items
    final_items = items if items else (sub.get("items_preview") or [])
    with get_conn() as conn:
        ensure_subscriptions_table(conn, seed_defaults=False)
        conn.execute(
            """
            UPDATE creator_subscriptions
            SET last_synced_at = ?, last_item_count = ?, items_preview_json = ?
            WHERE id = ?
            """,
            (
                now,
                len(final_items),
                json.dumps(final_items, ensure_ascii=False),
                int(sub_id),
            ),
        )
        conn.commit()

    scraped_ids: list[int] = []
    if save_to_scraped and final_items:
        scraped_ids = _promote_items_to_scraped(final_items, str(sub.get("category") or "科技"))

    dossier_id = 0
    if build_dossier and final_items:
        dossier_id = _promote_items_to_dossier(sub, final_items, scraped_ids)

    updated = get_subscription(int(sub_id)) or sub
    result = {
        "ok": bool(items) or not err_msg,
        "subscription": updated,
        "items": final_items,
        "fetched_count": len(items),
        "cached_count": len(final_items),
        "scraped_article_ids": scraped_ids,
        "dossier_id": dossier_id,
        "error": err_msg if not items else "",
        "synced_at": now,
    }
    _emit_event_safe(
        "subscription.synced",
        str(sub_id),
        {"name": sub.get("name"), "fetched_count": len(items), "ok": result["ok"]},
    )
    return result


def sync_subscription(
    sub_id: int,
    *,
    limit: int = 12,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
    timeout_sec: float = 12.0,
) -> dict[str, Any]:
    """Synchronously pull latest items for a single subscription."""
    return _run_coro_sync(
        sync_subscription_async(
            sub_id,
            limit=limit,
            save_to_scraped=save_to_scraped,
            build_dossier=build_dossier,
            timeout_sec=timeout_sec,
        )
    )


async def sync_all_subscriptions_async(
    *,
    enabled_only: bool = True,
    limit_per_sub: int = 10,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
    max_concurrency: int = 6,
    timeout_sec: float = 12.0,
) -> dict[str, Any]:
    """Concurrently sync all (or enabled) creator subscriptions using bounded HTTPX concurrency."""
    subs = list_subscriptions(enabled_only=enabled_only)
    if not subs:
        return {
            "ok": True,
            "total_subscriptions": 0,
            "succeeded": 0,
            "failed": 0,
            "total_items": 0,
            "results": [],
            "synced_at": utc_now(),
        }

    sem = asyncio.Semaphore(max(1, int(max_concurrency)))
    async with httpx.AsyncClient(timeout=timeout_sec, follow_redirects=True) as shared_client:

        async def _worker(row: dict[str, Any]) -> dict[str, Any]:
            async with sem:
                try:
                    return await sync_subscription_async(
                        int(row["id"]),
                        limit=limit_per_sub,
                        save_to_scraped=save_to_scraped,
                        build_dossier=build_dossier,
                        timeout_sec=timeout_sec,
                        client=shared_client,
                    )
                except Exception as exc:
                    return {
                        "ok": False,
                        "subscription": row,
                        "items": row.get("items_preview") or [],
                        "fetched_count": 0,
                        "cached_count": len(row.get("items_preview") or []),
                        "scraped_article_ids": [],
                        "dossier_id": 0,
                        "error": str(exc),
                        "synced_at": utc_now(),
                    }

        results = await asyncio.gather(*(_worker(s) for s in subs))

    succeeded = sum(1 for r in results if r.get("ok"))
    total_items = sum(int(r.get("cached_count") or 0) for r in results)
    summary = {
        "ok": True,
        "total_subscriptions": len(subs),
        "succeeded": succeeded,
        "failed": len(subs) - succeeded,
        "total_items": total_items,
        "results": list(results),
        "subscriptions": list_subscriptions(enabled_only=False),
        "synced_at": utc_now(),
    }
    _emit_event_safe(
        "subscription.sync_all_completed",
        "all",
        {"total": len(subs), "succeeded": succeeded, "total_items": total_items},
    )
    return summary


def sync_all_subscriptions(
    *,
    enabled_only: bool = True,
    limit_per_sub: int = 10,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
    max_concurrency: int = 6,
    timeout_sec: float = 12.0,
) -> dict[str, Any]:
    """Synchronously run concurrent HTTPX sync across creator subscriptions."""
    return _run_coro_sync(
        sync_all_subscriptions_async(
            enabled_only=enabled_only,
            limit_per_sub=limit_per_sub,
            save_to_scraped=save_to_scraped,
            build_dossier=build_dossier,
            max_concurrency=max_concurrency,
            timeout_sec=timeout_sec,
        )
    )
