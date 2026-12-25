"""First-Principles Flagship Trinity Router (/api/trinity/*): Hot-Trend Benchmark -> WeChat Deep Article + Douyin 9:16 Short Video + Bilibili 16:9 Multi-Chapter Long Video."""

from __future__ import annotations

import asyncio
import importlib
import inspect
from typing import Any

from fastapi import APIRouter, HTTPException

from apps.api.schemas import FlexibleModel

router = APIRouter(prefix="/api/trinity", tags=["trinity"])


def _trinity_facade() -> Any:
    try:
        return importlib.import_module("packages.flagship_trinity.facade")
    except ModuleNotFoundError as exc:
        raise HTTPException(status_code=503, detail=f"一源三端创作引擎模块正在初始化: {exc}") from exc


def _call_compat(fn: Any, **kwargs: Any) -> Any:
    """Pass only kwargs accepted by fn (unless fn has **kwargs) for resilient integration."""
    sig = inspect.signature(fn)
    has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
    if has_var_kw:
        return fn(**kwargs)
    filtered = {k: v for k, v in kwargs.items() if k in sig.parameters}
    return fn(**filtered)


class TrinityBenchmarkRequest(FlexibleModel):
    topic_or_trend: str = ""
    topic: str = ""
    query: str = ""
    trend_id: int | None = None
    aihot_item_id: int | None = None
    benchmark_url: str = ""
    counter_angle: str = "roi_teardown"
    persona: str = "硬核实战派博主"


class TrinityWechatRequest(FlexibleModel):
    theme: str = "tech_insider"


class TrinityDouyinRequest(FlexibleModel):
    voice: str = "zh-CN-YunxiNeural"
    target_duration_sec: int = 42
    export_jianying: bool = True


class TrinityBilibiliLongRequest(FlexibleModel):
    chapter_count: int = 5
    depth_mode: str = "standard"
    export_jianying: bool = True


class TrinityRunFullRequest(FlexibleModel):
    topic_or_trend: str = ""
    topic: str = ""
    query: str = ""
    trend_id: int | None = None
    aihot_item_id: int | None = None
    benchmark_url: str = ""
    counter_angle: str = "roi_teardown"
    run_wechat: bool = True
    run_douyin: bool = True
    run_bilibili: bool = True
    bilibili_depth: str = "standard"
    task_id: int | None = None


@router.get("/principles")
async def get_principles() -> dict[str, Any]:
    tf = _trinity_facade()
    summary = tf.get_product_principles_summary()
    angles = tf.list_counter_angles() if hasattr(tf, "list_counter_angles") else []
    out: dict[str, Any] = {"ok": True}
    if isinstance(summary, dict):
        out.update(summary)
    else:
        out["principles"] = summary
    out.setdefault("counter_angles", angles)
    return out


@router.get("/campaigns")
async def get_campaigns(limit: int = 25) -> dict[str, Any]:
    tf = _trinity_facade()
    res = _call_compat(tf.list_trinity_campaigns, limit=limit)
    items = res.get("campaigns") or res.get("items") or [] if isinstance(res, dict) else list(res)
    return {
        "ok": True,
        **(res if isinstance(res, dict) else {}),
        "campaigns": items,
        "items": items,
        "count": len(items),
    }


@router.get("/campaigns/{campaign_id}")
async def get_campaign_detail(campaign_id: int) -> dict[str, Any]:
    tf = _trinity_facade()
    camp = tf.get_trinity_campaign(int(campaign_id))
    if not camp:
        raise HTTPException(status_code=404, detail=f"未找到一源三端战役 #{campaign_id}")
    return {"ok": True, "campaign": camp, **camp}


@router.post("/benchmark")
async def create_benchmark(body: TrinityBenchmarkRequest) -> dict[str, Any]:
    tf = _trinity_facade()
    topic_val = (body.topic_or_trend or body.topic or body.query or "").strip()
    res = await asyncio.to_thread(
        _call_compat,
        tf.create_benchmark_campaign,
        topic_or_trend=topic_val,
        trend_id=body.trend_id,
        aihot_item_id=body.aihot_item_id,
        benchmark_url=body.benchmark_url,
        counter_angle=body.counter_angle,
        persona=body.persona,
    )
    return {"ok": True, "campaign": res, **(res if isinstance(res, dict) else {})}


@router.post("/campaigns/{campaign_id}/wechat")
async def build_wechat_masterpiece(campaign_id: int, body: TrinityWechatRequest | None = None) -> dict[str, Any]:
    tf = _trinity_facade()
    req = body or TrinityWechatRequest()
    try:
        res = await asyncio.to_thread(
            _call_compat,
            tf.generate_wechat_masterpiece,
            campaign_id=int(campaign_id),
            theme=req.theme,
        )
    except (KeyError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, **(res if isinstance(res, dict) else {"wechat": res})}


@router.post("/campaigns/{campaign_id}/douyin")
async def build_douyin_masterpiece(campaign_id: int, body: TrinityDouyinRequest | None = None) -> dict[str, Any]:
    tf = _trinity_facade()
    req = body or TrinityDouyinRequest()
    try:
        res = await asyncio.to_thread(
            _call_compat,
            tf.generate_douyin_masterpiece,
            campaign_id=int(campaign_id),
            voice=req.voice,
            target_duration_sec=req.target_duration_sec,
            export_jianying=req.export_jianying,
        )
    except (KeyError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, **(res if isinstance(res, dict) else {"douyin": res})}


@router.post("/campaigns/{campaign_id}/bilibili-long")
async def build_bilibili_long_masterpiece(
    campaign_id: int,
    body: TrinityBilibiliLongRequest | None = None,
) -> dict[str, Any]:
    tf = _trinity_facade()
    req = body or TrinityBilibiliLongRequest()
    try:
        res = await asyncio.to_thread(
            _call_compat,
            tf.generate_bilibili_long_masterpiece,
            campaign_id=int(campaign_id),
            chapter_count=req.chapter_count,
            depth_mode=req.depth_mode,
            export_jianying=req.export_jianying,
        )
    except (KeyError, LookupError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, **(res if isinstance(res, dict) else {"bilibili": res})}


@router.post("/run-full")
async def run_full_trinity(body: TrinityRunFullRequest) -> dict[str, Any]:
    tf = _trinity_facade()
    topic_val = (body.topic_or_trend or body.topic or body.query or "").strip()
    res = await asyncio.to_thread(
        _call_compat,
        tf.run_trinity_campaign,
        topic_or_trend=topic_val,
        trend_id=body.trend_id,
        aihot_item_id=body.aihot_item_id,
        benchmark_url=body.benchmark_url,
        counter_angle=body.counter_angle,
        run_wechat=body.run_wechat,
        run_douyin=body.run_douyin,
        run_bilibili=body.run_bilibili,
        bilibili_depth=body.bilibili_depth,
        task_id=body.task_id,
    )
    return {"ok": True, "campaign": res, **(res if isinstance(res, dict) else {})}
