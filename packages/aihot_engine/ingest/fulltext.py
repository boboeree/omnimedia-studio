"""Full-text article fetcher converting web/WeChat pages into clean Markdown.

Uses ``trafilatura`` when available, with a robust BeautifulSoup extractor that
specializes in WeChat MP ``#js_content`` containers and semantic ``<article>``
or ``<main>`` fallback blocks.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup, NavigableString, Tag

try:
    import trafilatura  # type: ignore
except ImportError:  # pragma: no cover
    trafilatura = None

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
)


def _node_to_markdown(node: Any, base_url: str, images: List[str]) -> str:
    if isinstance(node, NavigableString):
        text = re.sub(r"\s+", " ", str(node))
        return text
    if not isinstance(node, Tag):
        return ""
    name = node.name.lower()
    if name in ("script", "style", "noscript", "svg", "iframe", "form", "nav", "footer", "button"):
        return ""
    if name == "br":
        return "\n"
    if name == "img":
        src = str(node.get("data-src") or node.get("data-original") or node.get("src") or "").strip()
        if src and not src.startswith("data:"):
            full = urljoin(base_url, src)
            if full not in images:
                images.append(full)
            alt = str(node.get("alt") or "image").strip()
            return f"\n\n![{alt}]({full})\n\n"
        return ""
    if name == "pre":
        code = node.get_text("\n", strip=False).strip("\n")
        return f"\n\n```\n{code}\n```\n\n" if code else ""
    if name == "code":
        return f"`{node.get_text(strip=True)}`"
    if name == "a":
        inner = "".join(_node_to_markdown(c, base_url, images) for c in node.children).strip()
        href = str(node.get("href") or "").strip()
        if href and inner and not href.startswith(("javascript:", "#")):
            return f"[{inner}]({urljoin(base_url, href)})"
        return inner

    inner = "".join(_node_to_markdown(c, base_url, images) for c in node.children)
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
        lines = [ln.strip() for ln in inner.splitlines() if ln.strip()]
        return ("\n\n" + "\n".join(f"> {ln}" for ln in lines) + "\n\n") if lines else ""
    if name == "li":
        clean = re.sub(r"\s+", " ", inner).strip()
        return f"- {clean}\n" if clean else ""
    if name in ("ul", "ol"):
        return f"\n\n{inner.strip()}\n\n" if inner.strip() else ""
    if name in ("p", "section", "div", "article"):
        clean = inner.strip()
        if not clean:
            return ""
        if name == "p":
            return f"\n\n{clean}\n\n"
        return f"\n{clean}\n"
    return inner


def _clean_markdown(md: str) -> str:
    md = re.sub(r"[ \t]+\n", "\n", md)
    md = re.sub(r"\n{3,}", "\n\n", md)
    return md.strip()


def extract_html_to_markdown(html_text: str, base_url: str = "") -> Dict[str, Any]:
    """Parse raw HTML into structured title, author, date, markdown, and images."""
    soup = BeautifulSoup(html_text, "html.parser")
    images: List[str] = []

    # Metadata
    title = ""
    if act_name := soup.select_one("#activity-name"):
        title = act_name.get_text(" ", strip=True)
    elif og := soup.find("meta", property="og:title"):
        title = str(og.get("content") or "").strip()
    elif soup.title:
        title = soup.title.get_text(" ", strip=True)

    author = ""
    if js_name := soup.select_one("#js_name"):
        author = js_name.get_text(" ", strip=True)
    elif meta_auth := soup.find("meta", attrs={"name": "author"}):
        author = str(meta_auth.get("content") or "").strip()

    publish_time = ""
    if pt := soup.select_one("#publish_time"):
        publish_time = pt.get_text(" ", strip=True)
    elif mt := soup.find("meta", property="article:published_time"):
        publish_time = str(mt.get("content") or "").strip()

    # 1. WeChat MP #js_content takes top priority for mp.weixin.qq.com pages
    markdown_body = ""
    extractor = "bs4_fallback"
    js_content = soup.select_one("#js_content")
    if js_content is not None:
        markdown_body = _clean_markdown(_node_to_markdown(js_content, base_url, images))
        extractor = "wechat_js_content"

    # 2. Try trafilatura for general articles when installed
    if not markdown_body and trafilatura is not None:
        try:
            extracted = trafilatura.extract(
                html_text,
                url=base_url or None,
                output_format="markdown",
                include_links=True,
                include_images=True,
                include_tables=True,
                favor_recall=True,
            )
            if extracted and len(extracted.strip()) >= 80:
                markdown_body = _clean_markdown(extracted)
                extractor = "trafilatura"
                for m in re.findall(r"!\[[^\]]*\]\((https?://[^)]+)\)", markdown_body):
                    if m not in images:
                        images.append(m)
        except Exception:
            pass

    # 3. BeautifulSoup semantic container fallback
    if not markdown_body:
        container = (
            soup.select_one("article")
            or soup.select_one("main")
            or soup.select_one(".post-content, .article-content, .entry-content, .markdown-body, #content")
            or soup.body
            or soup
        )
        markdown_body = _clean_markdown(_node_to_markdown(container, base_url, images))
        extractor = "bs4_semantic"

    # Also harvest lazy images on WeChat pages if markdown missed any
    if js_content is not None:
        for img in js_content.find_all("img"):
            src = str(img.get("data-src") or img.get("src") or "").strip()
            if src and not src.startswith("data:"):
                full = urljoin(base_url, src)
                if full not in images:
                    images.append(full)

    return {
        "url": base_url,
        "title": title[:240],
        "author": author[:120],
        "published_at": publish_time[:40],
        "markdown": markdown_body,
        "word_count": len(markdown_body),
        "images": images[:30],
        "extractor": extractor,
    }


def fetch_fulltext_markdown(url: str, timeout_sec: float = 15.0) -> Dict[str, Any]:
    """Fetch a remote URL synchronously and extract clean Markdown full text."""
    headers = {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }
    if "mp.weixin.qq.com" in url:
        headers["Referer"] = "https://mp.weixin.qq.com/"
    with httpx.Client(timeout=timeout_sec, follow_redirects=True, headers=headers) as client:
        resp = client.get(url)
        resp.raise_for_status()
        resp.encoding = resp.encoding or "utf-8"
        result = extract_html_to_markdown(resp.text, base_url=str(resp.url))
        result["status_code"] = resp.status_code
        return result


async def fetch_fulltext_markdown_async(url: str, timeout_sec: float = 15.0) -> Dict[str, Any]:
    """Async counterpart to :func:`fetch_fulltext_markdown`."""
    headers = {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }
    if "mp.weixin.qq.com" in url:
        headers["Referer"] = "https://mp.weixin.qq.com/"
    async with httpx.AsyncClient(timeout=timeout_sec, follow_redirects=True, headers=headers) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        result = extract_html_to_markdown(resp.text, base_url=str(resp.url))
        result["status_code"] = resp.status_code
        return result
