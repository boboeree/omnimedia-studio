"""Multi-format subscription feed parsers (RSS 2.0, Atom 1.0, JSON Feed 1.1,
WeWe-RSS, Hacker News Algolia, Juejin API, Bilibili UP space, and WeChat watchlists).
"""

from __future__ import annotations

import html
import json
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Any

from bs4 import BeautifulSoup


def _strip_html(raw: str, max_len: int = 320) -> str:
    if not raw:
        return ""
    unescaped = html.unescape(raw)
    if "<" in unescaped and ">" in unescaped:
        soup = BeautifulSoup(unescaped, "html.parser")
        for noisy in soup(["script", "style", "noscript"]):
            noisy.decompose()
        text = soup.get_text(" ", strip=True)
    else:
        text = unescaped
    cleaned = re.sub(r"\s+", " ", text).strip()
    if len(cleaned) > max_len:
        return cleaned[: max_len - 1].rstrip() + "…"
    return cleaned


def _local_tag(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[-1].lower()
    if ":" in tag:
        return tag.rsplit(":", 1)[-1].lower()
    return tag.lower()


def _child_text(elem: ET.Element, *names: str) -> str:
    wanted = {n.lower() for n in names}
    for child in elem:
        if _local_tag(child.tag) in wanted:
            txt = "".join(child.itertext()).strip()
            if txt:
                return txt
    return ""


def _extract_atom_link(entry: ET.Element) -> str:
    fallback_href = ""
    for child in entry:
        if _local_tag(child.tag) == "link":
            href = (child.attrib.get("href") or "".join(child.itertext()) or "").strip()
            rel = (child.attrib.get("rel") or "alternate").lower()
            if href:
                if rel == "alternate":
                    return href
                if not fallback_href:
                    fallback_href = href
    return fallback_href


def parse_xml_feed(xml_text: str, source_name: str = "", limit: int = 15) -> list[dict[str, Any]]:
    """Parse RSS 2.0, RDF/RSS 1.0, or Atom 1.0 XML into normalized feed items."""
    payload = (xml_text or "").lstrip("\ufeff \t\r\n")
    if not payload:
        return []

    # Fast check: if endpoint actually returned JSON (e.g. JSON Feed), delegate cleanly
    if payload.startswith("{"):
        return parse_json_feed(payload, source_name=source_name, limit=limit)

    items: list[dict[str, Any]] = []
    try:
        # Clean stray control bytes illegal in XML 1.0
        sanitized = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", payload)
        root = ET.fromstring(sanitized)
        root_name = _local_tag(root.tag)

        if root_name == "feed":
            # Atom 1.0 (GitHub releases.atom, arXiv API, WeWe-RSS .atom, etc.)
            feed_title = _child_text(root, "title") or source_name
            for entry in root:
                if _local_tag(entry.tag) != "entry":
                    continue
                title = _strip_html(_child_text(entry, "title"), 220)
                link = _extract_atom_link(entry) or _child_text(entry, "id")
                summary_raw = _child_text(entry, "summary", "content")
                published = _child_text(entry, "published", "updated")
                author = ""
                tags: list[str] = []
                for sub in entry:
                    stag = _local_tag(sub.tag)
                    if stag == "author" and not author:
                        author = _child_text(sub, "name") or "".join(sub.itertext()).strip()
                    elif stag == "category":
                        term = (sub.attrib.get("label") or sub.attrib.get("term") or "").strip()
                        if term and term not in tags:
                            tags.append(term)
                if not title and not link:
                    continue
                items.append(
                    {
                        "title": title or link,
                        "url": link,
                        "summary": _strip_html(summary_raw, 340),
                        "author": _strip_html(author, 80) or feed_title,
                        "published_at": published,
                        "tags": tags[:6],
                        "source_name": source_name or feed_title,
                    }
                )
                if len(items) >= limit:
                    break
        else:
            # RSS 2.0 or RDF 1.0
            channel = next((c for c in root if _local_tag(c.tag) == "channel"), root)
            feed_title = _child_text(channel, "title") or source_name
            item_nodes = [c for c in channel if _local_tag(c.tag) == "item"]
            if not item_nodes:
                item_nodes = [elem for elem in root.iter() if _local_tag(elem.tag) == "item"]
            for node in item_nodes:
                title = _strip_html(_child_text(node, "title"), 220)
                link = _child_text(node, "link", "guid")
                if not link:
                    link = _extract_atom_link(node)
                desc = _child_text(node, "encoded", "description", "summary")
                pub = _child_text(node, "pubdate", "date", "published", "updated")
                author = _child_text(node, "creator", "author")
                tags = []
                for sub in node:
                    if _local_tag(sub.tag) == "category":
                        cat_txt = _strip_html("".join(sub.itertext()), 40)
                        if cat_txt and cat_txt not in tags:
                            tags.append(cat_txt)
                if not title and not link:
                    continue
                items.append(
                    {
                        "title": title or link,
                        "url": link.strip(),
                        "summary": _strip_html(desc, 340),
                        "author": _strip_html(author, 80) or feed_title,
                        "published_at": pub,
                        "tags": tags[:6],
                        "source_name": source_name or feed_title,
                    }
                )
                if len(items) >= limit:
                    break
    except ET.ParseError:
        # Resilient BeautifulSoup fallback for non-strict XML/HTML feeds
        soup = BeautifulSoup(payload, "html.parser")
        for node in soup.find_all(["item", "entry"])[:limit]:
            t_el = node.find("title")
            title = _strip_html(t_el.get_text(" ", strip=True) if t_el else "", 220)
            link = ""
            l_el = node.find("link")
            if l_el:
                link = str(l_el.get("href") or l_el.get_text(strip=True) or "").strip()
                if not link and l_el.next_sibling:
                    cand = str(l_el.next_sibling).strip()
                    if cand.startswith("http"):
                        link = cand.split()[0]
            if not link:
                g_el = node.find(["guid", "id"])
                if g_el:
                    link = g_el.get_text(strip=True)
            d_el = node.find(["description", "summary", "content"])
            p_el = node.find(["pubdate", "published", "updated"])
            if title or link:
                items.append(
                    {
                        "title": title or link,
                        "url": link,
                        "summary": _strip_html(d_el.get_text(" ", strip=True) if d_el else "", 340),
                        "author": source_name,
                        "published_at": p_el.get_text(strip=True) if p_el else "",
                        "tags": [],
                        "source_name": source_name,
                    }
                )
    return items[:limit]


def parse_json_feed(raw_json: str | dict[str, Any], source_name: str = "", limit: int = 15) -> list[dict[str, Any]]:
    """Parse JSON Feed 1.1 or WeWe-RSS JSON feed payload."""
    data = json.loads(raw_json) if isinstance(raw_json, str) else raw_json
    if not isinstance(data, dict):
        return []
    feed_title = str(data.get("title") or source_name or "JSON Feed")
    raw_items = data.get("items") or data.get("entries") or data.get("data") or []
    if not isinstance(raw_items, list):
        return []

    items: list[dict[str, Any]] = []
    for entry in raw_items[:limit]:
        if not isinstance(entry, dict):
            continue
        title = _strip_html(str(entry.get("title") or ""), 220)
        url = str(entry.get("url") or entry.get("external_url") or entry.get("id") or "").strip()
        summary = _strip_html(
            str(entry.get("summary") or entry.get("content_text") or entry.get("content_html") or ""),
            340,
        )
        author = ""
        authors = entry.get("authors")
        if isinstance(authors, list) and authors and isinstance(authors[0], dict):
            author = str(authors[0].get("name") or "")
        elif isinstance(entry.get("author"), dict):
            author = str(entry["author"].get("name") or "")
        elif isinstance(entry.get("author"), str):
            author = entry["author"]
        published = str(entry.get("date_published") or entry.get("date_modified") or entry.get("published_at") or "")
        tags = [str(t) for t in (entry.get("tags") or []) if t][:6]
        if not title and not url:
            continue
        items.append(
            {
                "title": title or url,
                "url": url,
                "summary": summary,
                "author": author or feed_title,
                "published_at": published,
                "tags": tags,
                "source_name": source_name or feed_title,
            }
        )
    return items


def parse_hn_algolia_json(raw_json: str | dict[str, Any], keyword: str = "", limit: int = 15) -> list[dict[str, Any]]:
    """Parse Hacker News Algolia API hits into normalized subscription items."""
    data = json.loads(raw_json) if isinstance(raw_json, str) else raw_json
    hits = data.get("hits") if isinstance(data, dict) else []
    if not isinstance(hits, list):
        return []

    items: list[dict[str, Any]] = []
    for hit in hits[:limit]:
        if not isinstance(hit, dict):
            continue
        title = _strip_html(str(hit.get("title") or hit.get("story_title") or ""), 220)
        object_id = str(hit.get("objectID") or "").strip()
        hn_url = f"https://news.ycombinator.com/item?id={object_id}" if object_id else ""
        url = str(hit.get("url") or hn_url).strip()
        points = int(hit.get("points") or 0)
        comments = int(hit.get("num_comments") or 0)
        story_text = _strip_html(str(hit.get("story_text") or ""), 240)
        meta_prefix = f"HN 热度 {points} pts · {comments} 评论"
        summary = f"{meta_prefix} — {story_text}" if story_text else f"{meta_prefix}（讨论页：{hn_url}）"
        items.append(
            {
                "title": title or url,
                "url": url,
                "summary": summary,
                "author": str(hit.get("author") or "hn"),
                "published_at": str(hit.get("created_at") or ""),
                "tags": [t for t in [keyword, "HackerNews"] if t],
                "source_name": f"Hacker News · {keyword}" if keyword else "Hacker News",
            }
        )
    return items


def parse_juejin_json(raw_json: str | dict[str, Any], limit: int = 15) -> list[dict[str, Any]]:
    """Parse Juejin public recommended feed response."""
    data = json.loads(raw_json) if isinstance(raw_json, str) else raw_json
    entries = data.get("data") if isinstance(data, dict) else []
    if not isinstance(entries, list):
        return []

    items: list[dict[str, Any]] = []
    for row in entries:
        if not isinstance(row, dict):
            continue
        item_info = row.get("item_info") if isinstance(row.get("item_info"), dict) else row
        art = item_info.get("article_info") if isinstance(item_info.get("article_info"), dict) else {}
        author_info = item_info.get("author_user_info") if isinstance(item_info.get("author_user_info"), dict) else {}
        tags_raw = item_info.get("tags") if isinstance(item_info.get("tags"), list) else []

        aid = str(art.get("article_id") or "").strip()
        title = _strip_html(str(art.get("title") or ""), 220)
        if not aid or not title:
            continue
        ctime = art.get("ctime")
        pub_iso = ""
        if ctime and str(ctime).isdigit():
            pub_iso = datetime.fromtimestamp(int(ctime), tz=timezone.utc).replace(microsecond=0).isoformat()
        items.append(
            {
                "title": title,
                "url": f"https://juejin.cn/post/{aid}",
                "summary": _strip_html(str(art.get("brief_content") or ""), 320),
                "author": str(author_info.get("user_name") or "掘金作者"),
                "published_at": pub_iso,
                "tags": [str(t.get("tag_name")) for t in tags_raw if isinstance(t, dict) and t.get("tag_name")][:5],
                "source_name": "稀土掘金",
            }
        )
        if len(items) >= limit:
            break
    return items


def parse_bilibili_archives_json(
    raw_json: str | dict[str, Any],
    uid: str = "",
    author_hint: str = "",
    limit: int = 12,
) -> list[dict[str, Any]]:
    """Parse Bilibili UP主 public archive / dynamic JSON response."""
    data = json.loads(raw_json) if isinstance(raw_json, str) else raw_json
    if not isinstance(data, dict) or data.get("code") not in (0, "0", None):
        return []

    payload = data.get("data") or {}
    items: list[dict[str, Any]] = []

    # Shape A: /x/series/recArchivesByKeywords -> data.archives
    archives = payload.get("archives") if isinstance(payload, dict) else None
    if isinstance(archives, list):
        for arc in archives[:limit]:
            if not isinstance(arc, dict):
                continue
            bvid = str(arc.get("bvid") or "").strip()
            aid = str(arc.get("aid") or "").strip()
            title = _strip_html(str(arc.get("title") or ""), 220)
            if not title:
                continue
            video_url = (
                f"https://www.bilibili.com/video/{bvid}"
                if bvid
                else f"https://www.bilibili.com/video/av{aid}"
            )
            pubdate = arc.get("pubdate") or arc.get("ctime")
            pub_iso = ""
            if pubdate and str(pubdate).isdigit():
                pub_iso = datetime.fromtimestamp(int(pubdate), tz=timezone.utc).replace(microsecond=0).isoformat()
            stat = arc.get("stat") if isinstance(arc.get("stat"), dict) else {}
            views = stat.get("view")
            dur = arc.get("duration")
            desc_parts = []
            if views is not None:
                desc_parts.append(f"播放 {views}")
            if dur:
                desc_parts.append(f"时长 {dur}s")
            if arc.get("desc"):
                desc_parts.append(_strip_html(str(arc["desc"]), 220))
            items.append(
                {
                    "title": title,
                    "url": video_url,
                    "summary": " · ".join(desc_parts) or f"B站 UP主 (UID:{uid}) 最新视频投稿",
                    "author": author_hint or f"B站UP ({uid})",
                    "published_at": pub_iso,
                    "tags": ["Bilibili", "视频投稿"],
                    "source_name": author_hint or f"Bilibili UID {uid}",
                }
            )
        if items:
            return items

    # Shape B: /x/polymer/web-dynamic/v1/feed/space -> data.items
    dyn_items = payload.get("items") if isinstance(payload, dict) else None
    if isinstance(dyn_items, list):
        for dyn in dyn_items:
            if not isinstance(dyn, dict):
                continue
            modules = dyn.get("modules") if isinstance(dyn.get("modules"), dict) else {}
            author_mod = modules.get("module_author") if isinstance(modules.get("module_author"), dict) else {}
            dyn_mod = modules.get("module_dynamic") if isinstance(modules.get("module_dynamic"), dict) else {}
            major = dyn_mod.get("major") if isinstance(dyn_mod.get("major"), dict) else {}
            archive = major.get("archive") if isinstance(major.get("archive"), dict) else {}
            if not archive:
                continue
            title = _strip_html(str(archive.get("title") or ""), 220)
            jump = str(archive.get("jump_url") or "").strip()
            if jump.startswith("//"):
                jump = "https:" + jump
            bvid = str(archive.get("bvid") or "").strip()
            url = jump or (f"https://www.bilibili.com/video/{bvid}" if bvid else "")
            if not title or not url:
                continue
            items.append(
                {
                    "title": title,
                    "url": url,
                    "summary": _strip_html(str(archive.get("desc") or ""), 280),
                    "author": str(author_mod.get("name") or author_hint or f"B站UP ({uid})"),
                    "published_at": str(author_mod.get("pub_time") or ""),
                    "tags": ["Bilibili", "动态投稿"],
                    "source_name": str(author_mod.get("name") or author_hint or f"Bilibili UID {uid}"),
                }
            )
            if len(items) >= limit:
                break
    return items


def parse_sogou_wechat_html(html_text: str, keyword: str = "", limit: int = 10) -> list[dict[str, Any]]:
    """Parse Sogou WeChat search results into watchlist items."""
    if not html_text:
        return []
    soup = BeautifulSoup(html_text, "html.parser")
    items: list[dict[str, Any]] = []
    for li in soup.select(".news-list li")[:limit]:
        a_el = li.select_one("h3 a")
        if not a_el:
            continue
        title = _strip_html(a_el.get_text(" ", strip=True), 220)
        href = str(a_el.get("href") or "").strip()
        if href.startswith("/"):
            href = "https://weixin.sogou.com" + href
        summary_el = li.select_one("p.txt-info")
        account_el = li.select_one(".s-p a, .all-time-y2")
        account = _strip_html(account_el.get_text(" ", strip=True) if account_el else "微信公众号", 60)
        if not title or not href:
            continue
        items.append(
            {
                "title": title,
                "url": href,
                "summary": _strip_html(summary_el.get_text(" ", strip=True) if summary_el else "", 300),
                "author": account,
                "published_at": "",
                "tags": [t for t in ["微信公众号", keyword] if t],
                "source_name": account,
            }
        )
    return items
