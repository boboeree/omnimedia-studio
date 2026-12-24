"""Multi-platform real-time trend radar & Bilibili benchmark video finder."""
from __future__ import annotations

import asyncio
import json
import math
from typing import Any, Dict, List

import httpx

from backend.database import get_conn, rows_to_dicts, utc_now

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"


def _norm_score(rank: int, total: int, boost: int = 0) -> int:
    base = 98 - int((rank / max(1, total)) * 34) + boost
    return max(58, min(99, base))


async def _fetch_douyin(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    r = await client.get(
        "https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/",
        headers={"User-Agent": UA},
    )
    data = r.json()
    words = data.get("word_list", [])[:15]
    out = []
    for i, w in enumerate(words):
        title = (w.get("word") or "").strip()
        if not title:
            continue
        hv = w.get("hot_value", 0)
        out.append(
            {
                "platform": "douyin",
                "platform_label": "抖音热搜",
                "title": title,
                "summary": f"抖音实时热榜第 {i + 1} 名，热度指数 {hv:,}，适合切入情绪共鸣与反共识快评。",
                "url": f"https://www.douyin.com/search/{title}",
                "hot_value": f"{hv / 10000:.1f}万" if hv >= 10000 else str(hv),
                "normalized_score": _norm_score(i, len(words), 2),
                "category": "短视频热点",
                "extra": {"rank": i + 1, "raw_hot": hv},
            }
        )
    return out


async def _fetch_bilibili(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    r = await client.get(
        "https://api.bilibili.com/x/web-interface/popular?ps=15&pn=1",
        headers={"User-Agent": UA, "Referer": "https://www.bilibili.com/"},
    )
    data = r.json()
    items = data.get("data", {}).get("list", [])[:15]
    out = []
    for i, it in enumerate(items):
        bvid = it.get("bvid", "")
        title = (it.get("title") or "").strip()
        if not title:
            continue
        stat = it.get("stat", {}) or {}
        views = int(stat.get("view", 0) or 0)
        owner = (it.get("owner") or {}).get("name", "UP主")
        tname = it.get("tname", "综合")
        out.append(
            {
                "platform": "bilibili",
                "platform_label": "B站热门",
                "title": title,
                "summary": (it.get("desc") or "").strip()[:180] or f"UP主「{owner}」爆款视频，分区：{tname}。",
                "url": f"https://www.bilibili.com/video/{bvid}",
                "hot_value": f"{views / 10000:.1f}万播放" if views >= 10000 else f"{views}播放",
                "normalized_score": _norm_score(i, len(items), 1),
                "category": tname,
                "extra": {
                    "bvid": bvid,
                    "cid": it.get("cid", 0),
                    "owner": owner,
                    "views": views,
                    "cover": it.get("pic", ""),
                    "duration": it.get("duration", 0),
                    "can_extract": True,
                },
            }
        )
    return out


async def _fetch_zhihu(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    r = await client.get(
        "https://api.zhihu.com/topstory/hot-list?limit=15",
        headers={"User-Agent": UA},
    )
    data = r.json()
    items = data.get("data", [])[:15]
    out = []
    for i, it in enumerate(items):
        target = it.get("target") or {}
        title = (target.get("title") or "").strip()
        if not title:
            continue
        qid = target.get("id", "")
        out.append(
            {
                "platform": "zhihu",
                "platform_label": "知乎热榜",
                "title": title,
                "summary": (target.get("excerpt") or "").strip()[:200] or "知乎高关注深度议题，适合提炼结构化长文与B站观点。",
                "url": f"https://www.zhihu.com/question/{qid}" if qid else "https://www.zhihu.com/hot",
                "hot_value": (it.get("detail_text") or "").strip() or f"Top {i + 1}",
                "normalized_score": _norm_score(i, len(items), 1),
                "category": "深度议题",
                "extra": {"rank": i + 1, "answer_count": target.get("answer_count", 0)},
            }
        )
    return out


async def _fetch_toutiao(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    r = await client.get(
        "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc",
        headers={"User-Agent": UA},
    )
    data = r.json()
    items = data.get("data", [])[:15]
    out = []
    for i, it in enumerate(items):
        title = (it.get("Title") or "").strip()
        if not title:
            continue
        hv = int(it.get("HotValue", 0) or 0)
        out.append(
            {
                "platform": "toutiao",
                "platform_label": "今日头条",
                "title": title,
                "summary": f"头条热榜第 {i + 1} 名，具备大众传播与社会情绪讨论基础。",
                "url": (it.get("Url") or "").split("?")[0],
                "hot_value": f"{hv / 10000:.1f}万" if hv >= 10000 else str(hv),
                "normalized_score": _norm_score(i, len(items), 0),
                "category": "大众民生",
                "extra": {"rank": i + 1},
            }
        )
    return out


async def _fetch_baidu(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    r = await client.get(
        "https://top.baidu.com/api/board?platform=wise&tab=realtime",
        headers={"User-Agent": UA},
    )
    data = r.json()
    cards = data.get("data", {}).get("cards", [])
    content = cards[0].get("content", []) if cards else []
    items = content[0].get("content", []) if content else []
    out = []
    for i, it in enumerate(items[:15]):
        title = (it.get("word") or "").strip()
        if not title or it.get("isTop"):
            continue
        out.append(
            {
                "platform": "baidu",
                "platform_label": "百度热搜",
                "title": title,
                "summary": f"全网搜索热度飙升关键词，适合布局微信公众号搜索长尾词与视频号科普。",
                "url": it.get("url") or f"https://www.baidu.com/s?wd={title}",
                "hot_value": f"热搜#{i}",
                "normalized_score": _norm_score(i, 15, 0),
                "category": "搜索风向",
                "extra": {"rank": i},
            }
        )
    return out


async def _fetch_v2ex(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    r = await client.get("https://www.v2ex.com/api/topics/hot.json", headers={"User-Agent": UA})
    items = r.json()[:10]
    out = []
    for i, it in enumerate(items):
        title = (it.get("title") or "").strip()
        if not title:
            continue
        replies = it.get("replies", 0)
        out.append(
            {
                "platform": "v2ex",
                "platform_label": "V2EX 热议",
                "title": title,
                "summary": (it.get("content") or "").strip()[:180] or f"程序员/职场人群真实讨论贴，已有 {replies} 条高密度回复。",
                "url": it.get("url", ""),
                "hot_value": f"{replies}回复",
                "normalized_score": _norm_score(i, len(items), -2),
                "category": "科技职场",
                "extra": {"node": (it.get("node") or {}).get("title", "")},
            }
        )
    return out


async def _fetch_hn(client: httpx.AsyncClient) -> List[Dict[str, Any]]:
    r = await client.get("https://hn.algolia.com/api/v1/search?tags=front_page", headers={"User-Agent": UA})
    hits = r.json().get("hits", [])[:10]
    out = []
    for i, h in enumerate(hits):
        title = (h.get("title") or "").strip()
        if not title:
            continue
        pts = h.get("points", 0)
        out.append(
            {
                "platform": "hackernews",
                "platform_label": "Hacker News",
                "title": title,
                "summary": f"全球开发者社区首页热议（{pts} points），适合做中外信息差搬运升级。",
                "url": h.get("url") or f"https://news.ycombinator.com/item?id={h.get('objectID')}",
                "hot_value": f"{pts} pts",
                "normalized_score": _norm_score(i, len(hits), 0),
                "category": "海外科技",
                "extra": {"comments": h.get("num_comments", 0)},
            }
        )
    return out


def _fallback_trends() -> List[Dict[str, Any]]:
    return [
        {
            "platform": "zhihu",
            "platform_label": "知乎热榜",
            "title": "35岁职场人转行做AI自媒体还有机会吗？",
            "summary": "讨论聚焦个人IP差异化、低成本工作流、如何避开同质化洗稿和找到可变现垂类。",
            "url": "https://www.zhihu.com/hot",
            "hot_value": "820万热度",
            "normalized_score": 94,
            "category": "职场转型",
            "extra": {"rank": 1},
        },
        {
            "platform": "douyin",
            "platform_label": "抖音热搜",
            "title": "普通人如何用AI工具搭起一人工作室",
            "summary": "短视频爆款集中在实操录屏、效率账单对比与避坑提醒。",
            "url": "https://www.douyin.com/",
            "hot_value": "1040万",
            "normalized_score": 96,
            "category": "短视频热点",
            "extra": {"rank": 1},
        },
    ]


async def refresh_all_trends() -> Dict[str, Any]:
    fetchers = {
        "douyin": _fetch_douyin,
        "bilibili": _fetch_bilibili,
        "zhihu": _fetch_zhihu,
        "toutiao": _fetch_toutiao,
        "baidu": _fetch_baidu,
        "v2ex": _fetch_v2ex,
        "hackernews": _fetch_hn,
    }
    collected: List[Dict[str, Any]] = []
    status_by_platform: Dict[str, int] = {}
    errors: List[str] = []

    async def _run(name: str, fn: Any, client: httpx.AsyncClient) -> None:
        try:
            rows = await fn(client)
            collected.extend(rows)
            status_by_platform[name] = len(rows)
        except Exception as exc:
            status_by_platform[name] = 0
            errors.append(f"{name}: {type(exc).__name__}")

    async with httpx.AsyncClient(timeout=7.0, follow_redirects=True) as client:
        await asyncio.gather(*[_run(k, v, client) for k, v in fetchers.items()])

    if not collected:
        collected = _fallback_trends()

    now = utc_now()
    with get_conn() as conn:
        for item in collected:
            conn.execute(
                """
                INSERT INTO trends (platform, platform_label, title, summary, url, hot_value, normalized_score, category, extra_json, fetched_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(platform, title) DO UPDATE SET
                    summary=excluded.summary,
                    url=excluded.url,
                    hot_value=excluded.hot_value,
                    normalized_score=excluded.normalized_score,
                    extra_json=excluded.extra_json,
                    fetched_at=excluded.fetched_at
                """,
                (
                    item["platform"],
                    item["platform_label"],
                    item["title"],
                    item["summary"],
                    item["url"],
                    item["hot_value"],
                    item["normalized_score"],
                    item["category"],
                    json.dumps(item.get("extra", {}), ensure_ascii=False),
                    now,
                ),
            )

    return {
        "total_collected": len(collected),
        "platforms": status_by_platform,
        "errors": errors,
        "fetched_at": now,
    }


def list_trends(platform: str = "all", keyword: str = "", limit: int = 80) -> List[Dict[str, Any]]:
    sql = "SELECT * FROM trends WHERE 1=1"
    params: List[Any] = []
    if platform and platform != "all":
        sql += " AND platform = ?"
        params.append(platform)
    if keyword:
        sql += " AND (title LIKE ? OR summary LIKE ?)"
        params.extend([f"%{keyword}%", f"%{keyword}%"])
    sql += " ORDER BY normalized_score DESC, id DESC LIMIT ?"
    params.append(limit)
    with get_conn() as conn:
        return rows_to_dicts(conn.execute(sql, params).fetchall())


def search_benchmarks(keyword: str) -> Dict[str, Any]:
    """Find matching benchmark videos (with extractable BVIDs) and discussion topics."""
    kw = (keyword or "").strip()
    bili_matches = list_trends(platform="bilibili", keyword=kw, limit=8)
    if not bili_matches:
        bili_matches = list_trends(platform="bilibili", limit=6)
    article_matches = list_trends(platform="zhihu", keyword=kw, limit=5)
    if not article_matches:
        article_matches = list_trends(platform="zhihu", limit=4)

    douyin_matches = list_trends(platform="douyin", keyword=kw, limit=5)
    return {
        "keyword": kw,
        "bilibili_videos": bili_matches,
        "zhihu_discussions": article_matches,
        "douyin_topics": douyin_matches,
        "hook_patterns": [
            "反常识冲突型：『大家都以为 X，但我算完账发现真相恰恰相反』",
            "成本收益算账型：『我花了 3 小时实测，把省下来的时间和坑全摊开说』",
            "身份共鸣痛点型：『如果你也正在焦虑转型，先停下来看这三个信号』",
        ],
    }
