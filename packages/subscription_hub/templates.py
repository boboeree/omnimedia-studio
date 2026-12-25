"""RSSHub / WeWe-RSS-inspired creator subscription templates and endpoint resolvers.

Supports 7 creator subscription verticals out of the box without requiring external
AGPL services, while maintaining full URL compatibility with self-hosted WeWe-RSS
and RSSHub instances:
1. ``bilibili_up``: Bilibili UP主投稿 (via UID / space URL public API or RSSHub URL)
2. ``github_releases``: GitHub repo releases / commits Atom feeds
3. ``arxiv_category``: arXiv category Atom query feeds (cs.AI, cs.CL, cs.CV, cs.LG)
4. ``hn_keyword``: Hacker News Algolia real-time keyword feeds
5. ``tech_media_rss``: Chinese tech media feeds (36Kr, ITHome, Juejin, SSPAI, V2EX, OSChina)
6. ``wechat_mp_watchlist``: WeWe-RSS feed URLs, mp.weixin.qq.com URLs, or MP account keywords
7. ``custom_rss``: Arbitrary RSS 2.0 / Atom 1.0 / JSON Feed 1.1 URLs
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote

TECH_MEDIA_PRESETS: dict[str, dict[str, str]] = {
    "ithome": {
        "key": "ithome",
        "name": "IT之家 · 科技快讯",
        "url": "https://www.ithome.com/rss/",
        "mode": "xml_feed",
        "category": "科技",
    },
    "sspai": {
        "key": "sspai",
        "name": "少数派 · 效率与数字生活",
        "url": "https://sspai.com/feed",
        "mode": "xml_feed",
        "category": "效率工具",
    },
    "36kr": {
        "key": "36kr",
        "name": "36氪 · 商业与创投快讯",
        "url": "https://36kr.com/feed",
        "mode": "xml_feed",
        "category": "商业创投",
    },
    "juejin": {
        "key": "juejin",
        "name": "稀土掘金 · 热门技术文章",
        "url": "https://api.juejin.cn/recommend_api/v1/article/recommend_all_feed",
        "mode": "juejin_json",
        "category": "开发工程",
    },
    "v2ex": {
        "key": "v2ex",
        "name": "V2EX · 技术社区精选",
        "url": "https://www.v2ex.com/index.xml",
        "mode": "xml_feed",
        "category": "极客社区",
    },
    "oschina": {
        "key": "oschina",
        "name": "开源中国 · 开源资讯",
        "url": "https://www.oschina.net/news/rss",
        "mode": "xml_feed",
        "category": "开源动态",
    },
}

SUBSCRIPTION_TEMPLATES: list[dict[str, Any]] = [
    {
        "sub_type": "bilibili_up",
        "name": "B站 UP主最新投稿",
        "badge": "Bilibili",
        "description": "输入 B站 UP主 UID、个人空间链接 (space.bilibili.com/UID) 或自建 RSSHub 路由，自动追踪最新视频投稿与简介。",
        "placeholder": "例如：946974 或 https://space.bilibili.com/946974",
        "example_target": "946974",
        "default_category": "视频拆解",
        "default_interval_min": 60,
        "presets": [
            {"name": "影视飓风 (B站UP)", "target": "946974", "category": "影视科技"},
            {"name": "老师好我叫何同学", "target": "163637592", "category": "数码创意"},
            {"name": "跟李沐学AI", "target": "1567748478", "category": "AI论文"},
        ],
    },
    {
        "sub_type": "github_releases",
        "name": "GitHub 开源仓库 Release / 动态",
        "badge": "GitHub Atom",
        "description": "输入 owner/repo 或 GitHub 仓库链接，通过官方 releases.atom / commits.atom 追踪版本更新与技术特性。",
        "placeholder": "例如：unclecode/crawl4ai 或 GuanYixuan/pyJianYingDraft",
        "example_target": "unclecode/crawl4ai",
        "default_category": "开源动态",
        "default_interval_min": 120,
        "presets": [
            {"name": "Crawl4AI · 网页抽取引擎", "target": "unclecode/crawl4ai", "category": "开源动态"},
            {"name": "pyJianYingDraft · 剪映草稿库", "target": "GuanYixuan/pyJianYingDraft", "category": "视频工程"},
            {"name": "Podcastfy · AI双人播客", "target": "souzatharsis/podcastfy", "category": "AIGC音频"},
        ],
    },
    {
        "sub_type": "arxiv_category",
        "name": "arXiv 顶会前沿论文分类",
        "badge": "arXiv API",
        "description": "订阅 cs.AI / cs.CL / cs.CV / cs.LG 等 arXiv 学科最新提交论文（支持周末无休 Atom API 检索）。",
        "placeholder": "例如：cs.AI 或 cs.CL",
        "example_target": "cs.AI",
        "default_category": "AI论文",
        "default_interval_min": 180,
        "presets": [
            {"name": "arXiv · 人工智能 (cs.AI)", "target": "cs.AI", "category": "AI论文"},
            {"name": "arXiv · 计算语言学与大模型 (cs.CL)", "target": "cs.CL", "category": "AI论文"},
            {"name": "arXiv · 计算机视觉与多模态 (cs.CV)", "target": "cs.CV", "category": "AI论文"},
        ],
    },
    {
        "sub_type": "hn_keyword",
        "name": "Hacker News 关键词实时流",
        "badge": "HN Algolia",
        "description": "基于 Hacker News Algolia 实时索引追踪特定技术或商业关键词（如 AI Agent、MCP、Local LLM）。",
        "placeholder": "例如：AI Agent 或 MCP",
        "example_target": "AI Agent",
        "default_category": "海外极客",
        "default_interval_min": 60,
        "presets": [
            {"name": "HN · AI Agent 实战讨论", "target": "AI Agent", "category": "海外极客"},
            {"name": "HN · MCP & Claude 工具链", "target": "MCP", "category": "开发工程"},
            {"name": "HN · Open Source TTS / Voice", "target": "TTS", "category": "AIGC音频"},
        ],
    },
    {
        "sub_type": "tech_media_rss",
        "name": "中文科技媒体 (36氪 / IT之家 / 掘金 / 少数派)",
        "badge": "Tech Media",
        "description": "一键订阅主流中文科技与效率媒体（支持预设代号 36kr / ithome / juejin / sspai / v2ex / oschina 或任意媒体 RSS）。",
        "placeholder": "例如：sspai、ithome、36kr、juejin",
        "example_target": "sspai",
        "default_category": "科技资讯",
        "default_interval_min": 60,
        "presets": [
            {"name": info["name"], "target": key, "category": info["category"]}
            for key, info in TECH_MEDIA_PRESETS.items()
        ],
    },
    {
        "sub_type": "wechat_mp_watchlist",
        "name": "微信公众号订阅 (WeWe-RSS / 观察清单)",
        "badge": "WeWe-RSS",
        "description": "兼容自建 WeWe-RSS (.atom / .rss / .json) 订阅链接、单篇/多篇 mp.weixin.qq.com 文章链接或公众号关键词追踪。",
        "placeholder": "例如：http://localhost:4000/feeds/all.json 或 AI大模型应用",
        "example_target": "AI大模型工程落地",
        "default_category": "公众号精选",
        "default_interval_min": 90,
        "presets": [
            {"name": "公众号观察 · AI大模型工程落地", "target": "AI大模型工程落地", "category": "公众号精选"},
            {"name": "公众号观察 · 独立开发者变现", "target": "独立开发者 AI 变现", "category": "商业创投"},
        ],
    },
    {
        "sub_type": "custom_rss",
        "name": "通用 RSS / Atom / JSON Feed",
        "badge": "Universal Feed",
        "description": "接入任意标准 RSS 2.0、Atom 1.0、JSON Feed 1.1 或自建 RSSHub 实例路由地址。",
        "placeholder": "例如：https://huggingface.co/blog/feed.xml",
        "example_target": "https://huggingface.co/blog/feed.xml",
        "default_category": "综合订阅",
        "default_interval_min": 90,
        "presets": [
            {"name": "Hugging Face 官方技术博客", "target": "https://huggingface.co/blog/feed.xml", "category": "AI前沿"},
            {"name": "Simon Willison Weblog", "target": "https://simonwillison.net/atom/everything/", "category": "AI工程"},
        ],
    },
]

DEFAULT_SEED_SUBSCRIPTIONS: list[dict[str, Any]] = [
    {
        "name": "arXiv · cs.AI 前沿论文速递",
        "sub_type": "arxiv_category",
        "target_id_or_url": "cs.AI",
        "category": "AI论文",
        "check_interval_min": 180,
        "enabled": 1,
    },
    {
        "name": "Hacker News · AI Agent 趋势追踪",
        "sub_type": "hn_keyword",
        "target_id_or_url": "AI Agent",
        "category": "海外极客",
        "check_interval_min": 60,
        "enabled": 1,
    },
    {
        "name": "GitHub · Crawl4AI 网页抽取版本动态",
        "sub_type": "github_releases",
        "target_id_or_url": "unclecode/crawl4ai",
        "category": "开源动态",
        "check_interval_min": 120,
        "enabled": 1,
    },
]


def get_subscription_templates() -> list[dict[str, Any]]:
    """Return deep-copied metadata for all supported creator subscription templates."""
    return [dict(tpl) for tpl in SUBSCRIPTION_TEMPLATES]


def resolve_subscription_spec(sub_type: str, target_id_or_url: str) -> dict[str, Any]:
    """Normalize a `(sub_type, target_id_or_url)` pair into concrete fetch instructions.

    Returns a dictionary with keys:
    - ``mode``: ``xml_feed`` | ``json_feed`` | ``hn_algolia`` | ``bilibili_uid`` |
      ``juejin_json`` | ``wechat_article_urls`` | ``wechat_keyword``
    - ``primary_url``: primary HTTP URL to query
    - ``fallback_url``: optional secondary URL if primary returns empty/error
    - ``normalized_target``: cleaned identifier or URL
    - ``meta``: extra context (uid, repo, category_code, keyword, etc.)
    """
    stype = (sub_type or "custom_rss").strip().lower()
    raw = (target_id_or_url or "").strip()
    if not raw:
        raise ValueError("订阅目标 (target_id_or_url) 不能为空")

    # 1. Bilibili UP主
    if stype == "bilibili_up":
        uid_match = re.search(r"space\.bilibili\.com/(\d+)", raw)
        if uid_match:
            uid = uid_match.group(1)
        elif re.fullmatch(r"(?:uid:)?(\d+)", raw, flags=re.IGNORECASE):
            uid = re.sub(r"\D", "", raw)
        elif raw.startswith(("http://", "https://")):
            return {
                "mode": "xml_feed",
                "primary_url": raw,
                "fallback_url": "",
                "normalized_target": raw,
                "meta": {"source": "bilibili_rss_url"},
            }
        else:
            digits = re.findall(r"\d{4,}", raw)
            if not digits:
                raise ValueError(f"无法识别的 B站 UP主 UID 或订阅链接: {raw!r}")
            uid = digits[0]
        return {
            "mode": "bilibili_uid",
            "primary_url": f"https://api.bilibili.com/x/series/recArchivesByKeywords?mid={uid}&keywords=&ps=12",
            "fallback_url": f"https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/space?host_mid={uid}",
            "normalized_target": uid,
            "meta": {"uid": uid, "space_url": f"https://space.bilibili.com/{uid}"},
        }

    # 2. GitHub Repo / Topic Releases
    if stype == "github_releases":
        if raw.startswith(("http://", "https://")) and raw.endswith((".atom", ".rss", ".xml")):
            return {
                "mode": "xml_feed",
                "primary_url": raw,
                "fallback_url": "",
                "normalized_target": raw,
                "meta": {},
            }
        gh_match = re.search(r"github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", raw)
        repo = gh_match.group(1).rstrip("/") if gh_match else raw.strip("/")
        if repo.endswith(".git"):
            repo = repo[:-4]
        if "/" in repo and len(repo.split("/")) >= 2:
            parts = repo.split("/")
            owner_repo = f"{parts[0]}/{parts[1]}"
            return {
                "mode": "xml_feed",
                "primary_url": f"https://github.com/{owner_repo}/releases.atom",
                "fallback_url": f"https://github.com/{owner_repo}/commits.atom",
                "normalized_target": owner_repo,
                "meta": {"repo": owner_repo, "html_url": f"https://github.com/{owner_repo}"},
            }
        # GitHub topic keyword fallback via HN/GitHub search RSS or Atom
        topic = re.sub(r"^topic:", "", repo, flags=re.IGNORECASE).strip()
        return {
            "mode": "hn_algolia",
            "primary_url": (
                f"https://hn.algolia.com/api/v1/search_by_date?query={quote('github.com ' + topic)}"
                "&tags=story&hitsPerPage=12"
            ),
            "fallback_url": "",
            "normalized_target": topic,
            "meta": {"topic": topic},
        }

    # 3. arXiv Category
    if stype == "arxiv_category":
        if raw.startswith(("http://", "https://")):
            return {
                "mode": "xml_feed",
                "primary_url": raw,
                "fallback_url": "",
                "normalized_target": raw,
                "meta": {},
            }
        cat = re.sub(r"^arxiv:", "", raw, flags=re.IGNORECASE).strip() or "cs.AI"
        return {
            "mode": "xml_feed",
            "primary_url": (
                f"https://export.arxiv.org/api/query?search_query=cat:{quote(cat)}"
                "&sortBy=submittedDate&sortOrder=descending&max_results=15"
            ),
            "fallback_url": f"https://export.arxiv.org/rss/{quote(cat)}",
            "normalized_target": cat,
            "meta": {"arxiv_category": cat},
        }

    # 4. Hacker News Keyword
    if stype == "hn_keyword":
        if raw.startswith(("http://", "https://")):
            mode = "json_feed" if "algolia.com" in raw else "xml_feed"
            if "algolia.com" in raw:
                mode = "hn_algolia"
            return {
                "mode": mode,
                "primary_url": raw,
                "fallback_url": "",
                "normalized_target": raw,
                "meta": {},
            }
        return {
            "mode": "hn_algolia",
            "primary_url": (
                f"https://hn.algolia.com/api/v1/search_by_date?query={quote(raw)}"
                "&tags=story&hitsPerPage=15"
            ),
            "fallback_url": f"https://hnrss.org/newest?q={quote(raw)}",
            "normalized_target": raw,
            "meta": {"keyword": raw},
        }

    # 5. Chinese Tech Media Feeds (36Kr / ITHome / Juejin / SSPAI / V2EX / OSChina)
    if stype == "tech_media_rss":
        preset_key = raw.lower().strip()
        if preset_key in TECH_MEDIA_PRESETS:
            preset = TECH_MEDIA_PRESETS[preset_key]
            return {
                "mode": preset["mode"],
                "primary_url": preset["url"],
                "fallback_url": "",
                "normalized_target": preset_key,
                "meta": {"preset_name": preset["name"]},
            }
        if raw.startswith(("http://", "https://")):
            return {
                "mode": "json_feed" if raw.lower().endswith(".json") else "xml_feed",
                "primary_url": raw,
                "fallback_url": "",
                "normalized_target": raw,
                "meta": {},
            }
        # Fuzzy match Chinese names
        alias_map = {
            "36氪": "36kr",
            "it之家": "ithome",
            "掘金": "juejin",
            "稀土掘金": "juejin",
            "少数派": "sspai",
            "开源中国": "oschina",
        }
        mapped = alias_map.get(preset_key)
        if mapped and mapped in TECH_MEDIA_PRESETS:
            preset = TECH_MEDIA_PRESETS[mapped]
            return {
                "mode": preset["mode"],
                "primary_url": preset["url"],
                "fallback_url": "",
                "normalized_target": mapped,
                "meta": {"preset_name": preset["name"]},
            }
        raise ValueError(
            f"未知的科技媒体代号 {raw!r}，可选值：{', '.join(TECH_MEDIA_PRESETS)} 或填入完整 http(s):// RSS 链接"
        )

    # 6. WeChat MP Watchlist / WeWe-RSS
    if stype == "wechat_mp_watchlist":
        mp_urls = re.findall(r"https?://mp\.weixin\.qq\.com/s[^\s,;，；]+", raw)
        if mp_urls:
            return {
                "mode": "wechat_article_urls",
                "primary_url": mp_urls[0],
                "fallback_url": "",
                "normalized_target": ",".join(mp_urls),
                "meta": {"urls": mp_urls},
            }
        if raw.startswith(("http://", "https://")):
            is_json = raw.lower().split("?", 1)[0].endswith(".json")
            return {
                "mode": "json_feed" if is_json else "xml_feed",
                "primary_url": raw,
                "fallback_url": "",
                "normalized_target": raw,
                "meta": {"wewe_rss": True},
            }
        return {
            "mode": "wechat_keyword",
            "primary_url": f"https://weixin.sogou.com/weixin?type=2&query={quote(raw)}",
            "fallback_url": "",
            "normalized_target": raw,
            "meta": {"account_or_keyword": raw},
        }

    # 7. Custom RSS / Atom / JSON Feed
    if not raw.startswith(("http://", "https://")):
        raise ValueError(f"通用订阅源需要有效的 http:// 或 https:// 链接，当前输入：{raw!r}")
    is_json_feed = raw.lower().split("?", 1)[0].endswith(".json")
    return {
        "mode": "json_feed" if is_json_feed else "xml_feed",
        "primary_url": raw,
        "fallback_url": "",
        "normalized_target": raw,
        "meta": {},
    }
