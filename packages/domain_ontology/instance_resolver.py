"""Live SQLite Instance Resolution, @EntityKey:ID Mention Parsing & Schema-Aware Bound Tool Execution."""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path
from typing import Any

from packages.core.database import get_conn, row_to_dict, rows_to_dicts

from .models import EntityInstance, EntityModel
from .registry import (
    ENTITY_MODELS,
    get_registered_tools_index,
    resolve_entity_bound_tools,
    resolve_entity_model,
)

# Matches @EntityKey:InstanceID or @EntityKey:latest (avoiding emails like foo@bar.com by requiring boundary before @)
_MENTION_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9._%+-])@([A-Za-z][A-Za-z0-9_]*):([A-Za-z0-9_\-\.]+)")

_SECRET_PROPERTY_KEYS = {"auth_token", "api_key", "secret", "password"}


def _table_exists(conn: sqlite3.Connection, table_name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
        (table_name,),
    ).fetchone()
    return row is not None


def _table_columns(conn: sqlite3.Connection, table_name: str) -> set[str]:
    try:
        return {str(r[1]) for r in conn.execute(f"PRAGMA table_info({table_name})").fetchall()}
    except sqlite3.OperationalError:
        return set()


def _load_connector_catalog_map() -> dict[str, dict[str, Any]]:
    """Load hydrated 16-connector metadata from `packages.ecosystem_connectors.facade` as enricher & fallback."""
    try:
        from packages.ecosystem_connectors.facade import list_connectors

        return {str(c["connector_id"]): dict(c) for c in list_connectors() if isinstance(c, dict) and c.get("connector_id")}
    except Exception:
        return {}


def _resolve_connector_alias(raw_id: str) -> str:
    clean = str(raw_id or "").strip()
    if not clean:
        return ""
    try:
        from packages.ecosystem_connectors.models import resolve_connector_id

        return resolve_connector_id(clean)
    except Exception:
        alias_fallback = {
            "yt_dlp": "ytdlp_sdk",
            "yt-dlp": "ytdlp_sdk",
            "ytdlp": "ytdlp_sdk",
            "dify": "dify_workflow",
            "n8n": "n8n_automation",
            "mcp": "mcp_protocol_hub",
            "ollama": "ollama_vllm_llm",
            "postiz": "social_auto_upload_postiz",
            "storm": "storm_gpt_researcher",
        }
        return alias_fallback.get(clean.lower(), clean.lower())


def count_entity_instances(entity: EntityModel, db_path: Path | str | None = None) -> int:
    """Count live rows for a single EntityModel without failing on missing/empty optional tables."""
    try:
        with get_conn(db_path) as conn:
            if _table_exists(conn, entity.table_name):
                row = conn.execute(f"SELECT COUNT(*) FROM {entity.table_name}").fetchone()
                cnt = int(row[0]) if row else 0
                if cnt > 0 or entity.entity_key != "EcosystemConnector":
                    return cnt
    except sqlite3.OperationalError:
        pass

    if entity.entity_key == "EcosystemConnector":
        return len(_load_connector_catalog_map())
    return 0


def count_all_entity_instances(db_path: Path | str | None = None) -> dict[str, int]:
    """Return `{entity_key: live_row_count}` across all 16 EntityModels in a single SQLite connection."""
    counts: dict[str, int] = {e.entity_key: 0 for e in ENTITY_MODELS}
    try:
        with get_conn(db_path) as conn:
            existing_tables = {
                str(r[0])
                for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
            }
            for ent in ENTITY_MODELS:
                if ent.table_name in existing_tables:
                    try:
                        row = conn.execute(f"SELECT COUNT(*) FROM {ent.table_name}").fetchone()
                        counts[ent.entity_key] = int(row[0]) if row else 0
                    except sqlite3.OperationalError:
                        counts[ent.entity_key] = 0
    except sqlite3.OperationalError:
        pass

    if counts.get("EcosystemConnector", 0) == 0:
        counts["EcosystemConnector"] = len(_load_connector_catalog_map())
    return counts


def _sanitize_properties(raw: dict[str, Any]) -> dict[str, Any]:
    """Strip secret tokens and cap ultra-large raw HTML blobs while keeping structured fields intact."""
    cleaned: dict[str, Any] = {}
    for k, v in raw.items():
        if k in _SECRET_PROPERTY_KEYS:
            continue
        if k in ("wechat_html", "body_original", "body_zh") and isinstance(v, str) and len(v) > 2400:
            cleaned[f"{k}_length"] = len(v)
            cleaned[k] = v[:2400] + f"... [+{len(v) - 2400} chars]"
        elif k == "timeline_json" and isinstance(v, str) and len(v) > 3200:
            cleaned["timeline_json_length"] = len(v)
        else:
            cleaned[k] = v
    return cleaned


def _extract_metrics_and_summary(entity: EntityModel, row: dict[str, Any], title: str) -> tuple[dict[str, Any], str]:
    """Build concise domain-specific `metrics` and `summary` for an EntityInstance."""
    ek = entity.entity_key

    if ek == "HotTrend":
        plat = str(row.get("platform") or "")
        rank = int(row.get("rank") or 0)
        score = float(row.get("hot_score") or 0)
        metrics = {"platform": plat, "rank": rank, "hot_score": score}
        summary = str(row.get("summary") or f"[{plat} #{rank}] {title} (热度 {score})").strip()
        return metrics, summary[:240]

    if ek == "AihotSignal":
        f_score = round(float(row.get("final_score") or 0), 1)
        tier = str(row.get("tier") or "T2")
        sel = bool(row.get("selected"))
        cid = int(row.get("cluster_id") or 0)
        metrics = {"final_score": f_score, "tier": tier, "selected": sel, "cluster_id": cid}
        summary = str(row.get("answer_summary") or row.get("recommend_reason") or row.get("raw_summary") or title).strip()
        return metrics, summary[:240]

    if ek == "SignalCluster":
        heat = round(float(row.get("heat_score") or 0), 1)
        icount = int(row.get("item_count") or 1)
        scount = int(row.get("unique_source_count") or 1)
        metrics = {
            "heat_score": heat,
            "delta_6h": round(float(row.get("delta_6h") or 0), 1),
            "item_count": icount,
            "unique_source_count": scount,
        }
        summary = str(row.get("story_digest") or f"{title}（聚合 {scount} 个信源 {icount} 篇报道，热度 {heat}）").strip()
        return metrics, summary[:240]

    if ek == "CreatorSubscription":
        stype = str(row.get("sub_type") or "")
        cnt = int(row.get("last_item_count") or 0)
        en = bool(row.get("enabled", 1))
        metrics = {"sub_type": stype, "last_item_count": cnt, "enabled": en, "check_interval_min": int(row.get("check_interval_min") or 60)}
        summary = f"{stype} 订阅源 · 目标 {row.get('target_id_or_url', '')} · 最近同步 {cnt} 条"
        return metrics, summary[:240]

    if ek == "MediaAsset":
        dur = round(float(row.get("duration_sec") or 0), 2)
        w = int(row.get("width") or 0)
        h = int(row.get("height") or 0)
        dw = bool(row.get("watermark_removed"))
        metrics = {"duration_sec": dur, "width": w, "height": h, "watermark_removed": dw, "hamming_dist": int(row.get("hamming_dist") or 0)}
        summary = f"{row.get('source_platform', 'local')} {row.get('asset_type', 'video')} · {w}x{h} · {dur}s · {'已去水印' if dw else '原始流'}"
        return metrics, summary[:240]

    if ek == "BrollClip":
        dur = round(float(row.get("duration_sec") or 0), 2)
        w = int(row.get("width") or 0)
        h = int(row.get("height") or 0)
        maid = int(row.get("media_asset_id") or 0)
        tags = row.get("tags") if isinstance(row.get("tags"), list) else []
        metrics = {"duration_sec": dur, "width": w, "height": h, "orientation": str(row.get("orientation") or ""), "media_asset_id": maid, "tag_count": len(tags)}
        summary = f"B-Roll 空镜 ({row.get('orientation', 'landscape')}) · {w}x{h} · {dur}s · 来源资产 #{maid}"
        return metrics, summary[:240]

    if ek == "TopicDossier":
        ev = row.get("evidence_items") if isinstance(row.get("evidence_items"), list) else []
        tr = row.get("trend_refs") if isinstance(row.get("trend_refs"), list) else []
        ai = row.get("ai_item_ids") if isinstance(row.get("ai_item_ids"), list) else []
        metrics = {"evidence_count": len(ev), "trend_ref_count": len(tr), "ai_item_count": len(ai), "core_angle": str(row.get("core_angle") or "")}
        summary = str(row.get("summary") or f"选题「{title}」证据档案：核验论据 {len(ev)} 条，热榜引用 {len(tr)} 条，AIHOT 情报 {len(ai)} 条").strip()
        return metrics, summary[:240]

    if ek == "ViralDisassembly":
        ttype = str(row.get("target_type") or "")
        shots = row.get("shots") if isinstance(row.get("shots"), list) else []
        wpm = round(float(row.get("wpm") or 0), 1)
        dur = round(float(row.get("total_duration_sec") or 0), 1)
        metrics = {"target_type": ttype, "shot_count": len(shots), "wpm": wpm, "total_duration_sec": dur, "source_ref_id": int(row.get("source_ref_id") or 0)}
        hook = str(row.get("hook_formula") or "").strip()
        summary = f"[{ttype}] 钩子公式：{hook or title}"
        return metrics, summary[:240]

    if ek == "TrinityCampaign":
        wc = row.get("wechat") if isinstance(row.get("wechat"), dict) else {}
        dy = row.get("douyin") if isinstance(row.get("douyin"), dict) else {}
        bl = row.get("bilibili") if isinstance(row.get("bilibili"), dict) else {}
        qa = row.get("quality_audit") if isinstance(row.get("quality_audit"), dict) else {}
        aid = int(wc.get("article_id") or 0)
        dy_vid = int(dy.get("video_project_id") or 0)
        bl_vid = int(bl.get("video_project_id") or 0)
        q_score = float(qa.get("overall_score") or wc.get("quality_score") or 0)
        metrics = {
            "quality_score": round(q_score, 1),
            "wechat_article_id": aid,
            "wechat_theme": str(wc.get("active_theme") or ""),
            "douyin_video_id": dy_vid,
            "bilibili_video_id": bl_vid,
            "counter_angle": str(row.get("counter_angle") or ""),
        }
        summary = (
            f"一源三端战役「{title}」· 切角={row.get('counter_angle', '')} · "
            f"公众号文章 #{aid} ({wc.get('active_theme', 'default')}) · 抖音工程 #{dy_vid} · B站工程 #{bl_vid}"
        )
        return metrics, summary[:240]

    if ek == "EditorialArticle":
        wc_len = int(row.get("word_count") or len(str(row.get("markdown_content") or "")))
        theme = str(row.get("theme") or "vermilion_editorial")
        cards = row.get("cards") if isinstance(row.get("cards"), list) else []
        hkr = row.get("hkr_score") if isinstance(row.get("hkr_score"), dict) else {}
        hkr_total = float(hkr.get("overall") or hkr.get("total_score") or hkr.get("score") or 0)
        metrics = {
            "word_count": wc_len,
            "theme": theme,
            "card_count": len(cards),
            "hkr_score": round(hkr_total, 1),
            "dossier_id": int(row.get("dossier_id") or 0),
            "disassembly_id": int(row.get("disassembly_id") or 0),
        }
        md_preview = re.sub(r"[#>*`\-\n]+", " ", str(row.get("markdown_content") or "")).strip()
        summary = f"主题={theme} · {wc_len} 字 · 套卡 {len(cards)} 张 · {md_preview[:120]}"
        return metrics, summary[:240]

    if ek == "ScrapedArticle":
        wc_len = int(row.get("word_count") or 0)
        imgs = row.get("images") if isinstance(row.get("images"), list) else []
        metrics = {"word_count": wc_len, "image_count": len(imgs), "source_name": str(row.get("source_name") or "")}
        pt = str(row.get("plain_text") or row.get("markdown_content") or "").strip().replace("\n", " ")
        summary = f"[{row.get('source_name', 'web')}] {wc_len} 字 · {pt[:140]}"
        return metrics, summary[:240]

    if ek == "VideoProject":
        dur = round(float(row.get("duration_sec") or 0), 2)
        ratio = str(row.get("aspect_ratio") or "9:16")
        plat = str(row.get("target_platform") or "douyin")
        scenes = row.get("scenes") if isinstance(row.get("scenes"), list) else []
        chaps = row.get("chapters") if isinstance(row.get("chapters"), list) else []
        metrics = {
            "duration_sec": dur,
            "aspect_ratio": ratio,
            "target_platform": plat,
            "scene_count": len(scenes),
            "chapter_count": len(chaps),
            "article_id": int(row.get("article_id") or 0),
            "dossier_id": int(row.get("dossier_id") or 0),
        }
        summary = f"[{plat} {ratio}] {dur}s · {len(scenes)} 分镜 · {len(chaps)} 章节 · 音色 {row.get('voice_id', '')}"
        return metrics, summary[:240]

    if ek == "OmniCutTimeline":
        dur = round(float(row.get("duration_sec") or 0), 2)
        ratio = str(row.get("aspect_ratio") or "9:16")
        ver = int(row.get("version_no") or 1)
        tl = row.get("timeline") if isinstance(row.get("timeline"), dict) else {}
        tracks = tl.get("tracks") if isinstance(tl.get("tracks"), list) else []
        clip_count = sum(len(tr.get("clips") or []) for tr in tracks if isinstance(tr, dict))
        metrics = {
            "duration_sec": dur,
            "aspect_ratio": ratio,
            "version_no": ver,
            "track_count": len(tracks),
            "clip_count": clip_count,
            "source_type": str(row.get("source_type") or ""),
            "source_ref_id": str(row.get("source_ref_id") or ""),
        }
        summary = f"OmniCut v{ver} ({ratio}) · {len(tracks)} 轨 {clip_count} 片段 · {dur}s · 来源 {row.get('source_type', '')}#{row.get('source_ref_id', '')}"
        return metrics, summary[:240]

    if ek == "CalendarCard":
        stage = str(row.get("stage") or "backlog")
        plats = row.get("target_platforms") if isinstance(row.get("target_platforms"), list) else []
        ab = row.get("ab_titles") if isinstance(row.get("ab_titles"), list) else []
        metrics = {
            "stage": stage,
            "priority": str(row.get("priority") or "normal"),
            "platform_count": len(plats),
            "ab_title_count": len(ab),
            "article_id": int(row.get("article_id") or 0),
            "video_project_id": int(row.get("video_project_id") or 0),
        }
        summary = f"[{stage}] 计划时间 {row.get('scheduled_for') or '待定'} · 覆盖 {len(plats)} 端 · 优先级 {row.get('priority', 'normal')}"
        return metrics, summary[:240]

    if ek == "PublishJob":
        plat = str(row.get("platform") or "")
        passed = bool(row.get("passed"))
        metrics = {
            "platform": plat,
            "passed": passed,
            "mode": str(row.get("mode") or "package"),
            "article_id": int(row.get("article_id") or 0),
            "video_id": int(row.get("video_id") or 0),
            "batch_id": str(row.get("batch_id") or ""),
        }
        summary = f"[{plat}] 模式={row.get('mode', 'package')} · 合规={'通过' if passed else '待修'} · 状态={row.get('status', '')}"
        return metrics, summary[:240]

    if ek == "EcosystemConnector":
        rmode = str(row.get("routing_mode") or "auto_hybrid")
        pstat = str(row.get("last_probe_status") or "native_ready")
        calls = int(row.get("total_calls") or 0)
        pms = round(float(row.get("last_probe_ms") or 0), 2)
        metrics = {
            "routing_mode": rmode,
            "last_probe_status": pstat,
            "last_probe_ms": pms,
            "total_calls": calls,
            "enabled": bool(row.get("enabled", 1)),
            "protocol": str(row.get("protocol") or ""),
        }
        summary = str(
            row.get("description")
            or f"连接器 {row.get('connector_id')} ({rmode}) · 状态={pstat} · 累计调用 {calls} 次"
        ).strip()
        return metrics, summary[:240]

    return {}, title


def normalize_entity_instance(
    entity: EntityModel,
    raw_row: dict[str, Any],
    *,
    bound_tools: list[str] | None = None,
    tools_index: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Convert a decoded SQLite row dictionary into a canonical `EntityInstance` dictionary."""
    pk_val = raw_row.get(entity.primary_key)
    instance_id = str(pk_val if pk_val is not None else "")
    ref = f"@{entity.entity_key}:{instance_id}"

    title = ""
    for tf in entity.title_fields:
        candidate = str(raw_row.get(tf) or "").strip()
        if candidate:
            title = candidate
            break
    if not title:
        title = f"{entity.label_zh} #{instance_id}"

    subtitle_parts: list[str] = []
    for sf in entity.subtitle_fields:
        val = raw_row.get(sf)
        if val is not None and str(val).strip():
            s_val = str(val).strip()
            if s_val != title and s_val not in subtitle_parts:
                subtitle_parts.append(s_val[:48])
        if len(subtitle_parts) >= 2:
            break
    subtitle = " · ".join(subtitle_parts)

    raw_status = raw_row.get(entity.status_field)
    if entity.status_field in ("enabled", "watermark_removed", "selected", "passed"):
        if entity.status_field == "enabled":
            status = "enabled" if bool(raw_status) else "disabled"
        elif entity.status_field == "watermark_removed":
            status = "dewatermarked" if bool(raw_status) else "harvested"
        else:
            status = "active" if bool(raw_status) else "pending"
    else:
        status = str(raw_status or entity.state_machine.initial_state).strip()

    created_at = str(raw_row.get("created_at") or raw_row.get("fetched_at") or raw_row.get("published_at") or "")
    updated_at = str(raw_row.get("updated_at") or raw_row.get("last_synced_at") or raw_row.get("last_invoked_at") or created_at)

    if bound_tools is None:
        resolved_tools, _ = resolve_entity_bound_tools(entity, tools_index)
    else:
        resolved_tools = list(bound_tools)

    metrics, summary = _extract_metrics_and_summary(entity, raw_row, title)
    sanitized_props = _sanitize_properties(raw_row)

    inst = EntityInstance(
        ref=ref,
        entity_key=entity.entity_key,
        entity_label=entity.display_name,
        domain_key=entity.domain_key,
        instance_id=instance_id,
        title=title,
        subtitle=subtitle,
        status=status,
        studio_view=entity.studio_view,
        created_at=created_at,
        updated_at=updated_at,
        metrics=metrics,
        summary=summary,
        properties=sanitized_props,
        bound_tools=resolved_tools,
    )
    return inst.to_dict()


def _fetch_connector_rows(db_path: Path | str | None = None) -> list[dict[str, Any]]:
    """Fetch EcosystemConnector rows merging SQLite `ecosystem_connectors` telemetry with catalog metadata."""
    catalog = _load_connector_catalog_map()
    db_rows: dict[str, dict[str, Any]] = {}
    try:
        with get_conn(db_path) as conn:
            if _table_exists(conn, "ecosystem_connectors"):
                rows = conn.execute("SELECT * FROM ecosystem_connectors ORDER BY rowid ASC").fetchall()
                for r in rows_to_dicts(rows):
                    cid = str(r.get("connector_id") or "")
                    if cid:
                        db_rows[cid] = r
    except sqlite3.OperationalError:
        pass

    merged: list[dict[str, Any]] = []
    seen: set[str] = set()
    for cid, c_meta in catalog.items():
        row_data = {**c_meta, **db_rows.get(cid, {})}
        row_data["name"] = c_meta.get("name") or cid
        row_data.pop("auth_token", None)
        merged.append(row_data)
        seen.add(cid)

    for cid, r_only in db_rows.items():
        if cid not in seen:
            r_copy = dict(r_only)
            r_copy.pop("auth_token", None)
            merged.append(r_copy)
    return merged


def list_entity_instances(
    entity_key: str,
    q: str = "",
    limit: int = 30,
    *,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """Query live SQLite instances for an EntityModel, returning normalized `EntityInstance` dicts."""
    entity = resolve_entity_model(entity_key)
    if entity is None:
        raise KeyError(f"未知的业务实体模型: {entity_key!r}")

    eff_limit = max(1, min(200, int(limit or 30)))
    query_text = str(q or "").strip()
    tools_idx = get_registered_tools_index()
    bound_names, _ = resolve_entity_bound_tools(entity, tools_idx)

    if entity.entity_key == "EcosystemConnector":
        all_conns = _fetch_connector_rows(db_path=db_path)
        if query_text:
            ql = query_text.lower()
            resolved_alias = _resolve_connector_alias(query_text)
            all_conns = [
                c for c in all_conns
                if ql in str(c.get("connector_id") or "").lower()
                or ql in str(c.get("name") or "").lower()
                or ql in str(c.get("description") or "").lower()
                or ql in str(c.get("category") or "").lower()
                or str(c.get("connector_id") or "") == resolved_alias
            ]
        return [
            normalize_entity_instance(entity, c, bound_tools=bound_names, tools_index=tools_idx)
            for c in all_conns[:eff_limit]
        ]

    raw_dicts: list[dict[str, Any]] = []
    try:
        with get_conn(db_path) as conn:
            if not _table_exists(conn, entity.table_name):
                return []
            existing_cols = _table_columns(conn, entity.table_name)
            valid_search_cols = [c for c in entity.search_columns if c in existing_cols]

            if query_text and valid_search_cols:
                like_pat = f"%{query_text}%"
                where_clause = " OR ".join(f"CAST({col} AS TEXT) LIKE ?" for col in valid_search_cols)
                params: list[Any] = [like_pat] * len(valid_search_cols)
                if query_text.isdigit() and entity.primary_key in existing_cols:
                    where_clause = f"({entity.primary_key} = ? OR {where_clause})"
                    params = [int(query_text), *params]
                params.append(eff_limit)
                sql = f"SELECT * FROM {entity.table_name} WHERE {where_clause} ORDER BY rowid DESC LIMIT ?"
                rows = conn.execute(sql, tuple(params)).fetchall()
            else:
                sql = f"SELECT * FROM {entity.table_name} ORDER BY rowid DESC LIMIT ?"
                rows = conn.execute(sql, (eff_limit,)).fetchall()
            raw_dicts = rows_to_dicts(rows)
    except sqlite3.OperationalError:
        return []

    return [
        normalize_entity_instance(entity, r, bound_tools=bound_names, tools_index=tools_idx)
        for r in raw_dicts
    ]


def fetch_raw_and_normalized_instance(
    entity_key: str,
    instance_id: str | int,
    *,
    db_path: Path | str | None = None,
) -> tuple[EntityModel, dict[str, Any], dict[str, Any]] | None:
    """Resolve `(EntityModel, decoded_raw_row, normalized_instance)` by exact ID, `latest`, or connector alias."""
    entity = resolve_entity_model(entity_key)
    if entity is None:
        raise KeyError(f"未知的业务实体模型: {entity_key!r}")

    raw_token = str(instance_id if instance_id is not None else "").strip()
    if not raw_token:
        return None
    is_latest = raw_token.lower() in ("latest", "last", "newest")
    is_first = raw_token.lower() in ("first", "earliest")

    tools_idx = get_registered_tools_index()
    bound_names, _ = resolve_entity_bound_tools(entity, tools_idx)

    if entity.entity_key == "EcosystemConnector":
        conns = _fetch_connector_rows(db_path=db_path)
        if not conns:
            return None
        if is_latest:
            # Prefer most recently invoked/updated connector, else first catalog connector
            with_invoked = [c for c in conns if str(c.get("last_invoked_at") or "").strip()]
            chosen = sorted(with_invoked, key=lambda x: str(x.get("last_invoked_at")), reverse=True)[0] if with_invoked else conns[0]
            return entity, chosen, normalize_entity_instance(entity, chosen, bound_tools=bound_names, tools_index=tools_idx)
        if is_first:
            return entity, conns[0], normalize_entity_instance(entity, conns[0], bound_tools=bound_names, tools_index=tools_idx)

        target_cid = _resolve_connector_alias(raw_token)
        for c in conns:
            cid = str(c.get("connector_id") or "")
            if cid == raw_token or cid.lower() == raw_token.lower() or cid == target_cid:
                return entity, c, normalize_entity_instance(entity, c, bound_tools=bound_names, tools_index=tools_idx)
        return None

    try:
        with get_conn(db_path) as conn:
            if not _table_exists(conn, entity.table_name):
                return None
            if is_latest:
                row = conn.execute(
                    f"SELECT * FROM {entity.table_name} ORDER BY rowid DESC LIMIT 1"
                ).fetchone()
            elif is_first:
                row = conn.execute(
                    f"SELECT * FROM {entity.table_name} ORDER BY rowid ASC LIMIT 1"
                ).fetchone()
            else:
                lookup_val: int | str = int(raw_token) if (entity.primary_key == "id" and raw_token.isdigit()) else raw_token
                row = conn.execute(
                    f"SELECT * FROM {entity.table_name} WHERE {entity.primary_key} = ? LIMIT 1",
                    (lookup_val,),
                ).fetchone()
            decoded = row_to_dict(row)
            if decoded is None:
                return None
            return entity, decoded, normalize_entity_instance(entity, decoded, bound_tools=bound_names, tools_index=tools_idx)
    except sqlite3.OperationalError:
        return None


def get_entity_instance(
    entity_key: str,
    instance_id: str | int,
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Return a single normalized `EntityInstance` dict (or None if not found)."""
    found = fetch_raw_and_normalized_instance(entity_key, instance_id, db_path=db_path)
    return found[2] if found is not None else None


def parse_mention_tokens(
    prompt_text: str = "",
    explicit_refs: list[str] | None = None,
) -> list[dict[str, str]]:
    """Extract ordered, deduplicated `@EntityKey:ID` / `@EntityKey:latest` tokens from prompt text and explicit refs."""
    extracted: list[dict[str, str]] = []
    seen_raw: set[tuple[str, str]] = set()

    for match in _MENTION_TOKEN_RE.finditer(str(prompt_text or "")):
        raw_ek, raw_id = match.group(1), match.group(2)
        ent = resolve_entity_model(raw_ek)
        key_norm = ent.entity_key if ent else raw_ek
        dedup_key = (key_norm.lower(), raw_id.lower())
        if dedup_key in seen_raw:
            continue
        seen_raw.add(dedup_key)
        extracted.append(
            {
                "raw_token": match.group(0),
                "requested_entity": raw_ek,
                "entity_key": key_norm,
                "requested_id": raw_id,
                "source": "prompt_text",
            }
        )

    for ref_item in explicit_refs or []:
        clean_ref = str(ref_item or "").strip()
        if not clean_ref:
            continue
        prefixed = clean_ref if clean_ref.startswith("@") else f"@{clean_ref}"
        m = _MENTION_TOKEN_RE.search(prefixed)
        if not m:
            continue
        raw_ek, raw_id = m.group(1), m.group(2)
        ent = resolve_entity_model(raw_ek)
        key_norm = ent.entity_key if ent else raw_ek
        dedup_key = (key_norm.lower(), raw_id.lower())
        if dedup_key in seen_raw:
            continue
        seen_raw.add(dedup_key)
        extracted.append(
            {
                "raw_token": prefixed,
                "requested_entity": raw_ek,
                "entity_key": key_norm,
                "requested_id": raw_id,
                "source": "explicit_ref",
            }
        )

    return extracted


def resolve_entity_mentions(
    prompt_text: str = "",
    explicit_refs: list[str] | None = None,
    active_view: str = "",
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Resolve all `@EntityKey:ID` and `@EntityKey:latest` mentions into live SQLite snapshots & prompt Markdown."""
    parsed_tokens = parse_mention_tokens(prompt_text=prompt_text, explicit_refs=explicit_refs)
    mentions: list[dict[str, Any]] = []
    instances: list[dict[str, Any]] = []
    seen_canonical_refs: set[str] = set()

    for tok in parsed_tokens:
        ent = resolve_entity_model(tok["requested_entity"])
        if ent is None:
            mentions.append(
                {
                    **tok,
                    "resolved": False,
                    "ref": tok["raw_token"],
                    "resolved_id": "",
                    "error": f"Unknown entity model: {tok['requested_entity']}",
                }
            )
            continue

        found = fetch_raw_and_normalized_instance(ent.entity_key, tok["requested_id"], db_path=db_path)
        if found is None:
            mentions.append(
                {
                    **tok,
                    "entity_key": ent.entity_key,
                    "resolved": False,
                    "ref": f"@{ent.entity_key}:{tok['requested_id']}",
                    "resolved_id": "",
                    "error": f"Instance {tok['requested_id']!r} not found in {ent.table_name}",
                }
            )
            continue

        _, _, norm_inst = found
        canonical_ref = str(norm_inst["ref"])
        mentions.append(
            {
                **tok,
                "entity_key": ent.entity_key,
                "resolved": True,
                "ref": canonical_ref,
                "resolved_id": str(norm_inst["instance_id"]),
                "title": str(norm_inst["title"]),
                "studio_view": ent.studio_view,
            }
        )
        if canonical_ref not in seen_canonical_refs:
            seen_canonical_refs.add(canonical_ref)
            instances.append(norm_inst)

    if instances:
        md_lines: list[str] = [
            "### 实时业务实体本体上下文 (Resolved Domain Ontology Entities)",
        ]
        if active_view:
            md_lines.append(f"- 当前激活工作台视图 (`active_view`): `{active_view}`")
        for inst in instances:
            metrics_kv = ", ".join(f"{k}={v}" for k, v in (inst.get("metrics") or {}).items() if v not in ("", None))
            tools_preview = ", ".join((inst.get("bound_tools") or [])[:6])
            md_lines.append(
                f"- **{inst['ref']}** · {inst['entity_label']} (status=`{inst['status']}`, view=`{inst['studio_view']}`)\n"
                f"  - 标题: {inst['title']}\n"
                f"  - 关键指标: {metrics_kv or 'N/A'}\n"
                f"  - 实时摘要: {inst['summary']}\n"
                f"  - 绑定可执行原子工具: `{tools_preview}`"
            )
        context_markdown = "\n".join(md_lines)
    else:
        context_markdown = ""

    return {
        "ok": True,
        "active_view": str(active_view or ""),
        "mentions": mentions,
        "instances": instances,
        "resolved_entities": instances,
        "count": len(instances),
        "context_markdown": context_markdown,
    }


def _coerce_for_schema_prop(prop_spec: dict[str, Any], value: Any) -> Any:
    """Coerce an auto-injected parameter value to match the target tool's JSON Schema type."""
    expected_type = str(prop_spec.get("type") or "").strip().lower()
    if expected_type == "integer":
        if isinstance(value, bool):
            return int(value)
        if isinstance(value, int):
            return value
        s = str(value).strip()
        if s.lstrip("-").isdigit():
            return int(s)
    elif expected_type == "number":
        try:
            return float(value)
        except (TypeError, ValueError):
            return value
    elif expected_type == "string":
        return "" if value is None else str(value)
    return value


def _build_auto_injected_args(
    entity: EntityModel,
    raw_row: dict[str, Any],
    instance: dict[str, Any],
    tool_name: str,
    schema_props: dict[str, Any],
    caller_args: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Compute `(merged_args, injected_arguments)` respecting caller overrides and tool JSON Schema."""
    merged = dict(caller_args)
    injected: dict[str, Any] = {}

    def _is_unset(param_key: str) -> bool:
        if param_key not in merged:
            return True
        cur = merged[param_key]
        if cur is None:
            return True
        prop_type = str((schema_props.get(param_key) or {}).get("type") or "")
        if prop_type == "integer" and cur == 0 and param_key.endswith("_id"):
            return True
        if prop_type == "string" and cur == "" and (param_key.endswith("_id") or param_key in ("topic", "topic_or_trend", "query_or_url")):
            return True
        return False

    def _inject(param_key: str, raw_val: Any) -> None:
        if param_key not in schema_props:
            return
        if raw_val in (None, "", [], {}):
            return
        if isinstance(raw_val, (int, float)) and raw_val == 0 and param_key.endswith("_id"):
            return
        if not _is_unset(param_key):
            return
        coerced = _coerce_for_schema_prop(schema_props[param_key], raw_val)
        merged[param_key] = coerced
        injected[param_key] = coerced

    pk_str = str(instance["instance_id"])
    ek = entity.entity_key

    # 1. Primary Key & Entity-Specific Foreign Key Injection
    if ek == "EditorialArticle":
        _inject("article_id", pk_str)
        _inject("markdown_content", raw_row.get("markdown_content"))
        _inject("article_title", instance["title"])
    elif ek == "TrinityCampaign":
        _inject("campaign_id", pk_str)
        wc = raw_row.get("wechat") if isinstance(raw_row.get("wechat"), dict) else {}
        if tool_name == "update_and_theme_wechat_article" and wc.get("article_id"):
            _inject("article_id", wc.get("article_id"))
        if tool_name == "import_to_omnicut_nle":
            _inject("source_type", "trinity_douyin")
            _inject("source_id", pk_str)
        _inject("benchmark_url", raw_row.get("benchmark_url"))
    elif ek == "OmniCutTimeline":
        _inject("project_id", pk_str)
    elif ek == "VideoProject":
        _inject("video_id", pk_str)
        _inject("video_project_id", pk_str)
        _inject("project_id", pk_str)
        _inject("video_path", raw_row.get("output_video_path"))
        _inject("article_id", raw_row.get("article_id"))
        if tool_name == "import_to_omnicut_nle":
            _inject("source_type", "video_project")
            _inject("source_id", pk_str)
    elif ek == "TopicDossier":
        _inject("dossier_id", pk_str)
        _inject("core_angle", raw_row.get("core_angle"))
    elif ek == "ViralDisassembly":
        _inject("disassembly_id", pk_str)
        _inject("target_type", raw_row.get("target_type"))
    elif ek == "MediaAsset":
        _inject("asset_id", pk_str)
        _inject("input_path", raw_row.get("file_path"))
        _inject("file_path", raw_row.get("file_path"))
        _inject("raw_input", raw_row.get("source_url") or raw_row.get("file_path"))
        _inject("source_url", raw_row.get("source_url"))
    elif ek == "BrollClip":
        _inject("broll_id", pk_str)
        _inject("item_id", pk_str)
        _inject("query", instance["title"])
        _inject("source_url", raw_row.get("source_url"))
    elif ek == "HotTrend":
        _inject("trend_id", pk_str)
        _inject("platform", raw_row.get("platform"))
        _inject("query", instance["title"])
        _inject("query_or_url", raw_row.get("url") or instance["title"])
        _inject("benchmark_url", raw_row.get("url"))
    elif ek == "AihotSignal":
        _inject("item_id", pk_str)
        _inject("query", instance["title"])
        _inject("category", raw_row.get("category"))
    elif ek == "SignalCluster":
        _inject("cluster_id", pk_str)
        _inject("query", instance["title"])
        _inject("category", raw_row.get("category"))
    elif ek == "CreatorSubscription":
        _inject("subscription_id", pk_str)
        _inject("sub_id", pk_str)
        _inject("name", raw_row.get("name"))
        _inject("sub_type", raw_row.get("sub_type"))
        _inject("target_id_or_url", raw_row.get("target_id_or_url"))
    elif ek == "ScrapedArticle":
        _inject("scraped_id", pk_str)
        _inject("scraped_article_id", pk_str)
        _inject("url", raw_row.get("url"))
        _inject("source_url", raw_row.get("url"))
        _inject("raw_text", raw_row.get("plain_text") or raw_row.get("markdown_content"))
    elif ek == "CalendarCard":
        _inject("entry_id", pk_str)
        _inject("item_id", pk_str)
        _inject("article_id", raw_row.get("article_id"))
        _inject("video_project_id", raw_row.get("video_project_id"))
    elif ek == "PublishJob":
        _inject("job_id", pk_str)
        _inject("article_id", raw_row.get("article_id"))
        _inject("video_id", raw_row.get("video_id"))
        _inject("video_project_id", raw_row.get("video_id"))
        if raw_row.get("platform"):
            _inject("platforms", [str(raw_row["platform"])])
    elif ek == "EcosystemConnector":
        _inject("connector_id", pk_str)

    # Generic fallback across declared id_param_aliases
    for alias in (entity.id_param, *entity.id_param_aliases):
        if alias != "id" or "id" in schema_props:
            _inject(alias, pk_str)

    # 2. Semantic Topic & Title Context Injection
    topic_val = str(raw_row.get("topic") or instance["title"] or "").strip()
    _inject("topic", topic_val)
    _inject("topic_or_trend", topic_val)
    if tool_name != "import_to_omnicut_nle":
        _inject("title", instance["title"])

    return merged, injected


def act_on_entity_instance(
    entity_key: str,
    instance_id: str | int,
    tool_name: str,
    arguments: dict[str, Any] | None = None,
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Execute a bound atomic tool directly on a live EntityInstance with automatic PK & context injection."""
    found = fetch_raw_and_normalized_instance(entity_key, instance_id, db_path=db_path)
    if found is None:
        raise LookupError(f"未找到实体实例 @{entity_key}:{instance_id}")
    entity, raw_row, before_instance = found

    clean_tool = str(tool_name or "").strip()
    if not clean_tool:
        raise ValueError("tool_name 不能为空")

    from packages.agent_runtime.facade import get_tool_spec, invoke_tool_direct

    spec = get_tool_spec(clean_tool)
    if spec is None:
        raise KeyError(f"未找到已注册的原子工具: {clean_tool!r}")

    schema = spec.parameters_schema if isinstance(spec.parameters_schema, dict) else {}
    schema_props = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}

    merged_args, injected_args = _build_auto_injected_args(
        entity=entity,
        raw_row=raw_row,
        instance=before_instance,
        tool_name=clean_tool,
        schema_props=schema_props,
        caller_args=dict(arguments or {}),
    )

    invocation = invoke_tool_direct(
        clean_tool,
        merged_args,
        mode="ontology_instance_action",
    )

    refreshed = get_entity_instance(entity.entity_key, before_instance["instance_id"], db_path=db_path) or before_instance

    return {
        "ok": bool(invocation.get("ok", False)),
        "ref": before_instance["ref"],
        "entity_key": entity.entity_key,
        "instance_id": before_instance["instance_id"],
        "tool_name": clean_tool,
        "injected_arguments": injected_args,
        "effective_arguments": merged_args,
        "result": invocation.get("result"),
        "deliverables": invocation.get("deliverables", []),
        "duration_ms": invocation.get("duration_ms", 0.0),
        "error": invocation.get("error", ""),
        "refreshed_instance": refreshed,
    }
