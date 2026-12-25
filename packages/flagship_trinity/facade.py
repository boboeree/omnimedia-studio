"""Unified public facade for `packages.flagship_trinity` (Hot-Trend Benchmark -> WeChat Deep Article + Douyin 9:16 Short Video + Bilibili 16:9 Multi-Chapter Long Video)."""

from __future__ import annotations

from .benchmark_planner import (
    COUNTER_ANGLES,
    create_benchmark_campaign,
    get_product_principles_summary,
    list_counter_angles,
)
from .bilibili_long_masterpiece import generate_bilibili_long_masterpiece
from .campaign_orchestrator import compute_campaign_quality_audit, run_trinity_campaign
from .douyin_masterpiece import generate_douyin_masterpiece
from .storage import (
    ensure_trinity_tables,
    get_trinity_campaign,
    list_trinity_campaigns,
)
from .wechat_masterpiece import WECHAT_TRINITY_THEMES, generate_wechat_masterpiece

__all__ = [
    "COUNTER_ANGLES",
    "WECHAT_TRINITY_THEMES",
    "compute_campaign_quality_audit",
    "create_benchmark_campaign",
    "ensure_trinity_tables",
    "generate_bilibili_long_masterpiece",
    "generate_douyin_masterpiece",
    "generate_wechat_masterpiece",
    "get_product_principles_summary",
    "get_trinity_campaign",
    "list_counter_angles",
    "list_trinity_campaigns",
    "run_trinity_campaign",
]
