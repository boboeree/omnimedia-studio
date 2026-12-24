"""Clean facade exporting 5-platform compliance, uploaders, cookie checks, and orchestrator for FastAPI routers."""

from __future__ import annotations

from .compliance.autofixer import (
    autofix_all_platforms,
    autofix_platform_payload,
    fix_wechat_channels_short_title,
    sanitize_forbidden_words,
)
from .compliance.specs import BILIBILI_PARTITIONS, PLATFORM_ORDER, get_platform_spec, get_platform_specs
from .compliance.validator import validate_all_platforms, validate_platform_payload
from .orchestrator import (
    build_default_payloads,
    execute_five_platform_publish,
    list_publish_accounts,
    list_publish_jobs,
)
from .uploaders.base import check_cookie_status as check_account_cookie, save_cookie_state as save_account_cookie
from .uploaders.bilibili import build_biliup_manifest
from .uploaders.wechat_mp import WechatMpUploader

__all__ = [
    "BILIBILI_PARTITIONS",
    "PLATFORM_ORDER",
    "WechatMpUploader",
    "autofix_all_platforms",
    "autofix_platform_payload",
    "build_biliup_manifest",
    "build_default_payloads",
    "check_account_cookie",
    "execute_five_platform_publish",
    "fix_wechat_channels_short_title",
    "get_platform_spec",
    "get_platform_specs",
    "list_publish_accounts",
    "list_publish_jobs",
    "sanitize_forbidden_words",
    "save_account_cookie",
    "validate_all_platforms",
    "validate_platform_payload",
]
