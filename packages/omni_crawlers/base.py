"""Shared base abstractions, trend normalization, and HTTP helpers for crawlers."""
from __future__ import annotations

import abc
import html
import re
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List

import httpx

DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)
MOBILE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
)


def norm_score(rank: int, total: int, boost: int = 0) -> int:
    """Normalize a 0-indexed rank into a 55..99 hot score."""
    base = 97 - int((rank / max(1, total)) * 34) + boost
    return max(55, min(99, base))


def format_wan(num: Any, suffix: str = "") -> str:
    try:
        v = float(num or 0)
    except Exception:
        return str(num or "")
    if v >= 100_000_000:
        return f"{v / 100_000_000:.1f}亿{suffix}"
    if v >= 10_000:
        return f"{v / 10_000:.1f}万{suffix}"
    return f"{int(v)}{suffix}"


def clean_text(raw: Any, max_len: int = 260) -> str:
    if not raw:
        return ""
    txt = html.unescape(str(raw))
    txt = re.sub(r"<script[\s\S]*?</script>", " ", txt, flags=re.I)
    txt = re.sub(r"<style[\s\S]*?</style>", " ", txt, flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt[:max_len]


@dataclass
class TrendRecord:
    """Normalized hot trend row ready to upsert into ``omni_trends``."""

    platform: str
    platform_label: str
    title: str
    url: str
    summary: str = ""
    hot_value: str = ""
    normalized_score: int = 70
    category: str = "综合热点"
    extra: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["title"] = clean_text(d["title"], 220)
        d["summary"] = clean_text(d["summary"], 360)
        return d


class BasePlatformCrawler(abc.ABC):
    """Abstract base class implemented by all 16 platform crawlers."""

    platform: str = ""
    platform_label: str = ""
    category_default: str = "综合热点"
    supports_extract: bool = False

    def headers(self, referer: str = "", mobile: bool = False) -> Dict[str, str]:
        h = {
            "User-Agent": MOBILE_UA if mobile else DEFAULT_UA,
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        }
        if referer:
            h["Referer"] = referer
        return h

    def make_item(
        self,
        *,
        title: str,
        url: str,
        rank: int,
        total: int,
        summary: str = "",
        hot_value: str = "",
        category: str | None = None,
        score_boost: int = 0,
        extra: Dict[str, Any] | None = None,
    ) -> Dict[str, Any]:
        return TrendRecord(
            platform=self.platform,
            platform_label=self.platform_label,
            title=title,
            url=url,
            summary=summary or f"{self.platform_label} 第 {rank + 1} 名热点。",
            hot_value=hot_value or f"Top {rank + 1}",
            normalized_score=norm_score(rank, total, score_boost),
            category=category or self.category_default,
            extra=extra or {"rank": rank + 1},
        ).to_dict()

    @abc.abstractmethod
    async def fetch(self, client: httpx.AsyncClient, limit: int = 15) -> List[Dict[str, Any]]:
        """Fetch live trending items for this platform."""

    def meta(self) -> Dict[str, Any]:
        return {
            "platform": self.platform,
            "platform_label": self.platform_label,
            "category": self.category_default,
            "supports_extract": self.supports_extract,
        }
