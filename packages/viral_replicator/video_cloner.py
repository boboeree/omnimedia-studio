"""「借骨换肉」 Video Cloner — preserves exact shot count, per-shot duration cadence, and
hook tension formula from a video disassembly while swapping in fresh dossier facts + persona.
Creates a ready-to-render video_projects draft row for video_engine.
"""

from __future__ import annotations

import json
import re
from typing import Any

from packages.core.config import DEFAULT_PERSONA
from packages.core.database import get_conn, get_setting, row_to_dict, utc_now
from packages.core.llm_router import call_llm
from packages.viral_replicator.originality_auditor import audit_originality


def _load_persona(override: dict[str, Any] | None = None) -> dict[str, str]:
    p = {
        "name": get_setting("persona_name", str(DEFAULT_PERSONA.get("name", "声浪主理人"))) or str(DEFAULT_PERSONA.get("name", "声浪主理人")),
        "tone": get_setting("persona_tone", str(DEFAULT_PERSONA.get("tone", "犀利直白、接地气、讲事实"))) or "犀利直白、接地气、讲事实",
        "cta": get_setting("persona_signature_cta", str(DEFAULT_PERSONA.get("signature_cta", "评论区聊聊你的真实踩坑"))) or "评论区聊聊你的真实踩坑",
    }
    if override:
        for k in ("name", "tone", "cta"):
            if override.get(k):
                p[k] = str(override[k])
    return p


def _safe_short_title(text: str) -> str:
    """WeChat Channels compliant 6–16 char short title without forbidden punctuation."""
    cleaned = re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", text or "")
    if len(cleaned) < 6:
        cleaned = (cleaned + "干货深度拆解")[:12]
    return cleaned[:16]


def _default_scene_line(role: str, topic: str, fact: str, persona_name: str, target_chars: int) -> str:
    short_fact = (fact or f"围绕「{topic}」把核心变量拆清楚").replace("\n", " ").strip()[:80]
    if "钩子" in role:
        line = f"先别急着跟风「{topic}」，大多数人第一步就踩反了！"
    elif "痛点" in role:
        line = f"你是不是也发现，关于「{topic}」，看了十篇攻略还是落不了地？核心卡点就在这里：{short_fact}。"
    elif "论据" in role:
        line = f"拿最新实证来看，{short_fact}。把变量摊开对比，高低立判。"
    elif "反转" in role:
        line = f"但真正拉开差距的地方恰恰相反——工具只是杠杆，判断与复盘才是「{topic}」的护城河。"
    else:
        line = f"我是{persona_name}，点赞收藏这条框架，评论区告诉我你在「{topic}」里最卡哪一步。"
    return line[: max(18, int(target_chars * 1.4))]


def _build_scenes_heuristic(
    shots: list[dict[str, Any]],
    topic: str,
    evidence: list[dict[str, Any]],
    persona: dict[str, str],
) -> list[dict[str, Any]]:
    scenes: list[dict[str, Any]] = []
    ev_pool = [str(e.get("fact") or e.get("title") or "").strip() for e in evidence if e]
    for idx, sh in enumerate(shots):
        dur = max(1.5, round(float(sh.get("duration_sec") or 3.5), 2))
        role = str(sh.get("narrative_role") or "核心论据")
        target_chars = max(12, int(round(dur * 3.8)))
        fact = ev_pool[idx % len(ev_pool)] if ev_pool else ""
        narration = _default_scene_line(role, topic, fact, persona["name"], target_chars)
        visual_hint = f"{role}｜主题视觉卡：{topic[:14]}（保持与原片 {dur:.1f}s 节奏同频）"
        scenes.append({
            "scene_no": idx + 1,
            "role": role,
            "duration_sec": dur,
            "heading": role,
            "narration": narration,
            "text": narration,
            "visual_prompt": visual_hint,
            "card_points": [narration[:28], (fact[:28] if fact else f"关键锚点：{topic[:16]}")],
            "asset_id": 0,
            "broll_path": "",
        })
    return scenes


def clone_video_from_disassembly(
    disassembly_id: int,
    dossier_id: int = 0,
    topic: str = "",
    target_platform: str = "douyin",
    aspect_ratio: str = "",
    voice_id: str = "zh-CN-YunxiNeural",
    subtitle_style: str = "douyin_pop",
    bgm_style: str = "tech_pulse",
    persona_override: dict[str, Any] | None = None,
    use_llm: bool = True,
) -> dict[str, Any]:
    """Clone a video disassembly's shot cadence into a new video_projects draft row."""
    with get_conn() as conn:
        d_row = conn.execute("SELECT * FROM viral_disassemblies WHERE id = ?", (int(disassembly_id),)).fetchone()
        if not d_row:
            raise ValueError(f"viral_disassemblies #{disassembly_id} not found")
        disasm = row_to_dict(d_row)

        dossier: dict[str, Any] = {}
        if dossier_id:
            dos_row = conn.execute("SELECT * FROM topic_dossiers WHERE id = ?", (int(dossier_id),)).fetchone()
            if dos_row:
                dossier = row_to_dict(dos_row)

    shots = disasm.get("shots") or []
    if not shots:
        # Synthesize default 4-beat cadence if cloning from an article disassembly
        shots = [
            {"shot_no": 1, "duration_sec": 3.0, "narrative_role": "黄金3s钩子", "transcript_text": ""},
            {"shot_no": 2, "duration_sec": 5.5, "narrative_role": "痛点递进", "transcript_text": ""},
            {"shot_no": 3, "duration_sec": 6.5, "narrative_role": "核心论据", "transcript_text": ""},
            {"shot_no": 4, "duration_sec": 4.0, "narrative_role": "互动CTA", "transcript_text": ""},
        ]

    pacing = disasm.get("pacing_dna") or {}
    final_topic = (topic or str(dossier.get("topic") or "") or str(disasm.get("title") or "新热点主题")).strip()
    evidence = dossier.get("evidence_items") or []
    persona = _load_persona(persona_override)

    final_aspect = aspect_ratio or (
        "16:9" if target_platform == "bilibili" else ("3:4" if target_platform == "wechat_channels" else str(pacing.get("aspect_ratio") or "9:16"))
    )

    scenes = _build_scenes_heuristic(shots, final_topic, evidence, persona)
    title = f"{final_topic}：{len(shots)} 镜拆解实操"[:36]
    description = (
        f"基于爆款节奏骨架（{disasm.get('hook_formula') or '多镜递进'}）全新原创脚本，聚焦「{final_topic}」。\n"
        f"{persona['cta']} #{final_topic[:8]} #干货拆解 #效率方法论 #行业观察"
    )
    tags = [final_topic[:10], "干货拆解", "效率方法论", "行业观察"]

    if use_llm:
        ev_text = "\n".join(f"- {e.get('title', '')}: {str(e.get('fact', ''))[:100]}" for e in evidence[:6]) or f"围绕「{final_topic}」展开原创案例与数据"
        shot_spec = "\n".join(
            f"镜头{i+1}: 角色={s['narrative_role']}, 时长={s['duration_sec']}s, 建议字数≈{int(round(float(s['duration_sec']) * 3.8))}"
            for i, s in enumerate(shots)
        )
        prompt = (
            "你正在执行「借骨换肉」视频脚本重构：必须严格保留镜头数量、每镜时长节奏与钩子张力公式，"
            "彻底替换掉原片话题与措辞，只使用新话题与证据库内容。\n"
            f"人设：{persona['name']}（风格：{persona['tone']}）\n"
            f"新主题：{final_topic}\n原钩子公式：{disasm.get('hook_formula', '')}\n"
            f"镜号与时长骨架：\n{shot_spec}\n\n新事实证据：\n{ev_text}\n\n"
            "严格返回 JSON 对象：{title, description, tags(数组), scenes([{scene_no, role, duration_sec, heading, narration, visual_prompt, card_points}])}"
        )
        llm_res = call_llm(
            prompt=prompt,
            system_prompt="你是爆款短视频总编导，擅长借骨换肉原创改写，严禁抄袭原句，仅输出合法 JSON。",
            json_mode=True,
            max_tokens=1800,
        )
        if isinstance(llm_res, dict) and isinstance(llm_res.get("scenes"), list) and len(llm_res["scenes"]) == len(shots):
            title = str(llm_res.get("title") or title)[:40]
            description = str(llm_res.get("description") or description)
            if isinstance(llm_res.get("tags"), list) and llm_res["tags"]:
                tags = [str(t) for t in llm_res["tags"][:8]]
            merged_scenes: list[dict[str, Any]] = []
            for idx, (orig_sh, new_sc) in enumerate(zip(shots, llm_res["scenes"])):
                dur = max(1.5, round(float(orig_sh.get("duration_sec") or 3.5), 2))
                nar = str(new_sc.get("narration") or scenes[idx]["narration"]).strip()
                merged_scenes.append({
                    "scene_no": idx + 1,
                    "role": str(orig_sh.get("narrative_role") or new_sc.get("role") or "核心论据"),
                    "duration_sec": dur,
                    "heading": str(new_sc.get("heading") or orig_sh.get("narrative_role") or f"镜头 {idx+1}"),
                    "narration": nar,
                    "text": nar,
                    "visual_prompt": str(new_sc.get("visual_prompt") or scenes[idx]["visual_prompt"]),
                    "card_points": list(new_sc.get("card_points") or scenes[idx]["card_points"])[:3],
                    "asset_id": 0,
                    "broll_path": "",
                })
            scenes = merged_scenes

    # Build cumulative chapters (00:00 start for Bilibili compliance)
    chapters: list[dict[str, Any]] = []
    cursor = 0.0
    for sc in scenes:
        mm = int(cursor) // 60
        ss = int(cursor) % 60
        chapters.append({"time": f"{mm:02d}:{ss:02d}", "title": sc["heading"]})
        cursor += float(sc["duration_sec"])
    total_dur = round(cursor, 2)

    source_transcript = " ".join(str(s.get("transcript_text") or "") for s in shots)
    cand_transcript = " ".join(str(s.get("narration") or "") for s in scenes)
    originality = audit_originality(candidate_text=cand_transcript, source_text=source_transcript)
    short_title = _safe_short_title(title)

    now = utc_now()
    with get_conn() as conn:
        cur = conn.execute(
            """
            INSERT INTO video_projects (
                title, topic, article_id, dossier_id, disassembly_id,
                aspect_ratio, target_platform, voice_id, subtitle_style, bgm_style,
                ken_burns, show_chapters, scenes_json, chapters_json, tags_json,
                short_title, description, duration_sec, originality_json, status,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                final_topic,
                0,
                int(dossier_id or 0),
                int(disassembly_id),
                final_aspect,
                target_platform,
                voice_id,
                subtitle_style,
                bgm_style,
                1,
                1 if target_platform == "bilibili" else 0,
                json.dumps(scenes, ensure_ascii=False),
                json.dumps(chapters, ensure_ascii=False),
                json.dumps(tags, ensure_ascii=False),
                short_title,
                description,
                total_dur,
                json.dumps(originality, ensure_ascii=False),
                "draft",
                now,
                now,
            ),
        )
        project_id = int(cur.lastrowid)

    return {
        "id": project_id,
        "title": title,
        "short_title": short_title,
        "topic": final_topic,
        "dossier_id": int(dossier_id or 0),
        "disassembly_id": int(disassembly_id),
        "aspect_ratio": final_aspect,
        "target_platform": target_platform,
        "voice_id": voice_id,
        "subtitle_style": subtitle_style,
        "bgm_style": bgm_style,
        "scenes": scenes,
        "chapters": chapters,
        "tags": tags,
        "description": description,
        "duration_sec": total_dur,
        "originality": originality,
        "status": "draft",
        "created_at": now,
    }
