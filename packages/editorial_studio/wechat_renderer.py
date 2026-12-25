"""doocs/md-grade 100% inline-CSS WeChat Official Account (MP) HTML compiler.

Features:
- Zero <script> tags, zero external CSS classes, pure inline styles safe for WeChat MP paste/API
- Auto-extracts external <a href="..."> links into numbered end-of-article 参考资料 [1] footnotes
- Mac-window styled fenced code blocks
- Responsive tables, callout blockquotes, reading-time header, and author CTA footer
"""

from __future__ import annotations

import html
import re
from typing import Any

from packages.editorial_studio.wechat_themes import FONT_MONO, get_theme


_EXTERNAL_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^\s)]+)\)")
_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)\)")
_INLINE_CODE_RE = re.compile(r"`([^`]+)`")
_BOLD_RE = re.compile(r"\*\*([^*]+)\*\*")
_ITALIC_RE = re.compile(r"(?<!\*)\*([^*\n]+)\*(?!\*)")
_STRIKE_RE = re.compile(r"~~([^~]+)~~")
_RAW_SCRIPT_RE = re.compile(r"<script[\s\S]*?</script>", re.IGNORECASE)
_HTML_LINK_RE = re.compile(r'<a\s+[^>]*href=["\'](https?://[^"\']+)["\'][^>]*>(.*?)</a>', re.IGNORECASE)


def _estimate_reading_time(markdown_text: str) -> tuple[int, int]:
    """Return (char_count, minutes) for Chinese + English mixed markdown."""
    plain = re.sub(r"```[\s\S]*?```", "", markdown_text)
    plain = re.sub(r"[#>*_~`\[\]()!-]", "", plain)
    cjk_chars = len(re.findall(r"[\u4e00-\u9fff]", plain))
    en_words = len(re.findall(r"[A-Za-z0-9_]+", plain))
    total_units = cjk_chars + en_words
    minutes = max(1, round((cjk_chars / 380.0) + (en_words / 220.0)))
    return total_units, minutes


def _strip_frontmatter_or_h1(md: str) -> tuple[str, str]:
    """Extract optional leading H1 title and return (extracted_title, body_md)."""
    text = (md or "").replace("\r\n", "\n").strip()
    if text.startswith("---\n"):
        end = text.find("\n---\n", 4)
        if end != -1:
            text = text[end + 5 :].lstrip()
    title = ""
    lines = text.split("\n")
    if lines and re.match(r"^#\s+", lines[0]):
        title = re.sub(r"^#\s+", "", lines[0]).strip()
        text = "\n".join(lines[1:]).lstrip()
    return title, text


def _compile_inline(
    text: str,
    theme: dict[str, Any],
    footnotes: list[dict[str, str]],
    footnote_map: dict[str, int],
    link_footnotes_enabled: bool,
) -> str:
    """Compile inline Markdown tokens into pure inline-CSS HTML."""
    # Protect inline code first using placeholders.
    code_stash: list[str] = []

    def _stash_code(m: re.Match[str]) -> str:
        code_html = (
            f'<code style="font-family:{FONT_MONO};font-size:13px;'
            f'background:{theme["inline_code_bg"]};color:{theme["inline_code_text"]};'
            f'padding:2px 5px;border-radius:4px;word-break:break-word;">'
            f'{html.escape(m.group(1))}</code>'
        )
        code_stash.append(code_html)
        return f"\x00CODE{len(code_stash) - 1}\x00"

    work = _INLINE_CODE_RE.sub(_stash_code, text)

    # Convert existing raw HTML <a> tags before escaping so footnotes catch them too.
    def _html_a_to_md(m: re.Match[str]) -> str:
        url = m.group(1).strip()
        label = re.sub(r"<[^>]+>", "", m.group(2)).strip() or url
        return f"[{label}]({url})"

    work = _HTML_LINK_RE.sub(_html_a_to_md, work)

    # Stash links so URLs are never mangled by bold/italic regexes.
    link_stash: list[str] = []

    def _register_footnote(label: str, url: str) -> int:
        if url in footnote_map:
            return footnote_map[url]
        idx = len(footnotes) + 1
        footnote_map[url] = idx
        footnotes.append({"index": str(idx), "label": label.strip() or url, "url": url})
        return idx

    def _stash_link(m: re.Match[str]) -> str:
        label = m.group(1).strip()
        url = m.group(2).strip()
        escaped_label = html.escape(label)
        escaped_url = html.escape(url, quote=True)
        if link_footnotes_enabled:
            idx = _register_footnote(label, url)
            snippet = (
                f'<span style="color:{theme["primary"]};font-weight:600;'
                f'border-bottom:1px dashed {theme["primary"]};">{escaped_label}</span>'
                f'<sup style="color:{theme["primary"]};font-size:11px;font-weight:700;'
                f'padding:0 1px;vertical-align:super;line-height:1;">[{idx}]</sup>'
            )
        else:
            snippet = (
                f'<a href="{escaped_url}" style="color:{theme["primary"]};'
                f'text-decoration:none;border-bottom:1px solid {theme["primary"]};">'
                f'{escaped_label}</a>'
            )
        link_stash.append(snippet)
        return f"\x00LINK{len(link_stash) - 1}\x00"

    # Images inline fallback
    img_stash: list[str] = []

    def _stash_img(m: re.Match[str]) -> str:
        alt = html.escape(m.group(1).strip())
        src = html.escape(m.group(2).strip(), quote=True)
        img_html = (
            f'<img src="{src}" alt="{alt}" '
            f'style="display:block;max-width:100%;height:auto;margin:14px auto;'
            f'border-radius:8px;border:1px solid {theme["border"]};" />'
        )
        img_stash.append(img_html)
        return f"\x00IMG{len(img_stash) - 1}\x00"

    work = _IMAGE_RE.sub(_stash_img, work)
    work = _EXTERNAL_LINK_RE.sub(_stash_link, work)

    work = html.escape(work)
    work = _BOLD_RE.sub(
        rf'<strong style="color:{theme["text"]};font-weight:700;">\1</strong>',
        work,
    )
    work = _ITALIC_RE.sub(
        rf'<em style="font-style:italic;color:{theme["text_muted"]};">\1</em>',
        work,
    )
    work = _STRIKE_RE.sub(
        rf'<del style="color:{theme["text_muted"]};text-decoration:line-through;">\1</del>',
        work,
    )

    for i, item in enumerate(img_stash):
        work = work.replace(f"\x00IMG{i}\x00", item)
    for i, item in enumerate(link_stash):
        work = work.replace(f"\x00LINK{i}\x00", item)
    for i, item in enumerate(code_stash):
        work = work.replace(f"\x00CODE{i}\x00", item)
    return work


def _render_h2(text_html: str, num: int, theme: dict[str, Any]) -> str:
    style = theme.get("h2_style", "left_bar_num")
    primary = theme["primary"]
    border = theme["border"]
    num_str = f"{num:02d}"
    if style == "underline_pill":
        return (
            f'<h2 style="margin:30px 0 14px 0;font-size:18px;line-height:1.45;'
            f'font-family:{theme["heading_font"]};font-weight:700;color:{theme["text"]};'
            f'border-bottom:2px solid {border};padding-bottom:8px;">'
            f'<span style="display:inline-block;background:{theme["badge_bg"]};'
            f'color:{theme["badge_text"]};font-size:12px;font-weight:700;'
            f'padding:2px 8px;border-radius:4px;margin-right:8px;vertical-align:1px;">{num_str}</span>'
            f'{text_html}</h2>'
        )
    if style == "centered_rule":
        return (
            f'<h2 style="margin:32px 0 16px 0;text-align:center;font-size:18px;'
            f'font-family:{theme["heading_font"]};font-weight:700;color:{theme["text"]};'
            f'line-height:1.5;">'
            f'<span style="display:block;font-size:11px;letter-spacing:2px;color:{primary};'
            f'margin-bottom:4px;font-weight:600;">SECTION {num_str}</span>'
            f'<span style="display:inline-block;padding:0 12px 6px 12px;'
            f'border-bottom:1.5px solid {primary};">{text_html}</span></h2>'
        )
    if style == "top_rule":
        return (
            f'<h2 style="margin:30px 0 14px 0;padding-top:10px;'
            f'border-top:2px solid {primary};font-size:18px;line-height:1.45;'
            f'font-family:{theme["heading_font"]};font-weight:700;color:{theme["text"]};">'
            f'<span style="color:{primary};font-size:13px;font-weight:700;'
            f'margin-right:8px;font-family:{FONT_MONO};">{num_str}/</span>'
            f'{text_html}</h2>'
        )
    if style == "soft_badge":
        return (
            f'<h2 style="margin:28px 0 14px 0;font-size:17px;line-height:1.5;'
            f'font-family:{theme["heading_font"]};font-weight:700;color:{primary};">'
            f'<span style="display:inline-block;background:{theme["primary_soft"]};'
            f'border:1px solid {border};border-radius:6px;padding:4px 12px;">'
            f'{num_str} · {text_html}</span></h2>'
        )
    # Default: left_bar_num
    return (
        f'<h2 style="margin:30px 0 14px 0;padding:4px 0 4px 12px;'
        f'border-left:4px solid {primary};font-size:18px;line-height:1.4;'
        f'font-family:{theme["heading_font"]};font-weight:700;color:{theme["text"]};">'
        f'<span style="color:{primary};font-size:13px;margin-right:6px;'
        f'font-family:{FONT_MONO};font-weight:700;">{num_str}</span>{text_html}</h2>'
    )


def _render_code_block(code: str, lang: str, theme: dict[str, Any]) -> str:
    safe_lang = html.escape((lang or "code").strip().upper())
    escaped_code = html.escape(code.rstrip("\n"))
    # Preserve leading spaces and line breaks strictly with inline white-space:pre
    return (
        f'<section style="margin:18px 0;border-radius:8px;overflow:hidden;'
        f'background:{theme["code_bg"]};border:1px solid {theme["border"]};">'
        f'<section style="padding:8px 12px;background:rgba(255,255,255,0.06);'
        f'display:flex;align-items:center;justify-content:space-between;'
        f'border-bottom:1px solid rgba(255,255,255,0.08);">'
        f'<span style="display:inline-block;font-size:10px;letter-spacing:4px;">'
        f'<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#FF5F56;margin-right:5px;"></span>'
        f'<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#FFBD2E;margin-right:5px;"></span>'
        f'<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#27C93F;"></span>'
        f'</span>'
        f'<span style="font-family:{FONT_MONO};font-size:11px;color:#9AA5B4;">{safe_lang}</span>'
        f'</section>'
        f'<pre style="margin:0;padding:14px 14px;overflow-x:auto;font-family:{FONT_MONO};'
        f'font-size:12.5px;line-height:1.65;color:{theme["code_text"]};white-space:pre;">'
        f'<code style="font-family:{FONT_MONO};color:{theme["code_text"]};background:transparent;">{escaped_code}</code>'
        f'</pre></section>'
    )


def _is_table_sep(line: str) -> bool:
    s = line.strip().strip("|").strip()
    if not s or "-" not in s:
        return False
    cells = [c.strip() for c in s.split("|")]
    return all(bool(re.match(r"^:?-{2,}:?$", c)) for c in cells if c)


def _split_table_row(line: str) -> list[str]:
    return [c.strip() for c in line.strip().strip("|").split("|")]


def _render_table(
    rows: list[str],
    theme: dict[str, Any],
    footnotes: list[dict[str, str]],
    footnote_map: dict[str, int],
    link_footnotes_enabled: bool,
) -> str:
    headers = _split_table_row(rows[0])
    body_rows = rows[2:] if len(rows) >= 2 and _is_table_sep(rows[1]) else rows[1:]
    th_cells = "".join(
        f'<th style="padding:9px 10px;text-align:left;font-weight:700;font-size:13px;'
        f'color:{theme["text"]};background:{theme["table_header_bg"]};'
        f'border:1px solid {theme["border"]};">'
        f'{_compile_inline(h, theme, footnotes, footnote_map, link_footnotes_enabled)}</th>'
        for h in headers
    )
    tr_html = []
    for r_idx, row in enumerate(body_rows):
        cells = _split_table_row(row)
        row_bg = theme["table_stripe_bg"] if r_idx % 2 == 1 else theme["bg"]
        tds = "".join(
            f'<td style="padding:8px 10px;font-size:13px;line-height:1.6;'
            f'color:{theme["text"]};background:{row_bg};'
            f'border:1px solid {theme["border"]};vertical-align:top;">'
            f'{_compile_inline(c, theme, footnotes, footnote_map, link_footnotes_enabled)}</td>'
            for c in cells
        )
        tr_html.append(f"<tr>{tds}</tr>")
    return (
        f'<section style="margin:18px 0;overflow-x:auto;">'
        f'<table style="width:100%;border-collapse:collapse;border:1px solid {theme["border"]};'
        f'font-size:13px;line-height:1.5;">'
        f'<thead><tr>{th_cells}</tr></thead>'
        f'<tbody>{"".join(tr_html)}</tbody></table></section>'
    )


def render_wechat_article(
    markdown_content: str,
    title: str = "",
    subtitle: str = "",
    author: str = "声浪工坊 · OmniMedia",
    theme_id: str = "vermilion_editorial",
    link_footnotes_enabled: bool = True,
    cta_text: str = "如果这篇文章帮你理清了关键判断，欢迎点亮「在看」并转发给同样在做内容与 AI 落地的朋友。",
    show_header: bool = True,
    show_footer: bool = True,
) -> dict[str, Any]:
    """Compile Markdown into 100% inline-CSS WeChat MP HTML.

    Returns dict: {html, theme_id, theme_name, footnotes, word_count, reading_minutes, has_script}.
    """
    from packages.editorial_studio.wenyan_oss_component import WENYAN_OSS_THEMES, render_with_wenyan_oss

    norm_theme = (theme_id or "vermilion_editorial").strip().lower()
    if norm_theme in WENYAN_OSS_THEMES:
        return render_with_wenyan_oss(
            markdown_content=markdown_content,
            title=title,
            subtitle=subtitle,
            theme_id=norm_theme,
            author=author,
            link_footnotes_enabled=link_footnotes_enabled,
            show_header=show_header,
            show_footer=show_footer,
            cta_text=cta_text,
        )

    theme = get_theme(norm_theme)
    raw_md = _RAW_SCRIPT_RE.sub("", markdown_content or "")
    extracted_title, body_md = _strip_frontmatter_or_h1(raw_md)
    final_title = (title or extracted_title or "未命名文章").strip()
    word_count, reading_minutes = _estimate_reading_time(body_md)

    footnotes: list[dict[str, str]] = []
    footnote_map: dict[str, int] = {}

    lines = body_md.split("\n")
    blocks: list[str] = []
    i = 0
    h2_counter = 0

    while i < len(lines):
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Fenced code block
        if stripped.startswith("```"):
            lang = stripped[3:].strip()
            code_lines: list[str] = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            blocks.append(_render_code_block("\n".join(code_lines), lang, theme))
            continue

        # Horizontal rule
        if re.match(r"^(-{3,}|\*{3,}|_{3,})$", stripped):
            blocks.append(
                f'<hr style="border:none;border-top:1px dashed {theme["border"]};margin:24px 0;" />'
            )
            i += 1
            continue

        # Standalone image
        img_m = re.match(r"^!\[([^\]]*)\]\(([^)\s]+)\)$", stripped)
        if img_m:
            alt = html.escape(img_m.group(1).strip())
            src = html.escape(img_m.group(2).strip(), quote=True)
            caption = (
                f'<p style="margin:6px 0 0 0;text-align:center;font-size:12px;'
                f'color:{theme["text_muted"]};line-height:1.5;">▲ {alt}</p>'
                if alt
                else ""
            )
            blocks.append(
                f'<section style="margin:20px 0;text-align:center;">'
                f'<img src="{src}" alt="{alt}" style="display:block;max-width:100%;'
                f'height:auto;margin:0 auto;border-radius:8px;border:1px solid {theme["border"]};" />'
                f'{caption}</section>'
            )
            i += 1
            continue

        # Headings
        if stripped.startswith("### "):
            txt = _compile_inline(stripped[4:].strip(), theme, footnotes, footnote_map, link_footnotes_enabled)
            blocks.append(
                f'<h3 style="margin:22px 0 10px 0;font-size:16px;line-height:1.45;'
                f'font-family:{theme["heading_font"]};font-weight:700;color:{theme["primary"]};">'
                f'{txt}</h3>'
            )
            i += 1
            continue

        if stripped.startswith("## "):
            h2_counter += 1
            txt = _compile_inline(stripped[3:].strip(), theme, footnotes, footnote_map, link_footnotes_enabled)
            blocks.append(_render_h2(txt, h2_counter, theme))
            i += 1
            continue

        if stripped.startswith("# "):
            h2_counter += 1
            txt = _compile_inline(stripped[2:].strip(), theme, footnotes, footnote_map, link_footnotes_enabled)
            blocks.append(_render_h2(txt, h2_counter, theme))
            i += 1
            continue

        # Table block
        if "|" in stripped and i + 1 < len(lines) and _is_table_sep(lines[i + 1]):
            table_lines = [lines[i]]
            i += 1
            while i < len(lines) and "|" in lines[i].strip() and lines[i].strip():
                table_lines.append(lines[i])
                i += 1
            blocks.append(_render_table(table_lines, theme, footnotes, footnote_map, link_footnotes_enabled))
            continue

        # Blockquote / callout
        if stripped.startswith(">"):
            q_lines: list[str] = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                q_lines.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            q_joined = "<br />".join(
                _compile_inline(ql, theme, footnotes, footnote_map, link_footnotes_enabled)
                for ql in q_lines
                if ql.strip()
            )
            is_callout = bool(re.match(r"^(核心判断|关键结论|一句话总结|重点|提示|数据|NOTE|TIP|IMPORTANT)", q_lines[0].strip(), re.I)) if q_lines else False
            blocks.append(
                f'<blockquote style="margin:18px 0;padding:14px 16px;'
                f'background:{theme["quote_bg"]};'
                f'border-left:4px solid {theme["quote_border"]};'
                f'border-radius:0 6px 6px 0;color:{theme["text"]};'
                f'font-size:14.5px;line-height:1.75;'
                f'{"font-weight:500;" if is_callout else ""}">'
                f'{q_joined}</blockquote>'
            )
            continue

        # Unordered list
        if re.match(r"^[-*+]\s+", stripped):
            items: list[str] = []
            while i < len(lines) and re.match(r"^\s*[-*+]\s+", lines[i]):
                item_text = re.sub(r"^\s*[-*+]\s+", "", lines[i]).strip()
                compiled = _compile_inline(item_text, theme, footnotes, footnote_map, link_footnotes_enabled)
                items.append(
                    f'<li style="margin:6px 0;padding-left:2px;font-size:15px;'
                    f'line-height:1.78;color:{theme["text"]};">{compiled}</li>'
                )
                i += 1
            blocks.append(
                f'<ul style="margin:12px 0 16px 0;padding-left:20px;color:{theme["primary"]};">'
                f'{"".join(items)}</ul>'
            )
            continue

        # Ordered list
        if re.match(r"^\d+\.\s+", stripped):
            items = []
            while i < len(lines) and re.match(r"^\s*\d+\.\s+", lines[i]):
                item_text = re.sub(r"^\s*\d+\.\s+", "", lines[i]).strip()
                compiled = _compile_inline(item_text, theme, footnotes, footnote_map, link_footnotes_enabled)
                items.append(
                    f'<li style="margin:6px 0;padding-left:2px;font-size:15px;'
                    f'line-height:1.78;color:{theme["text"]};">{compiled}</li>'
                )
                i += 1
            blocks.append(
                f'<ol style="margin:12px 0 16px 0;padding-left:22px;color:{theme["primary"]};">'
                f'{"".join(items)}</ol>'
            )
            continue

        # Paragraph (merge contiguous plain lines)
        para_lines: list[str] = []
        while i < len(lines):
            cur = lines[i].strip()
            if (
                not cur
                or cur.startswith("#")
                or cur.startswith("```")
                or cur.startswith(">")
                or re.match(r"^[-*+]\s+", cur)
                or re.match(r"^\d+\.\s+", cur)
                or re.match(r"^(-{3,}|\*{3,}|_{3,})$", cur)
                or re.match(r"^!\[[^\]]*\]\([^)]+\)$", cur)
                or ("|" in cur and i + 1 < len(lines) and _is_table_sep(lines[i + 1]))
            ):
                break
            para_lines.append(cur)
            i += 1
        para_html = "<br />".join(
            _compile_inline(pl, theme, footnotes, footnote_map, link_footnotes_enabled)
            for pl in para_lines
        )
        blocks.append(
            f'<p style="margin:0 0 15px 0;font-size:15.5px;line-height:1.82;'
            f'letter-spacing:0.3px;color:{theme["text"]};text-align:justify;'
            f'font-family:{theme["body_font"]};word-break:break-word;">{para_html}</p>'
        )

    header_html = ""
    if show_header:
        sub_html = (
            f'<p style="margin:8px 0 0 0;font-size:14px;line-height:1.6;'
            f'color:{theme["text_muted"]};">{html.escape(subtitle)}</p>'
            if subtitle.strip()
            else ""
        )
        header_html = (
            f'<section style="margin:0 0 24px 0;padding:0 0 16px 0;'
            f'border-bottom:1px solid {theme["border"]};">'
            f'<p style="margin:0 0 10px 0;">'
            f'<span style="display:inline-block;background:{theme["primary_soft"]};'
            f'color:{theme["primary"]};border:1px solid {theme["border"]};'
            f'font-size:11px;font-weight:700;padding:3px 9px;border-radius:4px;'
            f'letter-spacing:0.8px;">{html.escape(theme["name"])} · 深度专栏</span>'
            f'</p>'
            f'<h1 style="margin:0;font-size:21px;line-height:1.4;font-weight:800;'
            f'color:{theme["text"]};font-family:{theme["heading_font"]};">'
            f'{html.escape(final_title)}</h1>'
            f'{sub_html}'
            f'<p style="margin:12px 0 0 0;font-size:12px;color:{theme["text_muted"]};">'
            f'<span style="color:{theme["text"]};font-weight:600;">{html.escape(author)}</span>'
            f'<span style="margin:0 8px;color:{theme["border"]};">|</span>'
            f'<span>约 {word_count} 字</span>'
            f'<span style="margin:0 8px;color:{theme["border"]};">|</span>'
            f'<span>阅读约 {reading_minutes} 分钟</span>'
            f'</p></section>'
        )

    footnotes_html = ""
    if link_footnotes_enabled and footnotes:
        fn_items = "".join(
            f'<p style="margin:6px 0;font-size:12px;line-height:1.6;'
            f'color:{theme["text_muted"]};word-break:break-all;">'
            f'<strong style="color:{theme["primary"]};">[{fn["index"]}]</strong> '
            f'{html.escape(fn["label"])}：'
            f'<span style="color:{theme["text"]};">{html.escape(fn["url"])}</span></p>'
            for fn in footnotes
        )
        footnotes_html = (
            f'<section style="margin:30px 0 18px 0;padding:14px 16px;'
            f'background:{theme["primary_soft"]};border-radius:8px;'
            f'border:1px solid {theme["border"]};">'
            f'<p style="margin:0 0 8px 0;font-size:13px;font-weight:700;'
            f'color:{theme["text"]};letter-spacing:0.5px;">参考资料</p>'
            f'{fn_items}</section>'
        )

    footer_html = ""
    if show_footer:
        footer_html = (
            f'<section style="margin:26px 0 4px 0;padding:16px;text-align:center;'
            f'background:{theme["canvas"]};border:1px solid {theme["border"]};'
            f'border-radius:8px;">'
            f'<p style="margin:0 0 6px 0;font-size:13px;font-weight:700;'
            f'color:{theme["primary"]};letter-spacing:0.6px;">{html.escape(author)}</p>'
            f'<p style="margin:0;font-size:12.5px;line-height:1.65;'
            f'color:{theme["text_muted"]};">{html.escape(cta_text)}</p>'
            f'</section>'
        )

    full_html = (
        f'<section data-omnimedia-theme="{html.escape(theme["id"])}" '
        f'style="box-sizing:border-box;max-width:677px;margin:0 auto;'
        f'padding:20px 18px 24px 18px;background:{theme["bg"]};'
        f'color:{theme["text"]};font-family:{theme["body_font"]};'
        f'font-size:15.5px;line-height:1.82;">'
        f'{header_html}'
        f'{"".join(blocks)}'
        f'{footnotes_html}'
        f'{footer_html}'
        f'</section>'
    )

    # Extra defense in depth: ensure zero <script> tags leak through.
    full_html = _RAW_SCRIPT_RE.sub("", full_html)

    return {
        "html": full_html,
        "title": final_title,
        "theme_id": theme["id"],
        "theme_name": theme["name"],
        "link_footnotes_enabled": bool(link_footnotes_enabled),
        "footnotes": footnotes,
        "footnote_count": len(footnotes),
        "word_count": word_count,
        "reading_minutes": reading_minutes,
        "has_script": "<script" in full_html.lower(),
    }
