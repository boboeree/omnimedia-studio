"""WeChat Official Account Markdown-to-Inline-CSS formatter (inspired by doocs/md)."""
from __future__ import annotations

import re
from typing import Dict

import markdown
from bs4 import BeautifulSoup

WECHAT_THEMES: Dict[str, Dict[str, str]] = {
    "vermilion_editorial": {
        "name": "赤金社论（推荐）",
        "primary": "#D94418",
        "accent_bg": "#FFF4EE",
        "text": "#262626",
        "muted": "#6B7280",
        "border": "#E8DFD5",
        "table_head": "#242933",
        "code_bg": "#1B1F27",
    },
    "emerald_biz": {
        "name": "翡翠商业",
        "primary": "#187A56",
        "accent_bg": "#EFFAF5",
        "text": "#222B27",
        "muted": "#5A6B63",
        "border": "#D4E8DE",
        "table_head": "#174E3B",
        "code_bg": "#16211D",
    },
    "warm_essay": {
        "name": "暖阳人文",
        "primary": "#B56A1C",
        "accent_bg": "#FCF6ED",
        "text": "#332B23",
        "muted": "#7A6A58",
        "border": "#E8DCCB",
        "table_head": "#593B1F",
        "code_bg": "#251F19",
    },
    "swiss_minimal": {
        "name": "瑞士极简",
        "primary": "#1B2028",
        "accent_bg": "#F4F5F7",
        "text": "#1F242D",
        "muted": "#667080",
        "border": "#DFE2E8",
        "table_head": "#1B2028",
        "code_bg": "#161920",
    },
}


def render_wechat_html(
    markdown_text: str,
    title: str = "",
    author: str = "声浪观察局",
    digest: str = "",
    theme: str = "vermilion_editorial",
    cover_url: str = "",
) -> str:
    """Compile Markdown into 100% inline-styled WeChat MP safe HTML (zero <script>, zero external classes)."""
    pal = WECHAT_THEMES.get(theme, WECHAT_THEMES["vermilion_editorial"])
    raw_html = markdown.markdown(
        markdown_text or "",
        extensions=["tables", "fenced_code", "nl2br"],
    )
    soup = BeautifulSoup(raw_html, "html.parser")

    # Strip unsafe tags unconditionally
    for bad in soup.find_all(["script", "style", "iframe", "object"]):
        bad.decompose()

    # Inline style every element for strict WeChat editor paste fidelity
    h2_counter = 0
    for tag in soup.find_all(True):
        name = tag.name.lower()
        if name == "h1":
            tag["style"] = (
                f"font-size:22px;font-weight:700;color:{pal['text']};line-height:1.4;"
                f"margin:18px 0 12px;padding-bottom:8px;border-bottom:2px solid {pal['primary']};"
            )
        elif name == "h2":
            h2_counter += 1
            tag["style"] = (
                f"font-size:18px;font-weight:700;color:{pal['primary']};line-height:1.45;"
                f"margin:26px 0 12px;padding:6px 0 6px 12px;border-left:4px solid {pal['primary']};"
                f"background:{pal['accent_bg']};border-radius:0 6px 6px 0;"
            )
        elif name == "h3":
            tag["style"] = f"font-size:16px;font-weight:700;color:{pal['text']};margin:18px 0 8px;line-height:1.5;"
        elif name == "p":
            tag["style"] = f"font-size:15px;color:{pal['text']};line-height:1.85;letter-spacing:0.4px;margin:0 0 14px;text-align:justify;"
        elif name == "strong":
            tag["style"] = f"font-weight:700;color:{pal['primary']};background:{pal['accent_bg']};padding:1px 4px;border-radius:3px;"
        elif name == "blockquote":
            tag["style"] = (
                f"margin:18px 0;padding:14px 16px;background:{pal['accent_bg']};"
                f"border-left:4px solid {pal['primary']};border-radius:0 8px 8px 0;"
                f"font-size:14.5px;color:{pal['text']};line-height:1.75;"
            )
        elif name in ("ul", "ol"):
            tag["style"] = f"margin:10px 0 16px;padding-left:22px;font-size:15px;color:{pal['text']};line-height:1.8;"
        elif name == "li":
            tag["style"] = "margin:6px 0;"
        elif name == "a":
            tag["style"] = f"color:{pal['primary']};text-decoration:none;border-bottom:1px dashed {pal['primary']};"
        elif name == "table":
            tag["style"] = (
                f"width:100%;border-collapse:collapse;margin:18px 0;font-size:13px;"
                f"border:1px solid {pal['border']};"
            )
        elif name == "th":
            tag["style"] = (
                f"background:{pal['table_head']};color:#FFFFFF;font-weight:600;"
                f"padding:9px 8px;text-align:left;border:1px solid {pal['border']};"
            )
        elif name == "td":
            tag["style"] = f"padding:8px;color:{pal['text']};border:1px solid {pal['border']};vertical-align:top;line-height:1.6;"
        elif name == "pre":
            tag["style"] = (
                f"background:{pal['code_bg']};color:#F4F6F9;padding:14px;border-radius:8px;"
                f"overflow-x:auto;font-size:13px;line-height:1.6;margin:16px 0;"
            )
        elif name == "code":
            if tag.parent and tag.parent.name == "pre":
                tag["style"] = "color:#F4F6F9;font-family:Menlo,Consolas,monospace;font-size:12.5px;"
            else:
                tag["style"] = f"background:{pal['accent_bg']};color:{pal['primary']};padding:1px 5px;border-radius:3px;font-size:13.5px;"
        elif name == "hr":
            tag["style"] = f"border:none;border-top:1px solid {pal['border']};margin:24px 0;"

    char_len = len(re.sub(r"\s+", "", markdown_text or ""))
    read_min = max(1, round(char_len / 420))

    cover_block = ""
    if cover_url:
        cover_block = (
            f'<p style="margin:0 0 18px;text-align:center;">'
            f'<img src="{cover_url}" alt="{title}" style="width:100%;border-radius:8px;display:block;"/>'
            f"</p>"
        )

    digest_block = ""
    if digest:
        digest_block = (
            f'<section style="margin:0 0 20px;padding:12px 15px;background:{pal["accent_bg"]};'
            f'border:1px solid {pal["border"]};border-radius:8px;">'
            f'<p style="margin:0;font-size:13.5px;color:{pal["muted"]};line-height:1.65;">'
            f'<strong style="color:{pal["primary"]};">导读 · </strong>{digest}</p></section>'
        )

    wrapper = (
        f'<section style="max-width:677px;margin:0 auto;padding:16px 14px 28px;'
        f'font-family:-apple-system,BlinkMacSystemFont,PingFang SC,Microsoft YaHei,sans-serif;'
        f'color:{pal["text"]};background:#FFFFFF;">'
        f'<section style="display:flex;justify-content:space-between;align-items:center;'
        f'font-size:12px;color:{pal["muted"]};margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid {pal["border"]};">'
        f'<span>作者：{author}</span><span>全文约 {char_len} 字 · 阅读需 {read_min} 分钟</span></section>'
        f"{cover_block}"
        f"{digest_block}"
        f"{str(soup)}"
        f'<section style="margin-top:28px;padding:16px;background:{pal["accent_bg"]};'
        f'border-radius:8px;border:1px solid {pal["border"]};text-align:center;">'
        f'<p style="margin:0 0 6px;font-size:14px;font-weight:700;color:{pal["primary"]};">点赞 · 在看 · 转发给需要清醒视角的同行</p>'
        f'<p style="margin:0;font-size:12.5px;color:{pal["muted"]};">由 OmniMedia Studio 声浪工坊排版 · 原创内容未经授权请勿洗稿搬运</p>'
        f"</section>"
        f"</section>"
    )
    return wrapper
