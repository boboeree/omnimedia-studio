"""Five-platform compliance, auto-fix, Playwright cookie accounts, and ZIP bundle publishing router."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from apps.api.schemas import PublishActionRequest, hydrate_account
from packages.core.database import get_conn, row_to_dict
from packages.publisher_hub import facade as pub

router = APIRouter(prefix="/api/publish", tags=["publish"])


def _merge_payloads(req: PublishActionRequest) -> dict[str, dict[str, Any]]:
    article = None
    video = None
    with get_conn() as conn:
        if req.article_id:
            row = conn.execute("SELECT * FROM articles WHERE id = ?", (int(req.article_id),)).fetchone()
            article = row_to_dict(row) if row else None
        if req.video_id:
            row = conn.execute("SELECT * FROM video_projects WHERE id = ?", (int(req.video_id),)).fetchone()
            video = row_to_dict(row) if row else None

    defaults = pub.build_default_payloads(article=article, video=video)
    overrides = req.payloads or {}
    merged: dict[str, dict[str, Any]] = {}
    for plat in pub.PLATFORM_ORDER:
        base = dict(defaults.get(plat, {}))
        ov = overrides.get(plat)
        if isinstance(ov, dict):
            for k, v in ov.items():
                if v is not None and v != "":
                    base[k] = v
        merged[plat] = base
    return merged


@router.get("/specs")
async def get_specs() -> dict[str, Any]:
    specs = pub.get_platform_specs()
    return {"specs": specs, "order": list(pub.PLATFORM_ORDER), "bilibili_partitions": pub.BILIBILI_PARTITIONS}


@router.get("/accounts")
async def get_accounts() -> dict[str, Any]:
    accounts = [hydrate_account(a) for a in pub.list_publish_accounts()]
    return {"accounts": accounts, "items": accounts, "count": len(accounts)}


@router.post("/accounts/{platform}/cookie")
async def upload_cookie(platform: str, request: Request) -> dict[str, Any]:
    if platform not in pub.PLATFORM_ORDER:
        raise HTTPException(status_code=400, detail=f"不支持的平台：{platform}")
    ctype = (request.headers.get("content-type") or "").lower()
    raw_state: Any = None
    if "multipart/form-data" in ctype:
        form = await request.form()
        uploaded = form.get("file")
        if uploaded is None:
            raise HTTPException(status_code=400, detail="请上传 Playwright storage_state.json 文件")
        content = await uploaded.read()
        try:
            raw_state = json.loads(content.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Cookie JSON 解析失败：{exc}") from exc
    else:
        body = await request.json()
        raw_state = body.get("storage_state_json", body)
        if isinstance(raw_state, str):
            try:
                raw_state = json.loads(raw_state)
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"storage_state_json 解析失败：{exc}") from exc

    try:
        saved = pub.save_account_cookie(platform, raw_state)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"保存 Cookie 失败：{exc}") from exc
    return {"ok": True, **saved}


@router.post("/accounts/{platform}/check")
async def check_account(platform: str) -> dict[str, Any]:
    if platform not in pub.PLATFORM_ORDER:
        raise HTTPException(status_code=400, detail=f"不支持的平台：{platform}")
    status = pub.check_account_cookie(platform)
    return {"ok": True, **status}


@router.post("/validate")
async def validate_payloads(body: PublishActionRequest) -> dict[str, Any]:
    payloads = _merge_payloads(body)
    targets = body.platforms or list(pub.PLATFORM_ORDER)
    res = pub.validate_all_platforms(payloads, platforms=targets)
    return {"ok": True, "payloads": payloads, **res}


@router.post("/autofix")
async def autofix_payloads(body: PublishActionRequest) -> dict[str, Any]:
    payloads = _merge_payloads(body)
    targets = body.platforms or list(pub.PLATFORM_ORDER)
    res = pub.autofix_all_platforms(payloads, platforms=targets)
    fixed = res.get("payloads") or res.get("fixed_payloads") or payloads
    return {"ok": True, "payloads": fixed, "fixed_payloads": fixed, **res}


@router.post("/execute")
async def execute_publish(body: PublishActionRequest) -> dict[str, Any]:
    payloads = _merge_payloads(body)
    targets = body.platforms or list(pub.PLATFORM_ORDER)
    res = pub.execute_five_platform_publish(
        payloads=payloads,
        platforms=targets,
        article_id=int(body.article_id or 0),
        video_id=int(body.video_id or 0),
        auto_fix=body.auto_fix,
        live_mode=body.live_mode,
    )
    return {"ok": True, **res}


@router.get("/jobs")
async def get_jobs(limit: int = 40) -> dict[str, Any]:
    jobs = pub.list_publish_jobs(limit=limit)
    return {"jobs": jobs, "items": jobs, "count": len(jobs)}
