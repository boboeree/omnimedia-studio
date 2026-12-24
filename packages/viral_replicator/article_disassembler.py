"""Benchmark article disassembler — extracts reusable structural skeleton for 借骨换肉."""

from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import urlparse

from packages.core.database import get_conn, row_to_dict, utc_now
from packages.core.llm_router import call_llm


def _detect_headline_formula(title: str) -> str:
    t = (title or "").strip()
    if re.search(r"\d+[个条步种招天倍万%]", t):
        return "数字清单 + 结果承诺型"
    if "为什么" in t or "到底" in t or "如何" in t or "？" in t or "?" in t:
        return "反直觉设问 / 深度归因型"
    if any(k in t for k in ("复盘", "实测", "拆解", "手记", "亲测")):
        return "一手实测 / 复盘背书型"
    if any(k in t for k in ("别再", "正在淘汰", "真相", "警告", "不要")):
        return "焦虑警示 + 观点反转型"
    if "：" in t or ":" in t or "｜" in t or "|" in t:
        return "主标题锚点 + 副标题解释型"
    return "事件陈述 + 趋势判断型"


def _detect_opening_hook(first_block: str) -> str:
    s = (first_block or "").strip()
    if re.search(r"[？?]", s[:100]):
        return "直击痛点反问"
    if re.search(r"\d+(?:\.\d+)?[%倍万亿小时分钟天元]", s[:140]):
        return "硬数据对比冲击"
    if any(k in s[:140] for k in ("昨天", "刚刚", "昨晚", "前天", "最近", "凌晨", "一早")):
        return "当下新闻场景切入"
    if any(k in s[:140] for k in ("我", "我们", "实测", "亲眼")):
        return "第一人称现场切入"
    if any(k in s[:140] for k in ("先说结论", "直接给答案", "一句话")):
        return "结论前置直给"
    return "背景问题引出"


def _detect_cta_type(last_block: str) -> str:
    s = (last_block or "").strip()
    if any(k in s for k in ("评论区", "留言", "聊聊", "你怎么看", "投票")):
        return "评论区互动提问"
    if any(k in s for k in ("转发", "点赞", "在看", "关注", "收藏")):
        return "转发收藏引导"
    if any(k in s for k in ("模板", "资料", "私信", "领取", "加群")):
        return "资料钩子留存"
    return "金句留白收束"


def _build_heuristic_skeleton(title: str, content: str) -> dict[str, Any]:
    raw = (content or "").replace("\r\n", "\n").strip()
    lines = [ln.strip() for ln in raw.split("\n") if ln.strip()]
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", raw) if p.strip() and not p.strip().startswith("#")]

    # Extract H2/H3 arc
    h2_headings = [re.sub(r"^##\s+", "", ln).strip() for ln in lines if re.match(r"^##\s+", ln)]
    if not h2_headings:
        h2_headings = [re.sub(r"^###\s+", "", ln).strip() for ln in lines if re.match(r"^###\s+", ln)]
    if not h2_headings:
        # Infer virtual arc from paragraphs
        n = len(paragraphs)
        if n >= 4:
            h2_headings = ["现象与冲突切入", "核心变量拆解", "横纵对比证据", "行动建议与收束"]
        else:
            h2_headings = ["背景切入", "核心观点", "行动清单"]

    para_lengths = [len(p) for p in paragraphs] or [0]
    avg_para_len = round(sum(para_lengths) / max(1, len(para_lengths)), 1)
    short_ratio = round(sum(1 for x in para_lengths if x <= 110) / max(1, len(para_lengths)), 2)

    data_sentences = len(re.findall(r"\d+(?:\.\d+)?[%倍万亿秒分钟小时元$￥]|\b20\d{2}\b", raw))
    story_markers = len(re.findall(r"(当时|结果|后来|突然|那天|凌晨|朋友|团队|客户|案例|实测|亲历)", raw))
    data_story_ratio = f"{data_sentences}:{max(1, story_markers)}"

    quotes = re.findall(r"^>\s+.+$|「[^」]{6,60}」|“[^”]{6,60}”", raw, re.MULTILINE)
    quote_density = round(len(quotes) / max(1, len(paragraphs)), 2)

    first_block = paragraphs[0] if paragraphs else raw[:200]
    last_block = paragraphs[-1] if paragraphs else raw[-200:]
    has_table = bool(re.search(r"\|.+\|\n\|[\s:|-]+\|", raw))
    has_lists = bool(re.search(r"(?m)^(?:[-*+]|\d+\.)\s+", raw))

    rhythm_label = (
        "短促呼吸型（适合移动端快读）"
        if avg_para_len <= 95
        else ("均衡叙事型（2–4行一段）" if avg_para_len <= 165 else "厚重深度长段型")
    )

    return {
        "headline_formula": _detect_headline_formula(title),
        "opening_hook_type": _detect_opening_hook(first_block),
        "h2_arc": h2_headings[:8],
        "section_count": len(h2_headings),
        "paragraph_count": len(paragraphs),
        "avg_paragraph_len": avg_para_len,
        "short_paragraph_ratio": short_ratio,
        "paragraph_rhythm": rhythm_label,
        "data_tokens": data_sentences,
        "story_markers": story_markers,
        "data_story_ratio": data_story_ratio,
        "quote_count": len(quotes),
        "quote_density": quote_density,
        "has_table": has_table,
        "has_lists": has_lists,
        "cta_type": _detect_cta_type(last_block),
        "word_count": len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", raw)),
    }


def _fetch_article_text(source_url: str) -> tuple[str, str, str]:
    """Fetch simple article text from URL if not already stored in scraped_articles."""
    title = ""
    text = ""
    platform = urlparse(source_url).netloc or "web"
    try:
        import urllib.request
        from bs4 import BeautifulSoup

        req = urllib.request.Request(
            source_url,
            headers={"User-Agent": "Mozilla/5.0 (compatible; OmniMediaStudio/2.0)"},
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            html_bytes = resp.read(300_000)
        html_str = html_bytes.decode("utf-8", errors="ignore")
        soup = BeautifulSoup(html_str, "html.parser")
        if soup.title and soup.title.string:
            title = soup.title.string.strip()
        node = soup.select_one("#js_content") or soup.select_one("article") or soup.body
        if node:
            for tag in node.select("script,style,noscript"):
                tag.decompose()
            parts: list[str] = []
            for el in node.find_all(["h1", "h2", "h3", "p", "li", "blockquote"]):
                txt = el.get_text(" ", strip=True)
                if not txt:
                    continue
                if el.name == "h2":
                    parts.append(f"## {txt}")
                elif el.name == "h3":
                    parts.append(f"### {txt}")
                elif el.name == "blockquote":
                    parts.append(f"> {txt}")
                elif el.name == "li":
                    parts.append(f"- {txt}")
                else:
                    parts.append(txt)
            text = "\n\n".join(parts)
    except Exception:
        pass
    return title, text, platform


def disassemble_article(
    scraped_article_id: int = 0,
    source_url: str = "",
    raw_text: str = "",
    title: str = "",
    platform: str = "",
    notes: str = "",
    use_llm: bool = True,
    save: bool = True,
) -> dict[str, Any]:
    """Disassemble a benchmark article into a reusable structural skeleton."""
    ref_id = int(scraped_article_id or 0)
    resolved_url = (source_url or "").strip()
    resolved_title = (title or "").strip()
    resolved_platform = (platform or "").strip()
    body = (raw_text or "").strip()

    # Load from scraped_articles when id or url matches
    if ref_id or (resolved_url and not body):
        with get_conn() as conn:
            row = None
            if ref_id:
                row = conn.execute("SELECT * FROM scraped_articles WHERE id = ?", (ref_id,)).fetchone()
            elif resolved_url:
                row = conn.execute("SELECT * FROM scraped_articles WHERE url = ?", (resolved_url,)).fetchone()
            if row:
                d = row_to_dict(row)
                ref_id = int(d.get("id") or ref_id)
                resolved_url = resolved_url or str(d.get("url") or "")
                resolved_title = resolved_title or str(d.get("title") or "")
                resolved_platform = resolved_platform or str(d.get("source_name") or "")
                body = body or str(d.get("markdown_content") or d.get("plain_text") or "")

    # Fetch URL as fallback if no text supplied
    if not body and resolved_url.startswith(("http://", "https://")):
        fetched_title, fetched_body, fetched_plat = _fetch_article_text(resolved_url)
        resolved_title = resolved_title or fetched_title
        resolved_platform = resolved_platform or fetched_plat
        body = fetched_body

    if not resolved_title:
        m_h1 = re.match(r"^#\s+(.+)$", body, re.MULTILINE)
        resolved_title = m_h1.group(1).strip() if m_h1 else (resolved_url or "爆款文章结构拆解")
    if not resolved_platform:
        resolved_platform = "wechat_mp" if "mp.weixin.qq.com" in resolved_url else "web"

    skeleton = _build_heuristic_skeleton(resolved_title, body)
    hook_formula = f"{skeleton['headline_formula']} · 开篇「{skeleton['opening_hook_type']}」 · 结尾「{skeleton['cta_type']}」"

    if use_llm and len(body) >= 120:
        prompt = (
            "分析以下爆款文章的骨架结构（不要复述原文），返回 JSON 对象包含字段：\n"
            "headline_formula, opening_hook_type, h2_arc(数组), paragraph_rhythm, "
            "data_story_ratio, quote_density(小数), cta_type, transferable_blueprint(一段话)\n\n"
            f"标题：{resolved_title}\n正文：\n{body[:3500]}"
        )
        llm_res = call_llm(
            prompt=prompt,
            system_prompt="你是爆款非虚构与科技专栏结构分析师，只输出合法 JSON。",
            json_mode=True,
            max_tokens=900,
        )
        if isinstance(llm_res, dict):
            for key in ("headline_formula", "opening_hook_type", "paragraph_rhythm", "data_story_ratio", "cta_type", "transferable_blueprint"):
                if llm_res.get(key):
                    skeleton[key] = llm_res[key]
            if isinstance(llm_res.get("h2_arc"), list) and llm_res["h2_arc"]:
                skeleton["h2_arc"] = [str(x) for x in llm_res["h2_arc"][:8]]
            if isinstance(llm_res.get("quote_density"), (int, float)):
                skeleton["quote_density"] = round(float(llm_res["quote_density"]), 2)
            hook_formula = f"{skeleton['headline_formula']} · 开篇「{skeleton['opening_hook_type']}」 · 结尾「{skeleton['cta_type']}」"

    if "transferable_blueprint" not in skeleton:
        arc_str = " → ".join(skeleton["h2_arc"][:5])
        skeleton["transferable_blueprint"] = (
            f"用「{skeleton['opening_hook_type']}」开篇抓住注意力，按「{arc_str}」推进，"
            f"保持「{skeleton['paragraph_rhythm']}」和数据/故事比 {skeleton['data_story_ratio']}，"
            f"最后用「{skeleton['cta_type']}」完成互动收束。"
        )

    now = utc_now()
    disassembly_id = 0
    if save:
        with get_conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO viral_disassemblies (
                    target_type, source_ref_id, source_url, title, platform,
                    hook_formula, transcript_json, shots_json, pacing_dna_json,
                    skeleton_json, wpm, total_duration_sec, notes, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "article",
                    ref_id,
                    resolved_url,
                    resolved_title,
                    resolved_platform,
                    hook_formula,
                    "[]",
                    "[]",
                    "{}",
                    json.dumps(skeleton, ensure_ascii=False),
                    0.0,
                    0.0,
                    notes,
                    now,
                ),
            )
            disassembly_id = int(cur.lastrowid)

    return {
        "id": disassembly_id,
        "target_type": "article",
        "source_ref_id": ref_id,
        "source_url": resolved_url,
        "title": resolved_title,
        "platform": resolved_platform,
        "hook_formula": hook_formula,
        "skeleton": skeleton,
        "notes": notes,
        "created_at": now,
    }
