"""Crawl4AI-inspired high-signal webpage-to-Markdown & structured Reader extractor.

Combines three complementary extraction engines with heuristic DOM boilerplate
pruning to maximize signal-to-token density for LLM downstream pipelines:
1. WeChat Official Account ``#js_content`` specialist (lazy ``data-src`` image
   recovery, ``#activity-name``, ``#js_name``, QR/promo footer stripping)
2. ``trafilatura`` Markdown extraction with links, formatting, and metadata
3. ``readability-lxml`` text-density main container isolation + Crawl4AI-style
   heuristic DOM noise pruning (stripping nav/aside/footer/ads/recommend blocks)
4. Optional Jina Reader (``https://r.jina.ai/<url>``) fallback for JS-heavy SPAs.

Produces structured ``lead``, ``headings``, ``links``, ``images``, ``word_count``,
``reading_time_min``, ``noise_stripped_ratio``, and clean ``markdown``.
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import json
import re
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup, Comment, NavigableString, Tag

from packages.core.database import get_conn, utc_now

try:
    import trafilatura  # type: ignore
except ImportError:  # pragma: no cover
    trafilatura = None

try:
    from readability import Document as ReadabilityDocument  # type: ignore
except ImportError:  # pragma: no cover
    ReadabilityDocument = None

READER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)

_NOISE_TAGS = (
    "script",
    "style",
    "noscript",
    "svg",
    "canvas",
    "iframe",
    "form",
    "nav",
    "footer",
    "aside",
    "dialog",
    "button",
    "input",
    "select",
    "textarea",
)

_NOISE_ATTR_PATTERN = re.compile(
    r"(?:^|[\s_-])(nav|navbar|menu|sidebar|footer|breadcrumb|cookie|consent|"
    r"popup|modal|banner|advert|adsense|sponsor|promo|recommend|related-posts|"
    r"share-bar|social-share|comment-list|comments-area|qrcode|qr_code)(?:$|[\s_-])",
    re.IGNORECASE,
)


def _run_coro_sync(coro: Any) -> Any:
    """Execute an async coroutine safely whether or not an event loop is already running."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(asyncio.run, coro).result()


def _count_mixed_words(text: str) -> int:
    """Count CJK characters + Latin/numeric words for accurate reading-time estimation."""
    if not text:
        return 0
    cjk_chars = len(re.findall(r"[\u4e00-\u9fff\u3400-\u4dbf]", text))
    non_cjk = re.sub(r"[\u4e00-\u9fff\u3400-\u4dbf]", " ", text)
    latin_words = len(re.findall(r"[A-Za-z0-9_]+(?:[-'][A-Za-z0-9_]+)*", non_cjk))
    return cjk_chars + latin_words


def _estimate_reading_minutes(word_count: int) -> int:
    """Estimate reading time in minutes (~380 CJK chars / English words per minute)."""
    if word_count <= 0:
        return 1
    return max(1, round(word_count / 380))


def _slugify_heading(text: str) -> str:
    slug = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", text.strip().lower()).strip("-")
    return slug or "section"


def _prune_dom_noise(root: BeautifulSoup | Tag) -> None:
    """Strip scripts, comments, navigation chrome, sidebars, and ad containers in-place."""
    for comment in root.find_all(string=lambda s: isinstance(s, Comment)):
        comment.extract()
    for tag in root.find_all(list(_NOISE_TAGS)):
        tag.decompose()
    for el in list(root.find_all(True)):
        if not isinstance(el, Tag) or el.attrs is None:
            continue
        # Never strip WeChat main container or semantic article root
        el_id = str(el.get("id") or "")
        if el_id in ("js_content", "activity-name", "img-content"):
            continue
        if el.name in ("article", "main", "body", "html"):
            continue
        cls_str = " ".join(el.get("class") or []) if isinstance(el.get("class"), list) else str(el.get("class") or "")
        role_str = str(el.get("role") or "")
        combined = f"{el_id} {cls_str} {role_str}".strip()
        if combined and _NOISE_ATTR_PATTERN.search(combined):
            el.decompose()
            continue
        style_str = str(el.get("style") or "").replace(" ", "").lower()
        if ("display:none" in style_str or "visibility:hidden" in style_str) and el_id != "js_content":
            # Note: WeChat #js_content often starts with visibility:hidden in raw HTML!
            el.decompose()


def _dom_to_markdown(
    node: Any,
    base_url: str,
    images: list[str],
    links: list[dict[str, Any]],
    source_host: str,
) -> str:
    """Recursively convert cleaned BeautifulSoup DOM into structured Markdown."""
    if isinstance(node, NavigableString):
        return re.sub(r"[ \t\r\f\v]+", " ", str(node))
    if not isinstance(node, Tag):
        return ""

    name = node.name.lower()
    if name in _NOISE_TAGS:
        return ""
    if name == "br":
        return "\n"
    if name == "hr":
        return "\n\n---\n\n"
    if name == "img":
        src = str(
            node.get("data-src")
            or node.get("data-original")
            or node.get("data-actualsrc")
            or node.get("src")
            or ""
        ).strip()
        if src and not src.startswith("data:"):
            full_img = urljoin(base_url, src)
            if full_img not in images:
                images.append(full_img)
            alt = re.sub(r"\s+", " ", str(node.get("alt") or "配图")).strip()[:60]
            return f"\n\n![{alt}]({full_img})\n\n"
        return ""

    if name == "pre":
        code_txt = node.get_text("\n", strip=False).strip("\n")
        if not code_txt.strip():
            return ""
        lang = ""
        code_child = node.find("code")
        if isinstance(code_child, Tag):
            for cls in code_child.get("class") or []:
                if str(cls).startswith("language-"):
                    lang = str(cls).split("language-", 1)[-1]
                    break
        return f"\n\n```{lang}\n{code_txt}\n```\n\n"

    if name == "code" and (not node.parent or node.parent.name.lower() != "pre"):
        inline = node.get_text(strip=True)
        return f"`{inline}`" if inline else ""

    if name == "a":
        inner = "".join(_dom_to_markdown(c, base_url, images, links, source_host) for c in node.children).strip()
        href = str(node.get("href") or "").strip()
        if href and not href.startswith(("javascript:", "mailto:", "#")):
            full_href = urljoin(base_url, href)
            link_label = re.sub(r"\s+", " ", inner).strip() or full_href
            link_host = urlparse(full_href).netloc.lower()
            if not any(existing["url"] == full_href for existing in links):
                links.append(
                    {
                        "text": link_label[:120],
                        "url": full_href,
                        "is_external": bool(source_host and link_host and link_host != source_host),
                    }
                )
            return f"[{link_label}]({full_href})"
        return inner

    if name == "table":
        rows_md: list[str] = []
        for tr in node.find_all("tr"):
            cells = [
                re.sub(r"\s+", " ", cell.get_text(" ", strip=True)).replace("|", "\\|")
                for cell in tr.find_all(["th", "td"])
            ]
            if any(cells):
                rows_md.append("| " + " | ".join(cells) + " |")
                if len(rows_md) == 1:
                    rows_md.append("| " + " | ".join("---" for _ in cells) + " |")
        return ("\n\n" + "\n".join(rows_md) + "\n\n") if rows_md else ""

    inner = "".join(_dom_to_markdown(c, base_url, images, links, source_host) for c in node.children)

    if name in ("h1", "h2", "h3", "h4", "h5", "h6"):
        lvl = int(name[1])
        clean = re.sub(r"\s+", " ", inner).strip()
        return f"\n\n{'#' * lvl} {clean}\n\n" if clean else ""
    if name in ("strong", "b"):
        clean = inner.strip()
        return f"**{clean}**" if clean else ""
    if name in ("em", "i"):
        clean = inner.strip()
        return f"*{clean}*" if clean else ""
    if name == "blockquote":
        q_lines = [ln.strip() for ln in inner.splitlines() if ln.strip()]
        return ("\n\n" + "\n".join(f"> {ln}" for ln in q_lines) + "\n\n") if q_lines else ""
    if name == "li":
        clean = re.sub(r"\s+", " ", inner).strip()
        return f"- {clean}\n" if clean else ""
    if name in ("ul", "ol"):
        return f"\n\n{inner.strip()}\n\n" if inner.strip() else ""
    if name in ("p", "section", "article", "div"):
        clean = inner.strip()
        if not clean:
            return ""
        return f"\n\n{clean}\n\n" if name == "p" else f"\n{clean}\n"
    return inner


def _normalize_markdown(md: str) -> str:
    cleaned = re.sub(r"[ \t]+\n", "\n", md or "")
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _extract_headings_and_links_from_markdown(
    md: str,
    base_url: str,
    existing_links: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    headings: list[dict[str, Any]] = []
    for match in re.finditer(r"^(#{1,6})\s+(.+)$", md, flags=re.MULTILINE):
        lvl = len(match.group(1))
        txt = re.sub(r"[*_`]+", "", match.group(2)).strip()
        if txt:
            headings.append({"level": lvl, "text": txt[:140], "anchor": _slugify_heading(txt)})

    links = list(existing_links)
    seen_urls = {item["url"] for item in links}
    source_host = urlparse(base_url).netloc.lower() if base_url else ""
    for m in re.finditer(r"(?<!!)\[([^\]]+)\]\((https?://[^)\s]+)\)", md):
        label = m.group(1).strip()
        href = m.group(2).strip()
        if href not in seen_urls:
            seen_urls.add(href)
            link_host = urlparse(href).netloc.lower()
            links.append(
                {
                    "text": label[:120],
                    "url": href,
                    "is_external": bool(source_host and link_host and link_host != source_host),
                }
            )
    return headings, links[:60]


def _extract_lead_paragraph(markdown_text: str, meta_desc: str = "") -> str:
    """Select the first substantive non-heading, non-image paragraph as the lead summary."""
    for block in re.split(r"\n\s*\n", markdown_text):
        line = block.strip()
        if not line or line.startswith(("#", "![", "```", "---", "|")):
            continue
        plain = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", line)
        plain = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", plain)
        plain = re.sub(r"[>*_`#]+", " ", plain)
        plain = re.sub(r"\s+", " ", plain).strip()
        if len(plain) >= 35:
            return plain[:260] + ("…" if len(plain) > 260 else "")
    fallback = re.sub(r"\s+", " ", meta_desc or "").strip()
    if fallback:
        return fallback[:260]
    plain_all = re.sub(r"\s+", " ", re.sub(r"[#*>`!\[\]()]+", " ", markdown_text)).strip()
    return plain_all[:260]


def _extract_dom_metadata(soup: BeautifulSoup, url: str) -> dict[str, str]:
    parsed = urlparse(url)
    is_wechat = "mp.weixin.qq.com" in parsed.netloc.lower()

    title = ""
    for selector in ("#activity-name", "h1.rich_media_title", "article h1", "main h1", "h1"):
        el = soup.select_one(selector)
        if el and el.get_text(strip=True):
            title = el.get_text(" ", strip=True)
            break
    if not title:
        for prop in ("og:title", "twitter:title"):
            m = soup.find("meta", attrs={"property": prop}) or soup.find("meta", attrs={"name": prop})
            if m and m.get("content"):
                title = str(m["content"]).strip()
                break
    if not title and soup.title:
        title = soup.title.get_text(" ", strip=True)

    author = ""
    if js_name := soup.select_one("#js_name, .rich_media_meta_nickname"):
        author = js_name.get_text(" ", strip=True)
    if not author:
        for attr_pair in ({"name": "author"}, {"property": "article:author"}, {"name": "twitter:creator"}):
            m = soup.find("meta", attrs=attr_pair)
            if m and m.get("content"):
                author = str(m["content"]).strip()
                break

    published_at = ""
    if pt := soup.select_one("#publish_time"):
        published_at = pt.get_text(" ", strip=True)
    if not published_at:
        for prop in ("article:published_time", "og:published_time", "pubdate", "date"):
            m = soup.find("meta", attrs={"property": prop}) or soup.find("meta", attrs={"name": prop})
            if m and m.get("content"):
                published_at = str(m["content"]).strip()
                break
    if not published_at:
        if t_el := soup.find("time"):
            published_at = str(t_el.get("datetime") or t_el.get_text(strip=True) or "").strip()

    site_name = "微信公众号" if is_wechat else ""
    if not site_name:
        m_site = soup.find("meta", attrs={"property": "og:site_name"})
        if m_site and m_site.get("content"):
            site_name = str(m_site["content"]).strip()
    if not site_name:
        site_name = parsed.netloc or "Web"

    description = ""
    for desc_attr in ({"property": "og:description"}, {"name": "description"}):
        m_desc = soup.find("meta", attrs=desc_attr)
        if m_desc and m_desc.get("content"):
            description = str(m_desc["content"]).strip()
            break

    return {
        "title": re.sub(r"\s+", " ", title).strip(),
        "author": re.sub(r"\s+", " ", author).strip(),
        "published_at": published_at,
        "site_name": site_name,
        "description": description,
    }


def parse_html_to_reader_view(html_text: str, url: str = "") -> dict[str, Any]:
    """Convert raw HTML into a structured high-signal Reader view without network I/O."""
    raw_len = max(1, len(html_text or ""))
    soup = BeautifulSoup(html_text or "", "html.parser")
    meta = _extract_dom_metadata(soup, url)

    source_host = urlparse(url).netloc.lower() if url else ""
    is_wechat = "mp.weixin.qq.com" in source_host or soup.select_one("#js_content") is not None

    images: list[str] = []
    links: list[dict[str, Any]] = []
    markdown_body = ""
    extractor_used = "bs4_heuristic"

    # Collect images ahead of trafilatura in case lazy-loaded data-src attributes exist
    content_scope = soup.select_one("#js_content") or soup.find("article") or soup.find("main") or soup
    for img in content_scope.find_all("img"):
        src = str(img.get("data-src") or img.get("data-original") or img.get("src") or "").strip()
        if src and not src.startswith("data:"):
            full_src = urljoin(url, src)
            if full_src not in images:
                images.append(full_src)

    # 1. WeChat MP #js_content takes top priority because generic extractors often skip visibility:hidden divs
    js_content = soup.select_one("#js_content")
    if is_wechat and js_content is not None:
        _prune_dom_noise(js_content)
        markdown_body = _normalize_markdown(_dom_to_markdown(js_content, url, images, links, source_host))
        extractor_used = "wechat_js_content"

    # 2. Trafilatura high-precision Markdown extraction
    if len(markdown_body) < 120 and trafilatura is not None and (html_text or "").strip():
        try:
            traf_md = trafilatura.extract(
                html_text,
                url=url or None,
                output_format="markdown",
                include_links=True,
                include_images=True,
                include_formatting=True,
                favor_recall=True,
            )
            if traf_md and len(traf_md.strip()) >= 120:
                markdown_body = _normalize_markdown(traf_md)
                extractor_used = "trafilatura"
        except Exception:
            pass

    # 3. Readability-lxml + Crawl4AI-style heuristic DOM pruner
    if len(markdown_body) < 120 and ReadabilityDocument is not None and (html_text or "").strip():
        try:
            doc = ReadabilityDocument(html_text)
            if not meta["title"] and doc.short_title():
                meta["title"] = str(doc.short_title()).strip()
            summary_html = doc.summary(html_partial=True)
            if summary_html:
                r_soup = BeautifulSoup(summary_html, "html.parser")
                _prune_dom_noise(r_soup)
                cand_md = _normalize_markdown(_dom_to_markdown(r_soup, url, images, links, source_host))
                if len(cand_md) > len(markdown_body):
                    markdown_body = cand_md
                    extractor_used = "readability_crawl4ai"
        except Exception:
            pass

    # 4. Semantic <article> / <main> / pruned <body> fallback
    if len(markdown_body) < 80:
        working_soup = BeautifulSoup(html_text or "", "html.parser")
        _prune_dom_noise(working_soup)
        container = (
            working_soup.find("article")
            or working_soup.find("main")
            or working_soup.select_one("[role='main'], .post-content, .article-content, .entry-content, .content")
            or working_soup.body
            or working_soup
        )
        cand_md = _normalize_markdown(_dom_to_markdown(container, url, images, links, source_host))
        if len(cand_md) >= len(markdown_body):
            markdown_body = cand_md
            extractor_used = "bs4_heuristic"

    title = meta["title"] or url or "未命名网页"
    if markdown_body and not markdown_body.lstrip().startswith("# "):
        full_markdown = f"# {title}\n\n{markdown_body}"
    elif markdown_body:
        full_markdown = markdown_body
    else:
        full_markdown = f"# {title}\n\n{meta['description']}".strip()

    headings, merged_links = _extract_headings_and_links_from_markdown(full_markdown, url, links)
    lead = _extract_lead_paragraph(markdown_body or full_markdown, meta["description"])

    plain_text = re.sub(r"!\[[^\]]*\]\([^)]+\)", " ", markdown_body or full_markdown)
    plain_text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", plain_text)
    plain_text = re.sub(r"[#*>`~_]+", " ", plain_text)
    plain_text = re.sub(r"\s+", " ", plain_text).strip()

    word_count = _count_mixed_words(plain_text)
    reading_time_min = _estimate_reading_minutes(word_count)
    noise_ratio = round(max(0.0, min(0.99, 1.0 - (len(full_markdown) / raw_len))), 3)

    return {
        "url": url,
        "title": title[:240],
        "author": meta["author"][:120] or meta["site_name"],
        "site_name": meta["site_name"][:100],
        "published_at": meta["published_at"],
        "lead": lead,
        "lead_excerpt": lead,
        "summary": lead,
        "markdown": full_markdown,
        "markdown_content": full_markdown,
        "plain_text": plain_text[:20000],
        "headings": headings,
        "links": merged_links,
        "images": images[:40],
        "word_count": word_count,
        "char_count": len(full_markdown),
        "reading_time_min": reading_time_min,
        "noise_stripped_ratio": noise_ratio,
        "extractor": extractor_used,
    }


def persist_reader_to_scraped_articles(reader_data: dict[str, Any]) -> int:
    """Upsert an extracted Reader view into ``scraped_articles`` and return its row ID."""
    url = str(reader_data.get("url") or "").strip()
    if not url:
        return 0
    now = utc_now()
    with get_conn() as conn:
        cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(scraped_articles)").fetchall()}
        if not cols:
            return 0
        meta_payload = {
            "lead": reader_data.get("lead", ""),
            "headings": reader_data.get("headings", []),
            "links_count": len(reader_data.get("links") or []),
            "reading_time_min": reader_data.get("reading_time_min", 1),
            "noise_stripped_ratio": reader_data.get("noise_stripped_ratio", 0.0),
            "extractor": reader_data.get("extractor", "reader_extractor"),
        }
        row_values: dict[str, Any] = {
            "url": url,
            "title": str(reader_data.get("title") or url)[:240],
            "author": str(reader_data.get("author") or "")[:120],
            "source_name": str(reader_data.get("site_name") or "Reader")[:100],
            "published_at": str(reader_data.get("published_at") or now),
            "markdown_content": str(reader_data.get("markdown") or ""),
            "plain_text": str(reader_data.get("plain_text") or "")[:15000],
            "images_json": json.dumps(reader_data.get("images") or [], ensure_ascii=False),
            "word_count": int(reader_data.get("word_count") or 0),
            "metadata_json": json.dumps(meta_payload, ensure_ascii=False),
            "created_at": now,
        }
        valid = {k: v for k, v in row_values.items() if k in cols}
        existing = conn.execute("SELECT id FROM scraped_articles WHERE url = ? LIMIT 1", (url,)).fetchone()
        if existing:
            rec_id = int(existing[0])
            updates = {k: v for k, v in valid.items() if k not in ("url", "created_at")}
            if updates:
                set_clause = ", ".join(f"{k} = ?" for k in updates)
                conn.execute(
                    f"UPDATE scraped_articles SET {set_clause} WHERE id = ?",
                    (*updates.values(), rec_id),
                )
        else:
            cur = conn.execute(
                f"INSERT INTO scraped_articles ({', '.join(valid.keys())}) VALUES ({', '.join('?' for _ in valid)})",
                tuple(valid.values()),
            )
            rec_id = int(cur.lastrowid)
        conn.commit()
    return rec_id


async def extract_clean_reader_view_async(
    url: str,
    *,
    raw_html: str | None = None,
    timeout_sec: float = 15.0,
    save_to_scraped: bool = False,
    use_jina_fallback: bool = False,
) -> dict[str, Any]:
    """Asynchronously fetch (or parse provided HTML) into a structured Reader view."""
    target = (url or "").strip()
    if raw_html is None:
        if not target.startswith(("http://", "https://")):
            raise ValueError(f"请输入有效的 http:// 或 https:// 网页链接: {url!r}")
        headers = {
            "User-Agent": READER_UA,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        }
        if "mp.weixin.qq.com" in target.lower():
            headers["Referer"] = "https://mp.weixin.qq.com/"

        async with httpx.AsyncClient(timeout=timeout_sec, follow_redirects=True) as client:
            resp = await client.get(target, headers=headers)
            resp.raise_for_status()
            html_text = resp.text

            result = parse_html_to_reader_view(html_text, url=str(resp.url) or target)

            # Optional Jina Reader fallback when page is a blank JS-only SPA shell
            if use_jina_fallback and result["word_count"] < 30:
                try:
                    jina_resp = await client.get(
                        f"https://r.jina.ai/{target}",
                        headers={"User-Agent": READER_UA, "Accept": "text/plain"},
                    )
                    if jina_resp.status_code == 200 and len(jina_resp.text.strip()) > 120:
                        jina_md = _normalize_markdown(jina_resp.text)
                        headings, links = _extract_headings_and_links_from_markdown(jina_md, target, [])
                        wc = _count_mixed_words(jina_md)
                        lead = _extract_lead_paragraph(jina_md)
                        result.update(
                            {
                                "markdown": jina_md,
                                "markdown_content": jina_md,
                                "plain_text": re.sub(r"\s+", " ", jina_md)[:20000],
                                "headings": headings,
                                "links": links,
                                "lead": lead,
                                "lead_excerpt": lead,
                                "summary": lead,
                                "word_count": wc,
                                "char_count": len(jina_md),
                                "reading_time_min": _estimate_reading_minutes(wc),
                                "extractor": "jina_reader",
                            }
                        )
                except httpx.HTTPError:
                    pass
    else:
        result = parse_html_to_reader_view(raw_html, url=target)

    if save_to_scraped and result.get("url"):
        result["scraped_article_id"] = persist_reader_to_scraped_articles(result)
    return result


def extract_clean_reader_view(
    url: str,
    *,
    raw_html: str | None = None,
    timeout_sec: float = 15.0,
    save_to_scraped: bool = False,
    use_jina_fallback: bool = False,
) -> dict[str, Any]:
    """Synchronous facade for extracting a clean Markdown Reader view & structured metadata."""
    return _run_coro_sync(
        extract_clean_reader_view_async(
            url,
            raw_html=raw_html,
            timeout_sec=timeout_sec,
            save_to_scraped=save_to_scraped,
            use_jina_fallback=use_jina_fallback,
        )
    )
