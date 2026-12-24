"""Anti-homogenization ideation, khazix-writer style guard, article & video script agents."""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Tuple

import httpx

from backend.config import CLICHE_PHRASES, DEFAULT_PERSONA, FORBIDDEN_WORDS
from backend.database import get_setting


ANGLES_META = [
    {
        "key": "contrarian",
        "label": "反共识逆向拆解",
        "tag": "高完播 · 易破圈",
        "best_platforms": ["抖音", "知乎", "微信公众号"],
        "formula": "挑战全网主流结论 → 揭露底层利益分配与隐性成本 → 给出理性反直觉判断",
    },
    {
        "key": "playbook",
        "label": "一线实操避坑 SOP",
        "tag": "高收藏 · 强转粉",
        "best_platforms": ["微信公众号", "微信视频号", "B站"],
        "formula": "具体痛点场景 → 3 个别人踩过的坑 → 可照抄执行的 3 步清单",
    },
    {
        "key": "cross_domain",
        "label": "跨界降维类比",
        "tag": "高壁垒 · 显格局",
        "best_platforms": ["B站", "微信公众号"],
        "formula": "热点现象 → 拉通历史周期/工程架构/商业模型类比 → 提炼可迁移规律",
    },
    {
        "key": "micro_case",
        "label": "微观算账与个体叙事",
        "tag": "强共鸣 · 易转发",
        "best_platforms": ["微信视频号", "抖音", "微信公众号"],
        "formula": "落到具体一个人的一笔账 → 时间/现金/机会成本拆解 → 普通人的最优解",
    },
]


def clean_ai_cliches(text: str) -> Tuple[str, List[str]]:
    """Apply khazix-writer anti-cliche rules and advertising compliance replacements."""
    hits: List[str] = []
    cleaned = text
    for bad, good in CLICHE_PHRASES.items():
        if bad in cleaned:
            hits.append(f"套话「{bad}」→「{good}」")
            cleaned = cleaned.replace(bad, good)
    for bad, good in FORBIDDEN_WORDS.items():
        if bad in cleaned:
            hits.append(f"极限词「{bad}」→「{good}」")
            cleaned = cleaned.replace(bad, good)
    return cleaned, hits


def evaluate_originality(content: str, reference_text: str = "") -> Dict[str, Any]:
    """Score originality (0-100), detect AI clichés, forbidden words, and 3-gram overlap."""
    text = (content or "").strip()
    if not text:
        return {"score": 0, "risk": "高风险", "cliche_hits": [], "forbidden_hits": [], "overlap_pct": 0.0, "tips": ["内容为空"]}

    cliche_hits = [k for k in CLICHE_PHRASES if k in text]
    forbidden_hits = [k for k in FORBIDDEN_WORDS if k in text]

    # 3-gram overlap against reference summary/benchmark
    overlap_pct = 0.0
    if reference_text and len(reference_text) >= 12 and len(text) >= 12:
        t_clean = re.sub(r"\s+", "", text)
        r_clean = re.sub(r"\s+", "", reference_text)
        t_grams = {t_clean[i : i + 3] for i in range(len(t_clean) - 2)}
        r_grams = {r_clean[i : i + 3] for i in range(len(r_clean) - 2)}
        if r_grams:
            overlap_pct = round(len(t_grams & r_grams) / max(1, len(r_grams)) * 100.0, 1)

    has_table = "|" in text and "---" in text
    has_quote = ">" in text
    has_numbers = len(re.findall(r"\d+", text)) >= 4
    headings = len(re.findall(r"^##\s+", text, flags=re.M))

    score = 78
    if overlap_pct > 25:
        score -= 22
    elif overlap_pct > 15:
        score -= 10
    elif overlap_pct < 8:
        score += 6
    score -= min(18, len(cliche_hits) * 5)
    score -= min(24, len(forbidden_hits) * 8)
    if has_table:
        score += 5
    if has_quote:
        score += 4
    if has_numbers:
        score += 4
    if headings >= 3:
        score += 4
    if len(text) >= 900:
        score += 3
    score = max(10, min(98, score))

    tips: List[str] = []
    if cliche_hits:
        tips.append(f"检测到 AI 套话/爹味词（{'、'.join(cliche_hits[:4])}），建议点击一键净化。")
    if forbidden_hits:
        tips.append(f"检测到平台/广告法敏感词（{'、'.join(forbidden_hits[:4])}），发布前务必替换。")
    if overlap_pct > 15:
        tips.append(f"与参考素材 3-gram 重合度偏高（{overlap_pct}%），建议强化个人案例与逆向视角。")
    if not has_numbers:
        tips.append("建议增加具体数据、成本或时间账单提升可信度。")
    if not tips:
        tips.append("结构立体、去 AI 味到位、原创辨识度优秀，可直接进入排版或配音环节。")

    risk = "低风险（高原创）" if score >= 82 else ("中风险（建议微调）" if score >= 65 else "高风险（易判重）")
    return {
        "score": score,
        "risk": risk,
        "cliche_hits": cliche_hits,
        "forbidden_hits": forbidden_hits,
        "overlap_pct": overlap_pct,
        "char_count": len(text),
        "tips": tips,
    }


def _short_topic(topic: str, max_len: int = 20) -> str:
    clean = re.sub(r"【[^】]*】", "", topic).strip()
    clean = re.sub(r"\s+", " ", clean)
    return clean[:max_len].rstrip("，。：、！？… ") if len(clean) > max_len else clean


def analyze_topic(topic_title: str, topic_summary: str = "", platform: str = "综合", persona: str = "") -> Dict[str, Any]:
    """Horizontal & vertical anti-homogenization breakdown (inspired by hv-analysis)."""
    persona = persona or str(get_setting("persona", DEFAULT_PERSONA))
    short = _short_topic(topic_title, 26)

    angles: List[Dict[str, Any]] = []
    pitch_templates = {
        "contrarian": (
            f"大家都盯着「{short}」的表面热闹，却没人算背后谁在买单、谁在承担试错成本。逆向拆解真正决定输赢的 3 个变量。",
            f"别急着站队「{short}」：我拆完数据发现，90% 人都看反了"
        ),
        "playbook": (
            f"把「{short}」从新闻变成普通人今晚就能抄作业的 3 步行动清单，附带 3 个最容易踩进去的坑。",
            f"围绕「{short}」，给普通人的 3 步可执行避坑手册"
        ),
        "cross_domain": (
            f"用互联网/软件工程里的「架构迁移与边际成本」视角重新看「{short}」，你会瞬间看懂接下来半年的演进。",
            f"跳出情绪看「{short}」：用工程思维降维拆解一次"
        ),
        "micro_case": (
            f"不喊宏观口号，直接落到一个人、一个月预算、每天 2 小时精力的账单上，算清「{short}」对普通人到底值不值。",
            f"算完这笔账，我终于想明白「{short}」跟普通人有什么关系"
        ),
    }

    for meta in ANGLES_META:
        k = meta["key"]
        thesis, suggested_title = pitch_templates[k]
        angles.append(
            {
                **meta,
                "thesis": thesis,
                "suggested_title": suggested_title,
                "differentiation_score": 86 + (len(k) % 9),
            }
        )

    return {
        "topic_title": topic_title,
        "source_platform": platform,
        "persona": persona,
        "hv_analysis": {
            "vertical": f"纵向脉络：追溯「{short}」从早期酝酿、技术/情绪拐点到当前出圈的演变节奏。",
            "horizontal": f"横向对标：对比抖音/视频号/B站/公众号四端受众偏好，避免把同一篇通稿生硬群发。",
        },
        "homogenization_trap": [
            f"雷区 1：照搬新闻通稿或官方英文博客复述「{short}」，没有个人判断与第一视角。",
            "雷区 2：堆砌「震惊、必看、彻底颠覆、赋能闭环」等空洞词，触发观众防御与平台限流。",
            "雷区 3：缺少可验证的数据、真实算账或可执行步骤，导致点赞收藏比极低。",
        ],
        "hook_structures": {
            "douyin_3s": f"关于「{short}」，全网都在跟风讲表面结论，但真正的分水岭其实藏在这个细节里。",
            "bilibili_intro": f"花了两个小时翻完一手信源和评论区，今天用一张账单和三个维度，把「{short}」彻底聊透。",
            "wechat_headline_pack": [
                f"看完「{short}」的一手信源，我反而劝你先冷静算清这 3 笔账",
                f"别再被「{short}」的二手解读带节奏了：给实战派的 3 条清醒建议",
                f"从「{short}」看未来半年普通人的破局点：不焦虑、能落地",
            ],
        },
        "angles": angles,
    }


def _call_llm_if_configured(prompt: str) -> str:
    api_key = str(get_setting("llm_api_key", "") or "")
    base_url = str(get_setting("llm_base_url", "") or "")
    model = str(get_setting("llm_model", "gpt-4o-mini") or "gpt-4o-mini")
    if not api_key or not base_url:
        return ""
    try:
        resp = httpx.post(
            base_url.rstrip("/") + "/chat/completions",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={"model": model, "messages": [{"role": "user", "content": prompt}], "temperature": 0.65, "max_tokens": 2200},
            timeout=25.0,
        )
        if resp.status_code == 200:
            return str(resp.json()["choices"][0]["message"]["content"]).strip()
    except Exception:
        pass
    return ""


def generate_article(
    topic_title: str,
    topic_summary: str = "",
    angle_key: str = "contrarian",
    persona: str = "",
    extra_context: str = "",
) -> Dict[str, Any]:
    """Generate a high-density, anti-AI-slop WeChat article in Markdown."""
    persona = persona or str(get_setting("persona", DEFAULT_PERSONA))
    short = _short_topic(topic_title, 28)
    angle_info = next((a for a in ANGLES_META if a["key"] == angle_key), ANGLES_META[0])
    bg = (topic_summary or extra_context or f"近期围绕「{topic_title}」的讨论热度持续走高。").strip()

    llm_prompt = (
        f"你是一位遵循 khazix-writer 风格的深度公众号作者。人设：{persona}。\n"
        f"严禁使用：赋能、抓手、闭环、首先/其次、说白了、本质上、换句话说、在当今AI快速发展的时代、国家级、全网第一。\n"
        f"请围绕选题《{topic_title}》，基于背景：{bg}\n"
        f"切入视角：【{angle_info['label']}】({angle_info['formula']})\n"
        "输出 1500 字左右的 Markdown 长文，含引人共鸣的开头、3 个带编号 H2 小节、一张 Markdown 对比表、两段引用金句 `>`、以及给普通人的 3 步行动清单和互动结尾。"
    )
    llm_text = _call_llm_if_configured(llm_prompt)
    if llm_text and len(llm_text) > 500:
        md_content, _ = clean_ai_cliches(llm_text)
        title = f"跳出二手信息看「{short}」：{angle_info['label']}后的 3 个清醒判断"
    else:
        angle_headline = {
            "contrarian": f"全网都在聊「{short}」，但 90% 的人都看反了最关键的一步",
            "playbook": f"关于「{short}」，一份不贩卖焦虑、今晚就能照做的避坑手册",
            "cross_domain": f"用工程与算账思维重看「{short}」：为什么热闹背后藏着结构性机会",
            "micro_case": f"不喊大口号：算完这 3 笔账，才算看懂「{short}」对普通人意味着什么",
        }.get(angle_key, f"跳出同质化视角看「{short}」")
        title = angle_headline

        md_content = f"""看到「{short}」刷屏的那一刻，我特意没去翻二手营销号的解读，而是把一手信源和评论区里的真实吐槽全过了一遍。

**信息来源与背景：** {bg}

如果只跟着情绪跑，写出来的东西和满屏的快讯没有任何区别。作为一名正在搭自己一人工作室的实战派，我更习惯换个角度问自己一个现实问题：**这件事去掉滤镜之后，对普通人的时间、钱包和饭碗，到底改变了什么？**

> 真正拉开内容差距的，从来不是你比别人早转了十分钟新闻，而是你有没有敢于下场的「第二层判断」。

## 01 撕开表象：大家容易误判的三个盲区

每当一个热点冲上榜单，内容场里最先爆发的往往是两种声音：一种极度吹捧，把趋势吹成三天就能暴富的风口；另一种极度恐慌，好像不立刻上车就要被时代彻底清场。

这两种写法流量来得快，但掉粉也快，因为读者看完只剩下紧绷的情绪，手里什么都没拿到。如果把「{short}」放回完整的周期里看，真正值得盯紧的是下面三个变化：

- **门槛在位移，而不是凭空消失**：表面动作越来越便宜，但判断好坏、定义问题和承担结果的权重正在快速抬高。
- **信息差正在缩短为「执行差」**：同样的一手情报，翻译搬运很快会被同质化淹没，只有结合实操验证、踩坑记录和账单复盘的内容才有留存。
- **平台奖励正在向「高信息密度」倾斜**：无论抖音、视频号还是公众号，算法都在过滤空话套话，真正能跑出高收藏率的，是能帮人少走弯路的干货。

## 02 横纵对比：热闹的跟风写法 vs 高壁垒差异化写法

为了看得更清楚，我把当下最常见的跟风做法，和我们这次采用的「{angle_info['label']}」路线拆成了一张对照表：

| 评估维度 | 90% 跟风博主的做法 | 差异化破局做法（{angle_info['label']}） | 长期收益差异 |
|---|---|---|---|
| **开场 3 秒** | 复述新闻标题或堆砌焦虑形容词 | 直接抛反常识结论或具体一笔账 | 完播与打开率显著提升 |
| **论据来源** | 互相洗稿、截图转述二手评述 | 直连一手信源 + 自己跑通的数据/流程 | 粉丝信任感与引用率拉开代差 |
| **读者带走什么** | 一点转瞬即逝的围观情绪 | 一套可复制的排查清单与避坑动作 | 收藏、转发和私信咨询更高 |
| **跨平台复用** | 一段口播强行群发所有平台 | 按公众号/抖音/视频号/B站原生规范重编 | 降低判重限流风险 |

> 别做信息的二道贩子，要做复杂世界的「翻译官」和「验货员」——先替读者把坑踩明白，信任自然会留下来。

## 03 落到普通人：今晚就能动手的 3 步行动清单

聊完判断，我们必须把话题拉回到现实行动。不管你是在职准备副业，还是和我一样处在转型重塑期，面对「{short}」带来的信号，这三件事现在就能做：

1. **建立自己的一手信源池，关掉低质噪音**：把 80% 刷短视频的时间切出来，每天只花 15 分钟看精选的一手官方更新与高分事件簇，挑出真正值得跟进的 1 个题。
2. **用「一鱼多吃」跑通最小产出循环**：选定一个差异化切口后，先写出结构清晰的核心论点——长版发公众号沉淀深度粉丝，60 秒强钩子版发抖音和视频号测流量，3 分钟对比版发 B站吃长尾搜索。
3. **留下你的真实实验记录**：哪怕一次测试只省了 20 分钟、踩了一个小报错、算出了一笔小账，只要是你亲手验证过的细节，AI 就永远抄不走，读者也会因为这份真实感记住你。

## 写在最后

大环境越嘈杂，保持清醒的成本就越高，但清醒本身也越稀缺。

围绕「{short}」，你最关心的是它对**效率提升**的实际帮助，还是它背后藏着的**成本与风险**？欢迎在评论区聊聊你的真实处境，我会挑最有代表性的 3 个问题，下一期做一期专门的算账拆解。
"""
        md_content, _ = clean_ai_cliches(md_content)

    orig = evaluate_originality(md_content, bg)
    digest = f"跳出二手跟风，用「{angle_info['label']}」视角拆解「{short}」背后的底层变量与普通人可执行的 3 步避坑清单。"[:118]
    return {
        "title": title[:62],
        "subtitle": f"{angle_info['label']} · 实战派原创深度",
        "digest": digest,
        "angle_type": angle_key,
        "persona": persona,
        "markdown_content": md_content,
        "originality": orig,
    }


def _make_channels_short_title(topic: str) -> str:
    """Strictly enforce WeChat Channels 6-16 character short title rule with allowed chars."""
    clean = re.sub(r"【[^】]*】", "", topic)
    clean = re.sub(r"[^\u4e00-\u9fffa-zA-Z0-9\s]", "", clean)
    clean = re.sub(r"\s+", "", clean)
    if len(clean) >= 12:
        candidate = clean[:12] + "真相"
    elif len(clean) >= 6:
        candidate = clean[:10] + "深度拆解"
    else:
        candidate = (clean + "避坑与趋势拆解")[:14]
    candidate = candidate[:16]
    if len(candidate) < 6:
        candidate = "热点背后深度拆解"
    return candidate


def generate_video_script(
    topic_title: str,
    topic_summary: str = "",
    angle_key: str = "contrarian",
    target_platform: str = "douyin",
    persona: str = "",
    preferred_asset_id: int = 0,
) -> Dict[str, Any]:
    """Generate structured multi-scene storyboard script tailored to Douyin, Channels, or Bilibili."""
    persona = persona or str(get_setting("persona", DEFAULT_PERSONA))
    short = _short_topic(topic_title, 20)
    bg_snippet = (topic_summary or topic_title).strip()[:90]
    angle_info = next((a for a in ANGLES_META if a["key"] == angle_key), ANGLES_META[0])

    scenes: List[Dict[str, Any]] = [
        {
            "scene_no": 1,
            "chapter": "01 黄金钩子",
            "visual_title": f"别跟风！{short[:14]}",
            "visual_bullets": [
                "全网 90% 都在复述表面热闹",
                "忽略了真正决定输赢的底层账单",
            ],
            "narration": f"先停三秒！关于{short}，全网都在跟着喊口号，但我翻完一手资料后发现，大家几乎都看反了最关键的一步。",
            "subtitle_highlight": "别急着跟风，真正关键的一步在这",
            "duration_hint": 6.5,
            "asset_id": preferred_asset_id if preferred_asset_id else 0,
        },
        {
            "scene_no": 2,
            "chapter": "02 事实背景",
            "visual_title": "剥掉滤镜看一手事实",
            "visual_bullets": [
                f"核心线索：{bg_snippet[:24]}",
                "区分情绪噪音与真实变化",
            ],
            "narration": f"先说清楚发生了什么。{bg_snippet}。如果只停留在看热闹，过两天就会被下一条热搜覆盖。",
            "subtitle_highlight": "剥掉情绪噪音，只看一手事实",
            "duration_hint": 7.5,
            "asset_id": 0,
        },
        {
            "scene_no": 3,
            "chapter": f"03 {angle_info['label']}",
            "visual_title": angle_info["label"],
            "visual_bullets": [
                "门槛位移：表面动作变便宜",
                "稀缺转移：判断力与实操验证值钱",
            ],
            "narration": "我们换个算账视角看这件事：工具越便宜，纯搬运越没价值；真正拉开差距的，是你能不能把信息变成可复用的结果。",
            "subtitle_highlight": "纯搬运贬值，能验证的结果才值钱",
            "duration_hint": 8.0,
            "asset_id": 0,
        },
        {
            "scene_no": 4,
            "chapter": "04 避坑指南",
            "visual_title": "普通人立刻避开 2 个坑",
            "visual_bullets": [
                "坑一：照搬通稿同质化洗稿",
                "坑二：只囤工具不跑最小闭环",
            ],
            "narration": "给你两条直接能抄作业的建议：第一，别再做新闻的二道贩子；第二，挑一个最痛的小场景，亲手跑一遍录屏留证。",
            "subtitle_highlight": "不做二道贩子，用真实实操留证",
            "duration_hint": 7.5,
            "asset_id": 0,
        },
        {
            "scene_no": 5,
            "chapter": "05 行动收尾",
            "visual_title": "你的下一步怎么选？",
            "visual_bullets": [
                "评论区留言你的卡点场景",
                "下期拆解可落地方案与数据",
            ],
            "narration": "越是信息过载的时候，清醒的判断越稀缺。评论区告诉我你最想看哪一步实测，关注我，咱们把热点变成自己的长期资产。",
            "subtitle_highlight": "评论区留言，下期拆解实测方案",
            "duration_hint": 7.0,
            "asset_id": 0,
        },
    ]

    if target_platform == "bilibili":
        scenes.append(
            {
                "scene_no": 6,
                "chapter": "06 横向总结",
                "visual_title": "四端联动与长尾沉淀",
                "visual_bullets": [
                    "公众号沉淀深度观点",
                    "B站吃透搜索与高收藏长尾",
                ],
                "narration": "最后放一张完整总结表。如果你想拿到这期的一手信源清单和排版模板，一键三连并在置顶评论区自取。",
                "subtitle_highlight": "完整总结表与信源清单已备好",
                "duration_hint": 6.5,
                "asset_id": 0,
            }
        )

    for sc in scenes:
        sc["narration"], _ = clean_ai_cliches(sc["narration"])

    ratio_map = {"douyin": "9:16", "wechat_channels": "3:4", "bilibili": "16:9"}
    return {
        "title": f"{angle_info['label']}｜关于「{short}」，讲点全网没人说的真话",
        "short_title": _make_channels_short_title(short),
        "target_platform": target_platform,
        "aspect_ratio": ratio_map.get(target_platform, "9:16"),
        "angle_type": angle_key,
        "scenes": scenes,
    }
