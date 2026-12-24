"""5-platform compliance specifications, validator, and autofixer."""

from .autofixer import autofix_all_platforms, autofix_platform_payload
from .specs import (
    BILIBILI_PARTITIONS,
    PLATFORM_ORDER,
    WECHAT_CHANNELS_FORBIDDEN_CHARS,
    get_platform_spec,
    get_platform_specs,
)
from .validator import validate_all_platforms, validate_platform_payload

__all__ = [
    "BILIBILI_PARTITIONS",
    "PLATFORM_ORDER",
    "WECHAT_CHANNELS_FORBIDDEN_CHARS",
    "autofix_all_platforms",
    "autofix_platform_payload",
    "get_platform_spec",
    "get_platform_specs",
    "validate_all_platforms",
    "validate_platform_payload",
]
