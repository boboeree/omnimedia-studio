"""Direct integration of open-source `@wenyan-md/core` (caol64/wenyan, Apache-2.0) + Rust `css-inline` + `Pygments`.

Provides authentic community WeChat Official Account (公众号) typography themes:
- OrangeHeart (橙心 by evgo2017)
- Lapis (青金石 by YiNN)
- Pie (少数派/Misty风 by kevinzhao2333)
- Phycat (物理猫-薄荷 by sumruler)
- Maize (柔和麦黄 by BEATREE)
- Rainbow (清新彩虹 by thezbm)
"""

from __future__ import annotations

import html
import json
import re
import subprocess
from pathlib import Path
from typing import Any

import css_inline
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import TextLexer, get_lexer_by_name

ROOT_DIR = Path(__file__).resolve().parents[2]

_RAW_SCRIPT_RE = re.compile(r"<script[\s\S]*?</script>", re.IGNORECASE)
_MD_LINK_RE = re.compile(r"(?<!!)\[([^\]]+)\]\((https?://[^\s)]+)\)")

WENYAN_OSS_THEMES: dict[str, dict[str, Any]] = {
    "wenyan_orangeheart": {
        "id": "wenyan_orangeheart",
        "wenyan_id": "orangeheart",
        "name": "文颜·橙心",
        "label": "文颜·橙心",
        "english_name": "Wenyan OrangeHeart (OSS)",
        "author": "evgo2017",
        "engine": "@wenyan-md/core + css-inline",
        "description": "开源文颜 (caol64/wenyan) 内置经典 Typora 橙心公众号主题，活力暖橙标题签与柔粉引用框。",
        "primary": "#EF7060",
        "bg": "#FFFFFF",
        "canvas": "#FFF9F8",
        "text": "#2B2B2B",
        "dark_mode": False,
        "h2_style": "wenyan_pill",
    },
    "wenyan_lapis": {
        "id": "wenyan_lapis",
        "wenyan_id": "lapis",
        "name": "文颜·青金石",
        "label": "文颜·青金石",
        "english_name": "Wenyan Lapis (OSS)",
        "author": "YiNN",
        "engine": "@wenyan-md/core + css-inline",
        "description": "开源文颜内置青金石主题，冷调克制学术蓝，极适合硬核技术解读与架构深潜。",
        "primary": "#386797",
        "bg": "#FFFFFF",
        "canvas": "#F6F9FC",
        "text": "#2C3E50",
        "dark_mode": False,
        "h2_style": "wenyan_lapis",
    },
    "wenyan_pie": {
        "id": "wenyan_pie",
        "wenyan_id": "pie",
        "name": "文颜·少数派",
        "label": "文颜·少数派",
        "english_name": "Wenyan Pie / SSPAI (OSS)",
        "author": "kevinzhao2233",
        "engine": "@wenyan-md/core + css-inline",
        "description": "开源文颜内置少数派 (sspai) 风格现代科技评测排版，适合数码、AI工具与效率评测。",
        "primary": "#D7191A",
        "bg": "#FFFFFF",
        "canvas": "#FAFAFA",
        "text": "#222222",
        "dark_mode": False,
        "h2_style": "wenyan_pie",
    },
    "wenyan_phycat": {
        "id": "wenyan_phycat",
        "wenyan_id": "phycat",
        "name": "文颜·物理猫薄荷",
        "label": "文颜·物理猫薄荷",
        "english_name": "Wenyan Phycat Mint (OSS)",
        "author": "sumruler",
        "engine": "@wenyan-md/core + css-inline",
        "description": "开源文颜内置物理猫-薄荷绿主题，层级分明、清爽耐读，适合科普长文与教程拆解。",
        "primary": "#16A085",
        "bg": "#FFFFFF",
        "canvas": "#F4FBF9",
        "text": "#263238",
        "dark_mode": False,
        "h2_style": "wenyan_phycat",
    },
    "wenyan_maize": {
        "id": "wenyan_maize",
        "wenyan_id": "maize",
        "name": "文颜·柔和麦黄",
        "label": "文颜·柔和麦黄",
        "english_name": "Wenyan Maize (OSS)",
        "author": "BEATREE",
        "engine": "@wenyan-md/core + css-inline",
        "description": "开源文颜内置暖调玉米黄轻盈主题，适合商业随笔、人物故事与读书笔记。",
        "primary": "#D48806",
        "bg": "#FFFFFF",
        "canvas": "#FFFBE6",
        "text": "#2D2A24",
        "dark_mode": False,
        "h2_style": "wenyan_maize",
    },
    "wenyan_rainbow": {
        "id": "wenyan_rainbow",
        "wenyan_id": "rainbow",
        "name": "文颜·清新彩虹",
        "label": "文颜·清新彩虹",
        "english_name": "Wenyan Rainbow (OSS)",
        "author": "thezbm",
        "engine": "@wenyan-md/core + css-inline",
        "description": "开源文颜内置清新多层次排版主题，适合轻松盘点、榜单推荐与热点速递。",
        "primary": "#0EA5E9",
        "bg": "#FFFFFF",
        "canvas": "#F8FAFC",
        "text": "#1E293B",
        "dark_mode": False,
        "h2_style": "wenyan_rainbow",
    },
}

_NODE_WENYAN_SCRIPT = """
import("@wenyan-md/core").then(async (m) => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  m.registerAllBuiltInThemes();
  m.registerBuiltInHlThemes();
  m.registerMacStyle();
  const core = await m.createWenyanCore();
  const renderedHtml = await core.renderMarkdown(payload.markdown || "");
  const themeObj = m.getTheme(payload.wenyanId || "orangeheart") || m.getTheme("default");
  const themeCss = themeObj ? await themeObj.getCss() : "";
  const hlObj = m.getHlTheme(payload.hlTheme || "atom-one-dark");
  const hlCss = hlObj ? await hlObj.getCss() : "";
  const macCss = typeof m.getMacStyleCss === "function" ? (m.getMacStyleCss() || "") : "";
  process.stdout.write(JSON.stringify({ ok: true, html: renderedHtml, css: themeCss, hlCss, macCss }));
}).catch((err) => {
  process.stdout.write(JSON.stringify({ ok: false, error: String(err && err.message || err) }));
  process.exit(1);
});
"""


def _extract_markdown_footnotes(md_text: str, enabled: bool) -> tuple[str, list[dict[str, str]]]:
    """Convert external Markdown links into WeChat-safe superscript [n] footnote refs."""
    if not enabled:
        return md_text, []
    footnotes: list[dict[str, str]] = []
    seen: dict[str, int] = {}

    def _repl(match: re.Match[str]) -> str:
        label = match.group(1).strip()
        url = match.group(2).strip()
        if url not in seen:
            seen[url] = len(footnotes) + 1
            footnotes.append({"index": str(seen[url]), "label": label or url, "url": url})
        idx = seen[url]
        return f"{label}<sup>[{idx}]</sup>"

    return _MD_LINK_RE.sub(_repl, md_text), footnotes


def _pygments_highlight_fallback(code: str, lang: str = "python") -> str:
    try:
        lexer = get_lexer_by_name(lang or "text", stripall=True)
    except Exception:
        lexer = TextLexer(stripall=True)
    formatter = HtmlFormatter(noclasses=True, style="monokai", nowrap=True)
    return highlight(code, lexer, formatter)


def render_with_wenyan_oss(
    markdown_content: str,
    *,
    title: str = "",
    subtitle: str = "",
    theme_id: str = "wenyan_orangeheart",
    author: str = "声浪工坊 · 深度编辑部",
    link_footnotes_enabled: bool = True,
    show_header: bool = True,
    show_footer: bool = True,
    cta_text: str = "如果这篇深度拆解对你有启发，欢迎「点赞 · 在看 · 转发」三连支持。",
) -> dict[str, Any]:
    """Compile Markdown to 100% inline-CSS WeChat Official Account HTML using `@wenyan-md/core` + Rust `css-inline`."""
    meta = dict(WENYAN_OSS_THEMES.get(theme_id) or WENYAN_OSS_THEMES["wenyan_orangeheart"])
    raw_md = (markdown_content or "").replace("\r\n", "\n").strip()

    extracted_title = ""
    lines = raw_md.split("\n")
    if lines and lines[0].startswith("# "):
        extracted_title = lines[0][2:].strip()
        raw_md = "\n".join(lines[1:]).lstrip()
    final_title = (title or extracted_title or "未命名文章").strip()

    cjk_chars = len(re.findall(r"[\u4e00-\u9fff]", raw_md))
    en_words = len(re.findall(r"[A-Za-z0-9_]+", raw_md))
    word_count = cjk_chars + en_words
    reading_minutes = max(1, round((cjk_chars / 380.0) + (en_words / 220.0)))

    processed_md, footnotes = _extract_markdown_footnotes(raw_md, link_footnotes_enabled)

    rendered_inner = ""
    theme_css = ""
    hl_css = ""
    engine_used = "@wenyan-md/core@3.0.14 + css-inline"

    try:
        proc = subprocess.run(
            ["node", "-e", _NODE_WENYAN_SCRIPT],
            input=json.dumps({"markdown": processed_md, "wenyanId": meta["wenyan_id"], "hlTheme": "atom-one-dark"}),
            text=True,
            capture_output=True,
            cwd=str(ROOT_DIR),
            timeout=12,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            payload = json.loads(proc.stdout)
            if payload.get("ok"):
                rendered_inner = str(payload.get("html") or "")
                theme_css = str(payload.get("css") or "")
                hl_css = str(payload.get("hlCss") or "") + "\n" + str(payload.get("macCss") or "")
    except Exception:
        rendered_inner = ""

    if not rendered_inner:
        import markdown as py_md

        engine_used = "python-markdown + pygments + css-inline"
        def _code_repl(m: re.Match[str]) -> str:
            lang = (m.group(1) or "text").strip()
            body = _pygments_highlight_fallback(m.group(2), lang)
            return f'<pre style="background:#1e222a;color:#f8f8f2;padding:14px;border-radius:8px;overflow-x:auto;font-size:13px;line-height:1.6;"><code>{body}</code></pre>'

        md_with_code = re.sub(r"```([A-Za-z0-9_+-]*)\n([\s\S]*?)```", _code_repl, processed_md)
        rendered_inner = py_md.markdown(md_with_code, extensions=["tables", "sane_lists"])
        theme_css = f"""
        #wenyan {{ line-height: 1.8; font-size: 15.5px; color: {meta["text"]}; }}
        #wenyan h2 {{ border-bottom: 2px solid {meta["primary"]}; padding-bottom: 6px; color: {meta["primary"]}; font-size: 19px; margin: 24px 0 14px; }}
        #wenyan blockquote {{ border-left: 4px solid {meta["primary"]}; background: {meta["canvas"]}; padding: 12px 16px; margin: 16px 0; }}
        #wenyan img {{ max-width: 100%; height: auto; border-radius: 8px; display: block; margin: 14px auto; }}
        """

    extra_safeguard_css = f"""
    #wenyan {{ box-sizing: border-box; max-width: 677px; margin: 0 auto; padding: 18px 16px 22px; background: {meta["bg"]}; color: {meta["text"]}; word-break: break-word; }}
    #wenyan img {{ max-width: 100% !important; height: auto !important; border-radius: 8px; display: block; margin: 14px auto; }}
    #wenyan pre {{ background: #21252b; color: #abb2bf; padding: 14px 16px; border-radius: 8px; overflow-x: auto; font-size: 13px; line-height: 1.6; margin: 16px 0; }}
    #wenyan table {{ width: 100%; border-collapse: collapse; font-size: 13.5px; margin: 16px 0; }}
    #wenyan th, #wenyan td {{ border: 1px solid #e5e7eb; padding: 8px 10px; text-align: left; }}
    #wenyan sup {{ color: {meta["primary"]}; font-weight: 700; font-size: 11px; }}
    """

    header_html = ""
    if show_header:
        sub_html = (
            f'<p style="margin:8px 0 0;font-size:13.5px;line-height:1.6;color:#667085;">{html.escape(subtitle)}</p>'
            if subtitle.strip()
            else ""
        )
        header_html = (
            f'<section style="margin:0 0 20px;padding:0 0 14px;border-bottom:1px solid #EAECEF;">'
            f'<p style="margin:0 0 8px;"><span style="display:inline-block;background:{meta["canvas"]};color:{meta["primary"]};'
            f'border:1px solid {meta["primary"]}40;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;">'
            f'{html.escape(meta["name"])} · 开源文颜 Wenyan 排版引擎</span></p>'
            f'<h1 style="margin:0;font-size:20px;line-height:1.42;font-weight:800;color:{meta["text"]};">{html.escape(final_title)}</h1>'
            f"{sub_html}"
            f'<p style="margin:10px 0 0;font-size:12px;color:#667085;">'
            f'<strong style="color:{meta["text"]};">{html.escape(author)}</strong> · 约 {word_count} 字 · 阅读约 {reading_minutes} 分钟</p>'
            f"</section>"
        )

    footnotes_html = ""
    if link_footnotes_enabled and footnotes:
        items = "".join(
            f'<p style="margin:5px 0;font-size:12px;line-height:1.55;color:#667085;word-break:break-all;">'
            f'<strong style="color:{meta["primary"]};">[{fn["index"]}]</strong> {html.escape(fn["label"])}：{html.escape(fn["url"])}</p>'
            for fn in footnotes
        )
        footnotes_html = (
            f'<section style="margin:24px 0 14px;padding:12px 14px;background:{meta["canvas"]};border-radius:8px;border:1px solid #EAECEF;">'
            f'<p style="margin:0 0 6px;font-size:12.5px;font-weight:700;color:{meta["text"]};">参考资料</p>{items}</section>'
        )

    footer_html = (
        f'<section style="margin:22px 0 4px;padding:14px;text-align:center;background:{meta["canvas"]};border-radius:8px;border:1px solid #EAECEF;">'
        f'<p style="margin:0 0 4px;font-size:12.5px;font-weight:700;color:{meta["primary"]};">{html.escape(author)}</p>'
        f'<p style="margin:0;font-size:12px;color:#667085;">{html.escape(cta_text)}</p></section>'
        if show_footer
        else ""
    )

    html_doc = (
        f"<html><head><style>{theme_css}\n{hl_css}\n{extra_safeguard_css}</style></head>"
        f'<body><section id="js_content" data-omnimedia-theme="{html.escape(meta["id"])}" data-engine="{html.escape(engine_used)}">'
        f'<section id="wenyan">{header_html}{rendered_inner}{footnotes_html}{footer_html}</section>'
        f"</section></body></html>"
    )

    inlined_doc = css_inline.inline(html_doc)
    s_idx = inlined_doc.find('<section id="js_content"')
    e_idx = inlined_doc.rfind("</section>")
    final_html = inlined_doc[s_idx : e_idx + len("</section>")] if s_idx != -1 and e_idx != -1 else inlined_doc
    final_html = _RAW_SCRIPT_RE.sub("", final_html)

    return {
        "html": final_html,
        "title": final_title,
        "theme_id": meta["id"],
        "theme_name": meta["name"],
        "engine": engine_used,
        "link_footnotes_enabled": bool(link_footnotes_enabled),
        "footnotes": footnotes,
        "footnote_count": len(footnotes),
        "word_count": word_count,
        "reading_minutes": reading_minutes,
        "has_script": "<script" in final_html.lower(),
    }
