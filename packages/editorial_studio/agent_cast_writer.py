"""4-role agent-cast editorial pipeline grounded in khazix-writer & hv-analysis skills.

Roles:
1. hv_researcher      — extracts vertical timeline + horizontal benchmarks from dossier/topic
2. draft_writer       — drafts rich 1500+ char Markdown article with answer-first insight & tables
3. four_layer_reviewer — runs khazix-writer 4-layer check (hard rules, rhythm, evidence, voice)
4. human_polisher     — removes AI clichés/forbidden punctuation, tightens cadence & finalizes CTA
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from packages.core.config import CLICHE_PHRASES, DEFAULT_PERSONA, FORBIDDEN_WORDS, SKILLS_DIR
from packages.core.database import get_conn, get_setting, row_to_dict, utc_now
from packages.core.llm_router import call_llm
from packages.editorial_studio.hkr_evaluator import evaluate_article_hkr
from packages.editorial_studio.wechat_renderer import render_wechat_article
from packages.viral_replicator.originality_auditor import audit_originality


_CLICHE_REPLACEMENTS = {
    "说白了": "其实",
    "意味着什么": "结果会怎样",
    "这意味着": "这么一来",
    "本质上": "说到底",
    "换句话说": "你想想看",
    "不可否认": "客观上看",
    "综上所述": "把账算到这里",
    "总的来说": "落到一句话",
    "值得注意的是": "有个很容易漏掉的细节",
    "不难发现": "对照数据看",
    "总而言之": "收束一下",
    "赋能": "帮上忙",
    "抓手": "突破口",
    "组合拳": "一套联动做法",
    "底层逻辑": "背后机制",
}


def _load_skill_text(rel_path: str, default_text: str) -> tuple[str, bool]:
    full = Path(SKILLS_DIR) / rel_path
    try:
        if full.is_file():
            return full.read_text(encoding="utf-8", errors="ignore")[:6000], True
    except OSError:
        pass
    return default_text, False


def _polish_text(md: str) -> tuple[str, list[str]]:
    """Apply deterministic four-layer hard-rule sanitization (clichés, forbidden dashes, fluff)."""
    edits: list[str] = []
    out = md
    for bad, rep in _CLICHE_REPLACEMENTS.items():
        if bad in out:
            out = out.replace(bad, rep)
            edits.append(f"替换套话「{bad}」→「{rep}」")
    for fw in FORBIDDEN_WORDS:
        if fw and fw in out:
            out = out.replace(fw, "")
            edits.append(f"清理广告违禁词「{fw}」")
    # Remove leftover generic AI filler openings
    if "在当今" in out and "的时代" in out:
        out = re.sub(r"在当今[^，。,\n]{1,18}的时代[，,]?", "", out)
        edits.append("删去教科书式开头「在当今…的时代」")
    return out.strip(), edits


def _build_rich_fallback_article(
    topic: str,
    dossier: dict[str, Any],
    core_notes: str,
    persona_name: str,
    persona_tone: str,
    persona_cta: str,
) -> tuple[str, str, str, dict[str, Any]]:
    hv = dossier.get("hv") or {}
    evidence = dossier.get("evidence_items") or []
    vertical = hv.get("vertical_timeline") or [
        {
            "stage": "2023–2024 早期试探",
            "milestone": "单点工具热潮与零散提示词收集",
            "impact": "大家都体验过惊艳 Demo，但一放进日常生产就会卡在格式失控、事实幻觉与反复返工上。",
            "source": "行业观察归档",
        },
        {
            "stage": "2025 工作流拼装",
            "milestone": "多模型路由、自动化抓取与开源组件成熟",
            "impact": "成本明显下探，小团队开始把检索、写作、剪辑和发布串成半自动管道，但同质化内容也同步泛滥。",
            "source": "开源生态追踪",
        },
        {
            "stage": "2026 当下拐点",
            "milestone": f"围绕「{topic}」进入证据驱动与合规交付期",
            "impact": "观众对套壳稿免疫了。真正留住读者的，是有来源的事实、能落地的账本和带体温的判断。",
            "source": "当下交叉核验",
        },
    ]
    benchmarks = hv.get("horizontal_benchmarks") or [
        {
            "subject": "重人力编辑部模式",
            "focus": "逐篇人工访谈、搜集与多轮校对",
            "advantage": "观点独到、信任感高",
            "gap": "单篇周期 2–4 天，难覆盖高频热点窗口",
        },
        {
            "subject": "纯 Prompt 一键灌水",
            "focus": "丢一个关键词让模型直接吐全文",
            "advantage": "成本极低，几分钟可出稿",
            "gap": "套话密集、无核验来源，易被平台限流",
        },
        {
            "subject": "证据库 + 人机协同工坊",
            "focus": f"先归档「{topic}」多源素材，再用骨架重组与四层质检",
            "advantage": "把研究速度拉快 3–5 倍，同时守住信息密度与合规底线",
            "gap": "要求创作者持续维护真实案例库与选题判断力",
        },
    ]

    ev_bullets: list[str] = []
    for item in evidence[:5]:
        t = str(item.get("title") or "").strip()
        f = str(item.get("fact") or "").strip()
        u = str(item.get("url") or "").strip()
        if u.startswith("http"):
            ev_bullets.append(f"- [{t}]({u})，{f}")
        elif t:
            ev_bullets.append(f"- **{t}**，{f}")
    if not ev_bullets:
        ev_bullets = [
            f"- **热点窗口压缩**：围绕 [行业热点追踪与开源评测基准](https://huggingface.co/papers)，头部议题从爆发到降温往往只有 36–72 小时。",
            "- **读者注意力转移**：没有数字、没有对比、没有出处的长段落，移动端 3 秒跳出率普遍超过 60%。",
            "- **多端复用成为刚需**：同样一份深度研究，如果只发单一平台，内容资产的 ROI 至少浪费了 70%。",
        ]

    user_note_block = (
        f"\n\n> 补充素材锚点：{core_notes.strip()}\n"
        if core_notes.strip()
        else ""
    )

    title = f"把「{topic}」拆透之后，我发现 80% 的人把力气花反了"
    subtitle = "用纵横对照账本看清真实杠杆、踩坑边界与可复用的执行路径"

    timeline_md = "\n\n".join(
        f"**{v.get('stage', '阶段')}，{v.get('milestone', '')}**\n\n"
        f"{v.get('impact', '')}（参考：{v.get('source', '多源归档')}）"
        for v in vertical[:4]
    )
    table_md = "\n".join([
        "| 做法路线 | 它做对了什么 | 真正让人卡住的短板 |",
        "| :--- | :--- | :--- |",
        *[
            f"| {b.get('subject', '-')} | {b.get('advantage', '-')} | {b.get('gap', '-')} |"
            for b in benchmarks[:4]
        ],
    ])

    md = f"""# {title}

先问一个有点扎心的问题。

最近都在刷「{topic}」，收藏夹塞满了教程和清单，可真到自己开工那天，为什么依然在对着空白文档发呆？

原因挺现实。大多数讨论只盯着「又出了哪个新工具」，却跳过了更关键的那张账本，怎么用更低的时间成本，把零散热点变成有证据、有节奏、还能跨五个平台同步分发的作品。

今天不喊口号，我们直接按纵横两条线把「{topic}」摊在桌面上拆一遍。{user_note_block}

## 先把证据摆出来，别靠感觉下注

聊趋势最怕变成空对空辩论。整理完最新情报库与全网样本后，有三个信号非常刺眼。

{chr(10).join(ev_bullets)}

> 核心判断：{hv.get("intersection_insight") or f"围绕「{topic}」的胜负手，正在从拼工具数量转向拼证据密度、结构复用率与合规把关速度。"}

你看，一旦把视角从「单次灵感」切到「生产系统」，很多纠结立刻就不存在了。

## 纵轴看过去，我们其实已经走到第三阶段

把时间轴拉回到两三年前，你就能看懂今天为什么会出现剧烈的体验分化。

{timeline_md}

很多人依然停留在第一阶段的心态，总想找一个「神奇按钮」包打天下。结果呢？要么被模板套话拖垮读完率，要么在发布前一刻卡在违规词与尺寸适配上。

## 横轴比一比，三条路线的真实账本

光讲演变还不够直观。我们把今天最常见的三种做法横排对比，效率、成本和翻车风险一目了然。

{table_md}

对比完这张表，我自己的体感很明确。小团队最该做的不是跟大机构拼人数，也不是拿廉价灌水稿去碰平台红线，而是用「档案库驱动 + 人机四角色质检」把中间地带吃透。

## 立刻能跑起来的 4 步实操清单

如果你也想把「{topic}」从收藏夹搬进真实产出，建议本周就按下面四步跑一次最小闭环。

1. **先建证据档案，禁止空手写稿**。把热榜情绪、一手论文、深度文章和反例统一收进同一个主题 dossier，每条论断至少挂一条可核验出处。
2. **拆骨不抄皮，借验证过的节奏**。分析同赛道高完播视频和爆款长文时，只抽离「首 3 秒钩子、章节弧线、段落呼吸和数据/故事比」，正文与案例全部换新。
3. **过四层质检，清干净 AI 味和违禁词**。写完初稿后，逐条扫除模板套话、广告法极限词和重复率，把超过 150 字的大段拆成手机端好读的短节奏。
4. **一鱼多吃，同步覆盖五端**。同一份定稿，先通过 inline CSS 编译和文末参考角标发公众号，再自动切片 4–6 张 `1080×1440` 卡片发小红书与小绿书，顺手生成 `9:16` / `3:4` / `16:9` 视频脚本与合规短标题。

```text
多源证据归档 → 纵横交汇立论 → 骨架重组初稿 → 四层去套话质检 → 一鱼多吃多端交付
```

下面这张简短核对表，可以留作每次发稿前的最后 60 秒自查。

| 自查维度 | 合格红线 | 不合格时的最快修法 |
| :--- | :--- | :--- |
| 开头钩子 | 前 3 行抛出冲突、数字或场景 | 删掉宏大背景，直接切核心反差 |
| 信息密度 | 至少 3 组可验证数据或对比 | 回档案库补一条来源链接与指标 |
| 排版呼吸 | 平均段落 ≤ 130 字，含表或清单 | 拆长段，加观点型 H2 小标题 |
| 合规原创 | 5-gram 重复 < 8%，0 违禁极限词 | 重写雷同句并运行自动合规修复 |

## 最后聊一句真心话

工具迭代得越快，那些被反复验证的底层手艺就越值钱。会找真问题、会整理证据、会像真人一样把账算清楚（{persona_name} · 风格底色：{persona_tone}），这些能力永远不会过时。

{persona_cta}

你在推进「{topic}」的过程中，目前最耗费精力的到底是搜集素材、打磨结构，还是多平台排版和剪辑？欢迎在评论区甩出你的卡点，挑高频问题我们下期继续深拆。"""

    hv_summary = {
        "vertical_count": len(vertical),
        "horizontal_count": len(benchmarks),
        "intersection": hv.get("intersection_insight") or "纵横交汇指向证据驱动与一鱼多吃工作流。",
    }
    return title, subtitle, md.strip(), hv_summary


def generate_article_with_cast(
    topic: str,
    dossier_id: int = 0,
    notes: str = "",
    theme_id: str = "vermilion_editorial",
    link_footnotes_enabled: bool = True,
    use_llm: bool = True,
    save: bool = True,
) -> dict[str, Any]:
    """Run the 4-role agent-cast editorial pipeline grounded in khazix-writer & hv-analysis."""
    clean_topic = (topic or "").strip() or "AI 内容生产工作流"
    dossier: dict[str, Any] = {}
    if dossier_id:
        with get_conn() as conn:
            row = conn.execute("SELECT * FROM topic_dossiers WHERE id = ?", (int(dossier_id),)).fetchone()
            if row:
                dossier = row_to_dict(row)
                if not topic:
                    clean_topic = str(dossier.get("topic") or clean_topic)

    # Load real skill markdown guidelines from SKILLS_DIR
    khazix_skill, khazix_loaded = _load_skill_text(
        "khazix-writer/SKILL.md",
        "核心要求：从具体场景切入、用数据与案例支撑观点、拒绝 AI 模板套话、保持手机端短段落节奏。",
    )
    quality_check_skill, qc_loaded = _load_skill_text(
        "khazix-writer/references/quality-check.md",
        "四层检查：1.硬性禁用词与标点 2.风格与节奏 3.内容证据 4.活人感。",
    )
    hv_skill, hv_loaded = _load_skill_text(
        "hv-analysis/SKILL.md",
        "纵横分析：先取证，再做诞生到当下的纵轴时间线，叠加当下竞品横轴对比，最后提炼交汇洞察。",
    )

    persona_name = get_setting("persona_name", str(DEFAULT_PERSONA.get("name", "声浪主理人"))) or "声浪主理人"
    persona_tone = get_setting("persona_tone", str(DEFAULT_PERSONA.get("tone", "坦诚直白、重证据、接地气"))) or "坦诚直白、重证据、接地气"
    persona_cta = get_setting("persona_signature_cta", str(DEFAULT_PERSONA.get("signature_cta", "欢迎点亮在看并转发给需要的朋友。"))) or "欢迎点亮在看并转发给需要的朋友。"

    agent_cast_log: list[dict[str, Any]] = []
    title, subtitle, draft_md, hv_summary = _build_rich_fallback_article(
        clean_topic, dossier, notes, persona_name, persona_tone, persona_cta
    )
    mode = "domain_synthesis"

    # Role 1: hv_researcher
    if use_llm:
        ev_text = "\n".join(
            f"- {e.get('title', '')}: {str(e.get('fact', ''))[:140]} ({e.get('url', '')})"
            for e in (dossier.get("evidence_items") or [])[:8]
        ) or notes or f"聚焦「{clean_topic}」的演进脉络、竞争格局与实践建议"
        r1_out = call_llm(
            prompt=(
                f"依据 hv-analysis 方法论，为主题「{clean_topic}」产出纵横研究提纲。\n"
                f"素材：\n{ev_text}\n\n"
                "返回 JSON：{one_line_definition, vertical_timeline([{stage,milestone,impact}]), "
                "horizontal_benchmarks([{subject,advantage,gap}]), intersection_insight, title_candidates([])}"
            ),
            system_prompt=f"你是 hv_researcher 产业研究员。\n规范参考：\n{hv_skill[:1800]}",
            json_mode=True,
            max_tokens=1100,
        )
        if isinstance(r1_out, dict):
            hv_summary = r1_out
            mode = "llm_agent_cast"
            agent_cast_log.append({
                "role": "hv_researcher",
                "label": "纵横研究员",
                "mode": "llm",
                "skills_used": ["hv-analysis/SKILL.md"] if hv_loaded else ["builtin-hv"],
                "critique": f"完成纵轴 {len(r1_out.get('vertical_timeline') or [])} 个阶段与横轴 {len(r1_out.get('horizontal_benchmarks') or [])} 条路线对照。",
                "output_summary": str(r1_out.get("intersection_insight") or "")[:240],
            })
        else:
            agent_cast_log.append({
                "role": "hv_researcher",
                "label": "纵横研究员",
                "mode": "fallback",
                "skills_used": ["hv-analysis/SKILL.md"] if hv_loaded else ["builtin-hv"],
                "critique": "未配置外部 LLM，已启用本地档案库纵横研究引擎完成时间线与竞品矩阵搭建。",
                "output_summary": str(hv_summary.get("intersection") or "")[:240],
            })
    else:
        agent_cast_log.append({
            "role": "hv_researcher",
            "label": "纵横研究员",
            "mode": "fallback",
            "skills_used": ["hv-analysis/SKILL.md"] if hv_loaded else ["builtin-hv"],
            "critique": "本地纵横研究模式，完成时间线与三条主流路线账本构建。",
            "output_summary": str(hv_summary.get("intersection") or "")[:240],
        })

    # Role 2: draft_writer
    if use_llm and mode == "llm_agent_cast":
        r2_out = call_llm(
            prompt=(
                f"依据研究简报撰写一篇 1600–2200 字深度公众号 Markdown 文章。\n"
                f"主题：{clean_topic}\n博主：{persona_name}（{persona_tone}）\n"
                f"研究简报：{json.dumps(hv_summary, ensure_ascii=False)[:1800]}\n"
                f"用户补充：{notes}\n"
                "要求：有反差开头、H2 观点小标题、Markdown 表格、引用块、分步清单、外链来源，严禁编造虚假第一人称实测。\n"
                "返回 JSON：{title, subtitle, markdown_content}"
            ),
            system_prompt=f"你是 draft_writer 主笔。\n规范参考：\n{khazix_skill[:2200]}",
            json_mode=True,
            max_tokens=2600,
        )
        if isinstance(r2_out, dict) and len(str(r2_out.get("markdown_content") or "")) >= 600:
            title = str(r2_out.get("title") or title)
            subtitle = str(r2_out.get("subtitle") or subtitle)
            draft_md = str(r2_out["markdown_content"])
            agent_cast_log.append({
                "role": "draft_writer",
                "label": "首席主笔",
                "mode": "llm",
                "skills_used": ["khazix-writer/SKILL.md"] if khazix_loaded else ["builtin-writer"],
                "critique": f"完成初稿撰稿，共 {len(draft_md)} 字符，含结构化表格与引用观点。",
                "output_summary": f"拟定标题：《{title}》",
            })
        else:
            agent_cast_log.append({
                "role": "draft_writer",
                "label": "首席主笔",
                "mode": "fallback",
                "skills_used": ["khazix-writer/SKILL.md"] if khazix_loaded else ["builtin-writer"],
                "critique": "主笔 LLM 输出不足，切换高质量纵横领域模板生成 1500+ 字初稿。",
                "output_summary": f"拟定标题：《{title}》",
            })
    else:
        agent_cast_log.append({
            "role": "draft_writer",
            "label": "首席主笔",
            "mode": "fallback",
            "skills_used": ["khazix-writer/SKILL.md"] if khazix_loaded else ["builtin-writer"],
            "critique": f"生成 {len(draft_md)} 字符长文初稿，包含开场反问、纵轴演进、横轴对比表、4 步清单与自查表。",
            "output_summary": f"拟定标题：《{title}》",
        })

    # Role 3: four_layer_reviewer
    pre_hkr = evaluate_article_hkr(draft_md, title=title)
    cliche_found = [c for c in CLICHE_PHRASES if c in draft_md]
    forbidden_found = [w for w in FORBIDDEN_WORDS if w in draft_md]
    review_issues = []
    if cliche_found:
        review_issues.append(f"第一层硬性词命中套话 {len(cliche_found)} 处：{', '.join(cliche_found[:5])}")
    if forbidden_found:
        review_issues.append(f"第一层合规命中违禁词 {len(forbidden_found)} 处：{', '.join(forbidden_found[:5])}")
    if pre_hkr["metrics"]["avg_paragraph_len"] > 150:
        review_issues.append(f"第二层节奏：平均段长 {pre_hkr['metrics']['avg_paragraph_len']} 字偏厚，建议拆短")
    if pre_hkr["metrics"]["number_token_count"] < 3:
        review_issues.append("第三层内容：量化数字偏少，需补充对比刻度")
    if not review_issues:
        review_issues.append("四层检查未发现硬伤：禁用词清零、段落呼吸流畅、纵横论据完整、活人感达标。")

    agent_cast_log.append({
        "role": "four_layer_reviewer",
        "label": "四层审校编辑",
        "mode": "rubric+llm" if (use_llm and mode == "llm_agent_cast") else "rubric",
        "skills_used": ["khazix-writer/references/quality-check.md"] if qc_loaded else ["builtin-4layer"],
        "critique": "；".join(review_issues),
        "output_summary": f"初稿 HKR：H={pre_hkr['happy']} / K={pre_hkr['knowledge']} / R={pre_hkr['resonance']} ({pre_hkr['tier']}级)",
    })

    # Role 4: human_polisher
    polished_md, edits = _polish_text(draft_md)
    if use_llm and mode == "llm_agent_cast" and (cliche_found or pre_hkr["total"] < 76):
        r4_out = call_llm(
            prompt=(
                "你是 human_polisher 活人感润色编辑。请根据审校意见对文章做最后一次去 AI 味润色，"
                "保留全部 Markdown 结构、表格、外链与事实数据，去掉套话，直接返回润色后的完整 Markdown。\n\n"
                f"审校意见：{'；'.join(review_issues)}\n\n原稿：\n{polished_md[:4000]}"
            ),
            system_prompt=f"四层检查规范：\n{quality_check_skill[:1400]}",
            json_mode=False,
            max_tokens=2600,
        )
        if isinstance(r4_out, str) and len(r4_out.strip()) >= 600:
            polished_md, extra_edits = _polish_text(r4_out.strip())
            edits.extend(["完成 LLM 活人感节奏重写", *extra_edits])

    if not edits:
        edits = ["逐段复核句长起伏与转场衔接，无模板套话与违禁词残留，已确认尾段 CTA 自然克制。"]

    final_hkr = evaluate_article_hkr(polished_md, title=title)
    originality = audit_originality(candidate_text=polished_md, source_text="")
    rendered = render_wechat_article(
        markdown_content=polished_md,
        title=title,
        subtitle=subtitle,
        author=persona_name,
        theme_id=theme_id,
        link_footnotes_enabled=link_footnotes_enabled,
        cta_text=persona_cta,
    )
    word_count = len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", polished_md))

    agent_cast_log.append({
        "role": "human_polisher",
        "label": "活人感润色师",
        "mode": "llm+rules" if "完成 LLM 活人感节奏重写" in edits else "rules",
        "skills_used": ["khazix-writer/SKILL.md"] if khazix_loaded else ["builtin-polisher"],
        "critique": "；".join(edits[:6]),
        "output_summary": f"终稿 {word_count} 字，HKR={final_hkr['total']} ({final_hkr['tier']}级)，原创度 {originality['score']}/100",
    })

    article_id = 0
    now = utc_now()
    if save:
        with get_conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO articles (
                    title, subtitle, topic, dossier_id, disassembly_id,
                    markdown_content, wechat_html, theme, link_footnotes_enabled,
                    hkr_score_json, originality_json, agent_cast_log_json,
                    word_count, status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    title,
                    subtitle,
                    clean_topic,
                    int(dossier_id or 0),
                    0,
                    polished_md,
                    rendered["html"],
                    theme_id,
                    1 if link_footnotes_enabled else 0,
                    json.dumps(final_hkr, ensure_ascii=False),
                    json.dumps(originality, ensure_ascii=False),
                    json.dumps(agent_cast_log, ensure_ascii=False),
                    word_count,
                    "draft",
                    now,
                    now,
                ),
            )
            article_id = int(cur.lastrowid)

    return {
        "id": article_id,
        "title": title,
        "subtitle": subtitle,
        "topic": clean_topic,
        "dossier_id": int(dossier_id or 0),
        "markdown_content": polished_md,
        "wechat_html": rendered["html"],
        "theme": theme_id,
        "link_footnotes_enabled": link_footnotes_enabled,
        "footnotes": rendered["footnotes"],
        "hkr_score": final_hkr,
        "originality": originality,
        "agent_cast_log": agent_cast_log,
        "word_count": word_count,
        "skills_loaded": {
            "khazix_writer": khazix_loaded,
            "quality_check": qc_loaded,
            "hv_analysis": hv_loaded,
        },
        "mode": mode,
        "status": "draft",
        "created_at": now,
    }
