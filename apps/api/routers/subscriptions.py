"""Creator Subscriptions (WeWe-RSS / RSSHub templates) & Pure Webpage Reader router (/api/subscriptions/*)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel, parse_json_safe
from packages.subscription_hub import facade as subhub

router = APIRouter(prefix="/api/subscriptions", tags=["subscriptions"])

_SUB_TYPE_ALIASES: dict[str, str] = {
    "rss_feed": "custom_rss",
    "rss": "custom_rss",
    "wechat_mp": "wechat_mp_watchlist",
    "wechat": "wechat_mp_watchlist",
    "github_release": "github_releases",
    "github": "github_releases",
    "arxiv_topic": "arxiv_category",
    "arxiv": "arxiv_category",
}


class SubscriptionCreateRequest(FlexibleModel):
    name: str
    sub_type: str = "custom_rss"
    target_id_or_url: str = ""
    target: str = ""
    url: str = ""
    category: str = "科技"
    check_interval_min: int = 60
    enabled: bool = True
    auto_sync: bool = False


class SubscriptionToggleRequest(FlexibleModel):
    enabled: bool | None = None


class ReaderExtractRequest(FlexibleModel):
    url: str
    raw_html: str | None = None
    save_to_scraped: bool = False
    timeout_sec: float = 15.0
    use_jina_fallback: bool = False


def _hydrate_subscription(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    out["enabled"] = bool(out.get("enabled", 1))
    preview = parse_json_safe(
        out.get("items_preview") if out.get("items_preview") is not None else out.get("items_preview_json"),
        [],
    )
    out["items_preview"] = preview
    return out


@router.get("/templates")
async def get_templates() -> dict[str, Any]:
    raw_tpls = subhub.list_subscription_templates()
    templates = []
    for t in raw_tpls:
        d = dict(t)
        sample = str(d.get("example_target") or d.get("example") or d.get("sample") or "")
        d.setdefault("example", sample)
        d.setdefault("sample", sample)
        d.setdefault("category", str(d.get("default_category") or "科技"))
        templates.append(d)
    return {"ok": True, "templates": templates, "items": templates, "count": len(templates)}


@router.get("")
async def get_subscriptions(
    enabled_only: bool = False,
    category: str | None = None,
    sub_type: str | None = None,
) -> dict[str, Any]:
    norm_type = _SUB_TYPE_ALIASES.get(sub_type or "", sub_type) if sub_type else None
    subs = [
        _hydrate_subscription(s)
        for s in subhub.list_subscriptions(enabled_only=enabled_only, category=category, sub_type=norm_type)
    ]
    return {"ok": True, "subscriptions": subs, "items": subs, "count": len(subs)}


@router.post("")
async def create_subscription(body: SubscriptionCreateRequest) -> dict[str, Any]:
    target = (body.target_id_or_url or body.target or body.url or "").strip()
    if not body.name.strip() or not target:
        raise HTTPException(status_code=400, detail="请填写订阅名称与目标地址/ID")
    norm_type = _SUB_TYPE_ALIASES.get(body.sub_type.strip(), body.sub_type.strip() or "custom_rss")
    try:
        created = subhub.add_subscription(
            name=body.name.strip(),
            sub_type=norm_type,
            target_id_or_url=target,
            category=body.category.strip() or "科技",
            check_interval_min=int(body.check_interval_min or 60),
            enabled=body.enabled,
            auto_sync=body.auto_sync,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    sub_obj = created.get("subscription", created) if isinstance(created, dict) else created
    hydrated = _hydrate_subscription(sub_obj) if isinstance(sub_obj, dict) else {}
    return {"ok": True, "subscription": hydrated, **hydrated}


@router.patch("/{sub_id}/toggle")
async def toggle_sub(sub_id: int, body: SubscriptionToggleRequest | None = None) -> dict[str, Any]:
    enabled = body.enabled if body is not None else None
    try:
        res = subhub.toggle_subscription(sub_id, enabled=enabled)
    except (LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if not res:
        raise HTTPException(status_code=404, detail=f"未找到订阅源 #{sub_id}")
    sub_obj = res.get("subscription", res) if isinstance(res, dict) else res
    hydrated = _hydrate_subscription(sub_obj) if isinstance(sub_obj, dict) else {}
    return {"ok": True, "subscription": hydrated, **hydrated}


@router.delete("/{sub_id}")
async def remove_sub(sub_id: int) -> dict[str, Any]:
    res = subhub.delete_subscription(sub_id)
    return {"ok": True, **(res if isinstance(res, dict) else {"deleted": sub_id})}


@router.post("/{sub_id}/sync")
async def sync_single_subscription(
    sub_id: int,
    limit: int = 12,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
) -> dict[str, Any]:
    existing = subhub.get_subscription(sub_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"未找到订阅源 #{sub_id}")
    res = await subhub.sync_subscription_async(
        sub_id,
        limit=limit,
        save_to_scraped=save_to_scraped,
        build_dossier=build_dossier,
    )
    return {"ok": True, **res}


@router.post("/sync-all")
async def sync_all_subs(
    enabled_only: bool = True,
    limit_per_sub: int = 10,
    save_to_scraped: bool = False,
    build_dossier: bool = False,
) -> dict[str, Any]:
    res = await subhub.sync_all_subscriptions_async(
        enabled_only=enabled_only,
        limit_per_sub=limit_per_sub,
        save_to_scraped=save_to_scraped,
        build_dossier=build_dossier,
    )
    return {"ok": True, **res}


@router.post("/reader-extract")
async def extract_reader_view(body: ReaderExtractRequest) -> dict[str, Any]:
    url = body.url.strip()
    if not url and not body.raw_html:
        raise HTTPException(status_code=400, detail="请提供要抽取的网页 URL")
    res = await subhub.extract_clean_reader_view_async(
        url or "https://omnimedia.local/article",
        raw_html=body.raw_html,
        timeout_sec=body.timeout_sec,
        save_to_scraped=body.save_to_scraped,
        use_jina_fallback=body.use_jina_fallback,
    )
    return {"ok": True, "reader": res, **res}
