"""Unified Skill Registry loading creator_skills, khazix industry skills, and dynamic custom SKILL.md skills."""

from __future__ import annotations

import json
import re
import time
from pathlib import Path
from typing import Any

from packages.core.config import INDUSTRY_DIR, SKILLS_DIR
from packages.core.events import publish_event

from .models import TOOL_CATEGORIES, SkillSpec
from .storage import (
    delete_custom_skill_row,
    ensure_agent_tables,
    get_custom_skill_row,
    list_custom_skill_rows,
    upsert_custom_skill_row,
)
from .tool_registry import get_tool_spec, invoke_tool_direct

CREATOR_SKILLS_DIR = INDUSTRY_DIR / "creator_skills"

# Default executable tool bindings for upstream methodology skills under industry/skills/
_INDUSTRY_SKILL_DEFAULTS: dict[str, dict[str, Any]] = {
    "khazix-writer": {
        "display_name": "卡兹克公众号活人感长文写作 (khazix-writer)",
        "category": "editorial_visuals",
        "tags": ["卡兹克文风", "公众号长文", "HKR质检", "去AI味"],
        "bound_tools": [
            "build_evidence_dossier",
            "write_deep_article",
            "evaluate_article_hkr",
            "audit_content_originality",
            "render_wechat_inline_html",
        ],
        "pipeline_steps": [
            {"step": 1, "tool": "build_evidence_dossier", "label": "构建主题事实与体验证据池", "args": {"topic": "$input.topic"}},
            {"step": 2, "tool": "write_deep_article", "label": "按卡兹克文风撰写深度长文", "args": {"topic": "$input.topic"}},
            {"step": 3, "tool": "evaluate_article_hkr", "label": "执行 HKR (爽感·知识·共鸣) 质检", "args": {}},
            {"step": 4, "tool": "render_wechat_inline_html", "label": "渲染微信公众号内联 HTML", "args": {}},
        ],
    },
    "hv-analysis": {
        "display_name": "横纵分析法深度行业调研 (hv-analysis)",
        "category": "research_replication",
        "tags": ["横纵分析法", "历史演进", "竞品图谱", "深度报告"],
        "bound_tools": [
            "rank_aihot_signals",
            "run_storm_topic_research",
            "build_evidence_dossier",
            "render_comparison_bar_chart",
            "write_deep_article",
        ],
        "pipeline_steps": [
            {"step": 1, "tool": "run_storm_topic_research", "label": "三视角纵横取证调研", "args": {"topic": "$input.topic"}},
            {"step": 2, "tool": "render_comparison_bar_chart", "label": "横轴竞品/路线量化对比图", "args": {"topic": "$input.topic"}},
            {"step": 3, "tool": "write_deep_article", "label": "输出纵横交汇深度研究报告", "args": {"topic": "$input.topic"}},
        ],
    },
    "agent-cast": {
        "display_name": "多角色编辑部协同审校剧场 (agent-cast)",
        "category": "editorial_visuals",
        "tags": ["多角色协同", "编辑部审校", "五端改写"],
        "bound_tools": [
            "build_evidence_dossier",
            "write_deep_article",
            "evaluate_article_hkr",
            "adapt_five_platform_copy",
            "validate_five_platform_compliance",
        ],
        "pipeline_steps": [
            {"step": 1, "tool": "build_evidence_dossier", "label": "选题策划与证据归档", "args": {"topic": "$input.topic"}},
            {"step": 2, "tool": "write_deep_article", "label": "四角色协同出稿与润色", "args": {"topic": "$input.topic"}},
            {"step": 3, "tool": "adapt_five_platform_copy", "label": "五端分发语态定制改写", "args": {"topic": "$input.topic"}},
            {"step": 4, "tool": "validate_five_platform_compliance", "label": "终审合规网关核验", "args": {"topic": "$input.topic"}},
        ],
    },
}


def _parse_yaml_frontmatter(raw_markdown: str) -> tuple[dict[str, Any], str]:
    """Parse YAML frontmatter and Markdown body from a SKILL.md document."""
    text = (raw_markdown or "").lstrip("\ufeff")
    if not text.startswith("---"):
        return {}, text.strip()

    match = re.match(r"^---\s*\r?\n(.*?)\r?\n---\s*(?:\r?\n|$)(.*)$", text, flags=re.DOTALL)
    if not match:
        return {}, text.strip()

    fm_text, body = match.group(1), match.group(2).strip()

    # Primary path: PyYAML safe_load when installed
    try:
        import yaml  # type: ignore

        parsed = yaml.safe_load(fm_text)
        if isinstance(parsed, dict):
            return parsed, body
    except Exception:
        pass

    # Resilient pure-Python fallback for simple key/value + multiline + list YAML frontmatter
    meta: dict[str, Any] = {}
    lines = fm_text.splitlines()
    idx = 0
    while idx < len(lines):
        line = lines[idx]
        if not line.strip() or line.lstrip().startswith("#"):
            idx += 1
            continue
        kv = re.match(r"^([A-Za-z0-9_-]+)\s*:\s*(.*)$", line)
        if not kv:
            idx += 1
            continue
        key, rest = kv.group(1), kv.group(2).strip()
        if rest in ("|", ">", "|-", ">-"):
            idx += 1
            block_lines: list[str] = []
            while idx < len(lines) and (lines[idx].startswith(("  ", "\t")) or not lines[idx].strip()):
                block_lines.append(lines[idx].strip())
                idx += 1
            meta[key] = "\n".join(ln for ln in block_lines if ln).strip()
            continue
        if rest == "":
            idx += 1
            items: list[Any] = []
            while idx < len(lines) and lines[idx].startswith(("  - ", "- ")):
                item_val = re.sub(r"^\s*-\s*", "", lines[idx]).strip().strip("\"'")
                items.append(item_val)
                idx += 1
            meta[key] = items
            continue
        meta[key] = rest.strip("\"'")
        idx += 1
    return meta, body


def _extract_first_h1(body_md: str, fallback: str) -> str:
    for line in (body_md or "").splitlines():
        s = line.strip()
        if s.startswith("# "):
            return s[2:].strip()
    return fallback


def _synthesize_default_pipeline(bound_tools: list[str]) -> list[dict[str, Any]]:
    """Build a deterministic sequential pipeline from ``bound_tools`` when explicit steps were omitted."""
    steps: list[dict[str, Any]] = []
    for idx, tname in enumerate(bound_tools, start=1):
        spec = get_tool_spec(tname)
        label = spec.display_name if spec else tname
        props = (spec.parameters_schema.get("properties") or {}) if spec else {}
        args: dict[str, Any] = {}
        if "topic" in props:
            args["topic"] = "$input.topic"
        elif "query_or_url" in props:
            args["query_or_url"] = "$input.topic"
        elif "query" in props:
            args["query"] = "$input.topic"
        elif "title" in props:
            args["title"] = "$input.topic"
        steps.append({"step": idx, "tool": tname, "label": label, "args": args})
    return steps


def _load_skill_from_file(skill_md_path: Path, source_type: str) -> SkillSpec | None:
    try:
        raw = skill_md_path.read_text(encoding="utf-8")
    except OSError:
        return None

    meta, body = _parse_yaml_frontmatter(raw)
    slug = str(meta.get("name") or skill_md_path.parent.name).strip()
    if not slug:
        return None

    ind_defaults = _INDUSTRY_SKILL_DEFAULTS.get(slug, {})
    display_name = str(
        meta.get("display_name")
        or ind_defaults.get("display_name")
        or _extract_first_h1(body, slug)
    ).strip()
    category = str(meta.get("category") or ind_defaults.get("category") or "editorial_visuals").strip()
    if category not in TOOL_CATEGORIES:
        category = "editorial_visuals"

    desc_raw = str(meta.get("description") or "").strip()
    # Keep first paragraph / compact description for card UI while full instructions live in instructions_md
    short_desc = re.sub(r"\s+", " ", desc_raw.splitlines()[0]).strip() if desc_raw else display_name

    raw_tools = meta.get("tools") or meta.get("bound_tools") or ind_defaults.get("bound_tools") or []
    bound_tools = [str(t).strip() for t in raw_tools if str(t).strip() and get_tool_spec(str(t).strip()) is not None]

    raw_pipeline = meta.get("pipeline") or meta.get("pipeline_steps") or ind_defaults.get("pipeline_steps") or []
    pipeline_steps: list[dict[str, Any]] = []
    if isinstance(raw_pipeline, list):
        for idx, item in enumerate(raw_pipeline, start=1):
            if isinstance(item, dict) and item.get("tool"):
                tname = str(item["tool"]).strip()
                if get_tool_spec(tname) is None:
                    continue
                pipeline_steps.append(
                    {
                        "step": int(item.get("step") or idx),
                        "tool": tname,
                        "label": str(item.get("label") or get_tool_spec(tname).display_name),  # type: ignore[union-attr]
                        "args": dict(item.get("args") or {}),
                    }
                )
    if not pipeline_steps and bound_tools:
        pipeline_steps = _synthesize_default_pipeline(bound_tools)

    raw_tags = meta.get("tags") or ind_defaults.get("tags") or []
    tags = [str(t).strip() for t in raw_tags if str(t).strip()] if isinstance(raw_tags, list) else []

    stat = skill_md_path.stat()
    mtime_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(stat.st_mtime))
    return SkillSpec(
        name=slug,
        display_name=display_name,
        category=category,
        description=short_desc,
        bound_tools=bound_tools,
        pipeline_steps=pipeline_steps,
        instructions_md=body or raw,
        source_type=source_type,
        file_path=str(skill_md_path),
        tags=tags,
        created_at=mtime_iso,
        updated_at=mtime_iso,
    )


def _row_to_skill_spec(row: dict[str, Any]) -> SkillSpec:
    raw_tools = row.get("bound_tools") if isinstance(row.get("bound_tools"), list) else []
    bound_tools = [str(t).strip() for t in raw_tools if str(t).strip() and get_tool_spec(str(t).strip()) is not None]
    raw_steps = row.get("pipeline_steps") if isinstance(row.get("pipeline_steps"), list) else []
    pipeline_steps = [s for s in raw_steps if isinstance(s, dict) and s.get("tool") and get_tool_spec(str(s["tool"]))]
    if not pipeline_steps and bound_tools:
        pipeline_steps = _synthesize_default_pipeline(bound_tools)
    tags = row.get("tags") if isinstance(row.get("tags"), list) else []
    cat = str(row.get("category") or "editorial_visuals")
    if cat not in TOOL_CATEGORIES:
        cat = "editorial_visuals"
    return SkillSpec(
        name=str(row["name"]),
        display_name=str(row.get("display_name") or row["name"]),
        category=cat,
        description=str(row.get("description") or ""),
        bound_tools=bound_tools,
        pipeline_steps=pipeline_steps,
        instructions_md=str(row.get("instructions_md") or ""),
        source_type="user_custom",
        file_path=f"sqlite://custom_skills/{row['name']}",
        tags=[str(t) for t in tags],
        created_at=str(row.get("created_at") or ""),
        updated_at=str(row.get("updated_at") or ""),
    )


def get_all_skill_specs() -> list[SkillSpec]:
    """Load all Creator built-in skills, Khazix industry skills, and SQLite user custom skills."""
    ensure_agent_tables()
    by_name: dict[str, SkillSpec] = {}

    # 1. Built-in executable Creator Skills (industry/creator_skills/*/SKILL.md)
    if CREATOR_SKILLS_DIR.is_dir():
        for md_path in sorted(CREATOR_SKILLS_DIR.glob("*/SKILL.md")):
            spec = _load_skill_from_file(md_path, source_type="creator_builtin")
            if spec is not None:
                by_name[spec.name] = spec

    # 2. Upstream Khazix methodology Skills (industry/skills/*/SKILL.md)
    if SKILLS_DIR.is_dir():
        for md_path in sorted(SKILLS_DIR.glob("*/SKILL.md")):
            spec = _load_skill_from_file(md_path, source_type="khazix_industry")
            if spec is not None and spec.name not in by_name:
                by_name[spec.name] = spec

    # 3. User-registered custom skills in SQLite
    for row in list_custom_skill_rows():
        spec = _row_to_skill_spec(row)
        by_name[spec.name] = spec

    return list(by_name.values())


def list_registered_skills(
    category: str | None = None,
    source_type: str | None = None,
    include_instructions: bool = False,
) -> list[dict[str, Any]]:
    """List all registered Skills with metadata, bound tools, and executable pipeline steps."""
    cat = str(category or "").strip().lower()
    src = str(source_type or "").strip().lower()
    out: list[dict[str, Any]] = []
    for spec in get_all_skill_specs():
        if cat and cat not in ("all", "*") and spec.category != cat:
            continue
        if src and src not in ("all", "*") and spec.source_type != src:
            continue
        out.append(spec.to_dict(include_instructions=include_instructions))
    return out


def get_skill_spec(skill_name: str) -> SkillSpec | None:
    clean = str(skill_name or "").strip()
    if not clean:
        return None
    for spec in get_all_skill_specs():
        if spec.name == clean:
            return spec
    return None


def get_skill_detail(skill_name: str) -> dict[str, Any] | None:
    """Return full detail (including Markdown SOP and bound tool definitions) for a Skill."""
    spec = get_skill_spec(skill_name)
    if spec is None:
        return None
    data = spec.to_dict(include_instructions=True)
    data["bound_tool_specs"] = [
        ts.to_dict(include_schema=True)
        for tname in spec.bound_tools
        if (ts := get_tool_spec(tname)) is not None
    ]
    return data


# ---------------------------------------------------------------------------
# Cross-Step Context State Chaining (shared by Traditional Pipelines & Agent Planner)
# ---------------------------------------------------------------------------


def update_pipeline_context(ctx: dict[str, Any], tool_name: str, result: Any) -> None:
    """Capture entity IDs, titles, Markdown, A/B titles, media paths, and deliverables from a finished tool step."""
    if not isinstance(result, dict):
        return

    if tool_name in ("run_storm_topic_research", "build_evidence_dossier"):
        did = result.get("dossier_id") or result.get("id")
        if did:
            ctx["dossier_id"] = int(did)
        if result.get("topic") and not ctx.get("topic"):
            ctx["topic"] = str(result["topic"])

    if tool_name in ("disassemble_viral_article", "disassemble_viral_video"):
        dis_id = result.get("id") or result.get("disassembly_id")
        if dis_id:
            ctx["disassembly_id"] = int(dis_id)

    if tool_name in ("write_deep_article", "rewrite_viral_clone"):
        if result.get("id"):
            ctx["article_id"] = int(result["id"])
        if result.get("title"):
            ctx["article_title"] = str(result["title"])
        if result.get("markdown_content"):
            ctx["markdown_content"] = str(result["markdown_content"])

    if tool_name == "generate_ab_ctr_titles":
        candidates = result.get("candidates") or result.get("variants") or []
        if isinstance(candidates, list) and candidates:
            ctx["ab_titles"] = candidates
            top_title = str(candidates[0].get("title") or "").strip()
            if top_title:
                ctx["best_title"] = top_title

    if tool_name in (
        "render_comparison_bar_chart",
        "render_capability_radar_chart",
        "render_sop_flowchart",
        "render_golden_quote_poster",
    ):
        if result.get("url"):
            ctx.setdefault("chart_urls", []).append(str(result["url"]))

    if tool_name in ("harvest_video_ytdlp", "download_broll_clip"):
        aid = result.get("asset_id") or result.get("media_asset_id") or result.get("id")
        if isinstance(aid, int) and aid > 0:
            ctx["asset_id"] = aid
        fpath = result.get("file_path") or result.get("local_path") or result.get("path")
        if fpath:
            ctx["asset_path"] = str(fpath)

    if tool_name == "compose_short_video":
        pid = result.get("id") or result.get("project_id")
        if pid:
            ctx["video_project_id"] = int(pid)
        vpath = result.get("output_path") or result.get("video_path")
        if vpath:
            ctx["video_path"] = str(vpath)

    if tool_name == "create_trinity_benchmark_campaign":
        tcid = result.get("campaign_id") or result.get("id")
        if tcid:
            ctx["campaign_id"] = int(tcid)

    if tool_name == "craft_wechat_masterpiece":
        if result.get("campaign_id"):
            ctx["campaign_id"] = int(result["campaign_id"])
        if result.get("article_id"):
            ctx["article_id"] = int(result["article_id"])
        if result.get("title"):
            ctx["article_title"] = str(result["title"])

    if tool_name in ("craft_douyin_short_video", "craft_bilibili_long_video"):
        if result.get("campaign_id"):
            ctx["campaign_id"] = int(result["campaign_id"])
        if result.get("video_project_id") or result.get("project_id"):
            ctx["video_project_id"] = int(result.get("video_project_id") or result.get("project_id"))

    if tool_name in ("update_and_theme_wechat_article", "list_and_inspect_articles"):
        if result.get("article_id"):
            ctx["article_id"] = int(result["article_id"])
        if result.get("campaign_id"):
            ctx["campaign_id"] = int(result["campaign_id"])
        if result.get("title"):
            ctx["article_title"] = str(result["title"])

    if tool_name in (
        "import_to_omnicut_nle",
        "import_jianying_draft_to_omnicut",
        "inspect_omnicut_timeline",
        "auto_cut_omnicut_scenedetect",
        "export_omnicut_interchange_format",
        "ai_edit_omnicut_timeline",
        "render_omnicut_nle_master",
    ):
        npid = result.get("project_id") or result.get("id") or (
            result.get("project", {}).get("id") if isinstance(result.get("project"), dict) else 0
        )
        if npid:
            ctx["nle_project_id"] = int(npid)
        rpath = result.get("render_output_path") or result.get("output_path") or result.get("video_path")
        if rpath:
            ctx["video_path"] = str(rpath)

    if tool_name == "produce_dual_host_podcast":
        if result.get("video_path"):
            ctx["video_path"] = str(result["video_path"])
        if result.get("audio_path"):
            ctx["audio_path"] = str(result["audio_path"])
        if result.get("srt_path"):
            ctx["srt_path"] = str(result["srt_path"])
        if isinstance(result.get("scenes"), list) and result["scenes"]:
            ctx["podcast_scenes"] = result["scenes"]
        if result.get("title"):
            ctx["podcast_title"] = str(result["title"])


def resolve_step_arguments(
    tool_name: str,
    template_args: dict[str, Any],
    inputs: dict[str, Any],
    ctx: dict[str, Any],
) -> dict[str, Any]:
    """Resolve ``$input.<key>`` placeholders and inject upstream context artifacts into tool arguments."""
    resolved: dict[str, Any] = {}
    for key, val in (template_args or {}).items():
        if isinstance(val, str) and val.startswith("$input."):
            inp_key = val[len("$input.") :]
            resolved[key] = inputs.get(inp_key, ctx.get(inp_key, ""))
        else:
            resolved[key] = val

    topic = str(ctx.get("topic") or inputs.get("topic") or "AI 一人自媒体工作流").strip()
    url = str(ctx.get("url") or inputs.get("url") or "").strip()

    spec = get_tool_spec(tool_name)
    props = (spec.parameters_schema.get("properties") or {}) if spec else {}

    if "topic" in props and not resolved.get("topic"):
        resolved["topic"] = topic
    if "topic_or_trend" in props and not resolved.get("topic_or_trend"):
        resolved["topic_or_trend"] = topic
    if "campaign_id" in props and not resolved.get("campaign_id") and ctx.get("campaign_id"):
        resolved["campaign_id"] = int(ctx["campaign_id"])
    if tool_name == "import_to_omnicut_nle" and not resolved.get("source_id"):
        if ctx.get("campaign_id"):
            resolved["source_id"] = int(ctx["campaign_id"])
        elif ctx.get("video_project_id"):
            resolved["source_type"] = "video_project"
            resolved["source_id"] = int(ctx["video_project_id"])
    if tool_name in (
        "inspect_omnicut_timeline",
        "auto_cut_omnicut_scenedetect",
        "export_omnicut_interchange_format",
        "ai_edit_omnicut_timeline",
        "render_omnicut_nle_master",
    ) and not resolved.get("project_id"):
        if ctx.get("nle_project_id"):
            resolved["project_id"] = int(ctx["nle_project_id"])
    if "raw_input" in props and not resolved.get("raw_input") and url:
        resolved["raw_input"] = url
    if "url" in props and not resolved.get("url") and url:
        resolved["url"] = url
    if "dossier_id" in props and not resolved.get("dossier_id") and ctx.get("dossier_id"):
        resolved["dossier_id"] = int(ctx["dossier_id"])
    if "disassembly_id" in props and not resolved.get("disassembly_id") and ctx.get("disassembly_id"):
        resolved["disassembly_id"] = int(ctx["disassembly_id"])

    if tool_name in (
        "list_and_inspect_articles",
        "update_and_theme_wechat_article",
        "evaluate_article_hkr",
        "render_wechat_inline_html",
        "adapt_five_platform_copy",
        "slice_xhs_social_cards",
        "validate_five_platform_compliance",
        "package_omnimedia_publish_bundle",
        "dispatch_platform_publish_job",
        "render_golden_quote_poster",
    ):
        if "article_id" in props and not resolved.get("article_id") and ctx.get("article_id"):
            resolved["article_id"] = int(ctx["article_id"])
        if "video_project_id" in props and not resolved.get("video_project_id") and ctx.get("video_project_id"):
            resolved["video_project_id"] = int(ctx["video_project_id"])
        if "title" in props and not resolved.get("title") and ctx.get("article_title"):
            resolved["title"] = ctx["article_title"]
        if "article_title" in props and not resolved.get("article_title") and ctx.get("article_title"):
            resolved["article_title"] = ctx["article_title"]
        if "markdown_content" in props and not resolved.get("markdown_content") and ctx.get("markdown_content") and tool_name != "update_and_theme_wechat_article":
            resolved["markdown_content"] = ctx["markdown_content"]

    if tool_name == "audit_content_originality":
        if not resolved.get("candidate_text") and ctx.get("markdown_content"):
            resolved["candidate_text"] = ctx["markdown_content"]
        if not resolved.get("article_id") and ctx.get("article_id"):
            resolved["article_id"] = int(ctx["article_id"])

    if tool_name in (
        "slice_video_shots",
        "extract_video_audio_and_subs",
        "dewatermark_media_asset",
        "disassemble_viral_video",
    ):
        if "asset_id" in props and not resolved.get("asset_id") and ctx.get("asset_id"):
            resolved["asset_id"] = int(ctx["asset_id"])
        if "input_path" in props and not resolved.get("input_path") and ctx.get("asset_path"):
            resolved["input_path"] = ctx["asset_path"]
        if "file_path" in props and not resolved.get("file_path") and ctx.get("asset_path"):
            resolved["file_path"] = ctx["asset_path"]

    if tool_name == "move_calendar_card_stage":
        if not resolved.get("item_id") and ctx.get("calendar_item_id"):
            resolved["item_id"] = int(ctx["calendar_item_id"])

    if tool_name == "overlay_digital_human_pip":
        if not resolved.get("video_project_id") and ctx.get("video_project_id"):
            resolved["video_project_id"] = int(ctx["video_project_id"])
        if not resolved.get("video_path") and ctx.get("video_path"):
            resolved["video_path"] = ctx["video_path"]

    if tool_name == "export_jianying_pro_draft":
        if not resolved.get("project_id") and ctx.get("video_project_id"):
            resolved["project_id"] = int(ctx["video_project_id"])
        elif not resolved.get("project_id") and ctx.get("podcast_scenes"):
            resolved.setdefault("scenes", ctx["podcast_scenes"])
            if ctx.get("audio_path"):
                resolved.setdefault("voiceover_path", ctx["audio_path"])
            if ctx.get("srt_path"):
                resolved.setdefault("srt_path", ctx["srt_path"])
            if ctx.get("podcast_title"):
                resolved.setdefault("title", ctx["podcast_title"])

    if tool_name == "schedule_content_calendar":
        preferred_title = ctx.get("best_title") or ctx.get("article_title") or resolved.get("title") or topic
        resolved["title"] = preferred_title
        if ctx.get("article_id") and not resolved.get("article_id"):
            resolved["article_id"] = int(ctx["article_id"])
        if ctx.get("video_project_id") and not resolved.get("video_project_id"):
            resolved["video_project_id"] = int(ctx["video_project_id"])
        if ctx.get("ab_titles") and not resolved.get("ab_titles"):
            resolved["ab_titles"] = ctx["ab_titles"]
        if ctx.get("chart_urls") and not resolved.get("notes"):
            resolved["notes"] = f"已关联图表资产: {', '.join(ctx['chart_urls'])}"

    return resolved


# ---------------------------------------------------------------------------
# Skill Registration, Deletion & Dual-Mode Execution
# ---------------------------------------------------------------------------


def _slugify_skill_name(raw_name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (raw_name or "").strip()).strip("_-").lower()
    if not cleaned:
        cleaned = f"custom_skill_{int(time.time())}"
    return cleaned[:64]


def save_custom_skill(
    name: str | dict[str, Any] = "",
    display_name: str = "",
    category: str = "editorial_visuals",
    description: str = "",
    bound_tools: list[str] | None = None,
    pipeline_steps: list[dict[str, Any]] | None = None,
    instructions_md: str = "",
    skill_md: str = "",
    tags: list[str] | None = None,
) -> dict[str, Any]:
    """Create or update a dynamic user custom ``SKILL.md`` skill stored in SQLite."""
    ensure_agent_tables()

    if isinstance(name, dict):
        payload = name
        raw_name = str(payload.get("name") or payload.get("slug") or "")
        display_name = str(payload.get("display_name") or payload.get("title") or display_name or "")
        category = str(payload.get("category") or category or "editorial_visuals")
        description = str(payload.get("description") or description or "")
        raw_bt = payload.get("bound_tools") or payload.get("tools")
        if isinstance(raw_bt, list):
            bound_tools = [str(x) for x in raw_bt]
        raw_ps = payload.get("pipeline_steps") or payload.get("pipeline")
        if isinstance(raw_ps, list):
            pipeline_steps = list(raw_ps)
        instructions_md = str(
            payload.get("instructions_md") or payload.get("instructions") or payload.get("markdown") or instructions_md or ""
        )
        skill_md = str(payload.get("skill_md") or skill_md or "")
        if isinstance(payload.get("tags"), list):
            tags = [str(x) for x in payload["tags"]]
    else:
        raw_name = str(name or "")

    # Support registering directly from a full SKILL.md document with YAML frontmatter
    doc_to_parse = skill_md.strip() or (instructions_md.strip() if instructions_md.lstrip().startswith("---") else "")
    if doc_to_parse:
        fm, body = _parse_yaml_frontmatter(doc_to_parse)
        raw_name = raw_name or str(fm.get("name") or "")
        display_name = display_name or str(fm.get("display_name") or _extract_first_h1(body, raw_name))
        category = str(fm.get("category") or category or "editorial_visuals")
        description = description or str(fm.get("description") or "")
        if not bound_tools and isinstance(fm.get("tools") or fm.get("bound_tools"), list):
            bound_tools = [str(t) for t in (fm.get("tools") or fm.get("bound_tools"))]
        if not pipeline_steps and isinstance(fm.get("pipeline") or fm.get("pipeline_steps"), list):
            pipeline_steps = list(fm.get("pipeline") or fm.get("pipeline_steps"))
        if not tags and isinstance(fm.get("tags"), list):
            tags = [str(t) for t in fm["tags"]]
        instructions_md = body or instructions_md

    slug = _slugify_skill_name(raw_name or display_name)

    # Prevent accidentally clobbering read-only built-in creator or industry skills
    existing_spec = get_skill_spec(slug)
    if existing_spec is not None and existing_spec.source_type != "user_custom":
        slug = f"{slug}_custom"

    if category not in TOOL_CATEGORIES:
        category = "editorial_visuals"

    valid_tools = [
        str(t).strip()
        for t in (bound_tools or [])
        if str(t).strip() and get_tool_spec(str(t).strip()) is not None
    ]
    if not valid_tools:
        valid_tools = ["generate_ab_ctr_titles", "render_comparison_bar_chart", "schedule_content_calendar"]

    valid_steps: list[dict[str, Any]] = []
    for idx, step in enumerate(pipeline_steps or [], start=1):
        if isinstance(step, dict) and step.get("tool"):
            tname = str(step["tool"]).strip()
            tspec = get_tool_spec(tname)
            if tspec is not None:
                valid_steps.append(
                    {
                        "step": int(step.get("step") or idx),
                        "tool": tname,
                        "label": str(step.get("label") or tspec.display_name),
                        "args": dict(step.get("args") or {}),
                    }
                )
    if not valid_steps:
        valid_steps = _synthesize_default_pipeline(valid_tools)

    eff_display = (display_name or slug).strip()
    eff_desc = (description or f"自定义多工具组合技能：{eff_display}").strip()
    eff_md = (
        instructions_md.strip()
        or f"# {eff_display}\n\n{eff_desc}\n\n## 绑定工具链\n" + "\n".join(f"- `{t}`" for t in valid_tools)
    )

    row = upsert_custom_skill_row(
        name=slug,
        display_name=eff_display,
        category=category,
        description=eff_desc,
        bound_tools=valid_tools,
        pipeline_steps=valid_steps,
        instructions_md=eff_md,
        tags=tags or ["自定义Skill"],
    )
    spec = _row_to_skill_spec(row)
    publish_event(
        "agent.skill_saved",
        "agent_runtime",
        entity_id=spec.name,
        payload={"name": spec.name, "display_name": spec.display_name, "tool_count": len(spec.bound_tools)},
    )
    return spec.to_dict(include_instructions=True)


def delete_custom_skill(skill_name: str) -> dict[str, Any]:
    """Delete a user-created custom skill by name."""
    clean = str(skill_name or "").strip()
    if not clean:
        raise ValueError("skill_name 不能为空")

    custom_row = get_custom_skill_row(clean)
    if custom_row is None:
        spec = get_skill_spec(clean)
        if spec is not None and spec.source_type != "user_custom":
            raise ValueError(f"内置技能 {clean!r} 不可删除，仅支持删除用户自定义技能")
        return {"ok": False, "deleted": False, "name": clean, "message": "未找到该自定义技能"}

    deleted = delete_custom_skill_row(clean)
    publish_event("agent.skill_deleted", "agent_runtime", entity_id=clean, payload={"name": clean, "deleted": deleted})
    return {"ok": True, "deleted": deleted, "name": clean}


def execute_skill(
    skill_name: str,
    inputs: dict[str, Any] | str | None = None,
    mode: str = "traditional",
    session_id: str | None = None,
) -> dict[str, Any]:
    """Execute a Skill either as a deterministic step-by-step Traditional pipeline OR via the ReAct Agent loop."""
    spec = get_skill_spec(skill_name)
    if spec is None:
        raise KeyError(f"未找到技能: {skill_name!r}")

    if isinstance(inputs, str):
        norm_inputs: dict[str, Any] = {"topic": inputs.strip()}
    elif isinstance(inputs, dict):
        norm_inputs = dict(inputs)
    else:
        norm_inputs = {}

    topic = str(
        norm_inputs.get("topic")
        or norm_inputs.get("prompt")
        or norm_inputs.get("query")
        or norm_inputs.get("url")
        or "AI 一人自媒体工作流"
    ).strip()
    norm_inputs.setdefault("topic", topic)

    exec_mode = str(mode or "traditional").strip().lower()
    if exec_mode == "agent":
        from .planner_react import run_agent_chat

        user_prompt = str(
            norm_inputs.get("prompt")
            or f"请按技能「{spec.display_name}」的标准 SOP 围绕主题「{topic}」完成全流程创作并交付产物。"
        )
        return run_agent_chat(
            prompt=user_prompt,
            session_id=session_id,
            skill_name=spec.name,
            allowed_tools=spec.bound_tools or None,
            max_steps=max(4, len(spec.pipeline_steps) + 1),
        )

    # Deterministic Traditional Pipeline Execution
    steps = list(spec.pipeline_steps) or _synthesize_default_pipeline(spec.bound_tools)
    ctx: dict[str, Any] = {
        "topic": topic,
        "url": str(norm_inputs.get("url") or norm_inputs.get("raw_input") or ""),
        "platform": str(norm_inputs.get("platform") or "wechat_mp"),
    }

    t0 = time.perf_counter()
    tool_traces: list[dict[str, Any]] = []
    deliverables: list[dict[str, Any]] = []

    for idx, step_cfg in enumerate(steps, start=1):
        tname = str(step_cfg["tool"])
        step_args = resolve_step_arguments(tname, step_cfg.get("args") or {}, norm_inputs, ctx)
        if norm_inputs.get("platform") and "platform" in step_args:
            step_args["platform"] = str(norm_inputs["platform"])

        run_res = invoke_tool_direct(
            tool_name=tname,
            arguments=step_args,
            mode="traditional",
            session_id=session_id,
        )
        update_pipeline_context(ctx, tname, run_res.get("result"))
        step_deliv = list(run_res.get("deliverables") or [])
        deliverables.extend(step_deliv)
        tool_traces.append(
            {
                "step": idx,
                "label": str(step_cfg.get("label") or run_res.get("display_name") or tname),
                "tool_name": tname,
                "display_name": run_res.get("display_name", tname),
                "ok": bool(run_res.get("ok")),
                "duration_ms": run_res.get("duration_ms", 0.0),
                "arguments": run_res.get("arguments", step_args),
                "deliverables": step_deliv,
                "result": run_res.get("result"),
            }
        )

    total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    lines = [
        f"### ✅ 确定性技能流水线执行完成：`{spec.display_name}`",
        f"- **主题**：{topic}",
        f"- **执行模式**：传统确定性流水线（共 {len(tool_traces)} 步，总耗时 `{total_ms} ms`）",
        "",
        "#### 逐步执行明细",
    ]
    for tr in tool_traces:
        status_icon = "✅" if tr["ok"] else "⚠️"
        lines.append(f"{tr['step']}. {status_icon} **{tr['label']}** (`{tr['tool_name']}` · `{tr['duration_ms']} ms`)")
    if deliverables:
        lines.append("\n#### 核心交付产物")
        for d in deliverables:
            url_part = f" → `{d['url']}`" if d.get("url") else ""
            lines.append(f"- **{d.get('label', d.get('kind'))}**{url_part}")

    summary_md = "\n".join(lines)
    publish_event(
        "agent.skill_executed",
        "agent_runtime",
        entity_id=session_id or spec.name,
        payload={
            "skill_name": spec.name,
            "mode": "traditional",
            "topic": topic,
            "steps_executed": len(tool_traces),
            "deliverable_count": len(deliverables),
            "duration_ms": total_ms,
        },
    )
    return {
        "ok": all(tr["ok"] for tr in tool_traces),
        "skill_name": spec.name,
        "display_name": spec.display_name,
        "mode": "traditional",
        "engine_mode": "traditional_pipeline",
        "session_id": session_id or "",
        "topic": topic,
        "inputs": norm_inputs,
        "steps_executed": len(tool_traces),
        "duration_ms": total_ms,
        "plan": steps,
        "tool_traces": tool_traces,
        "deliverables": deliverables,
        "reply_markdown": summary_md,
        "summary_markdown": summary_md,
    }
