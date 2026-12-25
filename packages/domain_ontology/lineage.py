"""Upstream & Downstream Live Instance Lineage Graph Traversal across all 16 SQLite Entity Tables."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

from packages.core.database import get_conn, rows_to_dicts

from .instance_resolver import (
    _table_exists,
    fetch_raw_and_normalized_instance,
    get_entity_instance,
    list_entity_instances,
)
from .models import EntityModel
from .registry import DOMAIN_BY_KEY, resolve_entity_bound_tools


def _extract_ref_ids(json_list: Any) -> list[int]:
    """Extract integer IDs from either `[1, 2]` or `[{"id": 1}, {"id": 2}]`."""
    if isinstance(json_list, str):
        try:
            json_list = json.loads(json_list)
        except json.JSONDecodeError:
            return []
    if not isinstance(json_list, list):
        return []
    out: list[int] = []
    for item in json_list:
        val = item.get("id") if isinstance(item, dict) else item
        if isinstance(val, int) and val > 0 and val not in out:
            out.append(val)
        elif isinstance(val, str) and val.isdigit() and int(val) > 0 and int(val) not in out:
            out.append(int(val))
    return out


def _safe_query_ids(
    conn: sqlite3.Connection,
    table_name: str,
    where_sql: str,
    params: tuple[Any, ...],
    limit: int = 5,
) -> list[int]:
    if not _table_exists(conn, table_name):
        return []
    try:
        rows = conn.execute(
            f"SELECT id FROM {table_name} WHERE {where_sql} ORDER BY id DESC LIMIT ?",
            (*params, limit),
        ).fetchall()
        return [int(r[0]) for r in rows if r and r[0] is not None]
    except sqlite3.OperationalError:
        return []


def _find_trinity_campaigns_linking(
    conn: sqlite3.Connection,
    *,
    article_id: int = 0,
    video_id: int = 0,
    topic: str = "",
) -> list[tuple[int, str]]:
    """Find `(campaign_id, link_via)` for TrinityCampaigns referencing an article_id, video_id, or topic."""
    if not _table_exists(conn, "trinity_campaigns"):
        return []
    try:
        rows = rows_to_dicts(conn.execute("SELECT * FROM trinity_campaigns ORDER BY id DESC LIMIT 30").fetchall())
    except sqlite3.OperationalError:
        return []

    matches: list[tuple[int, str]] = []
    for r in rows:
        cid = int(r.get("id") or 0)
        if cid <= 0:
            continue
        wc = r.get("wechat") if isinstance(r.get("wechat"), dict) else {}
        dy = r.get("douyin") if isinstance(r.get("douyin"), dict) else {}
        bl = r.get("bilibili") if isinstance(r.get("bilibili"), dict) else {}
        if article_id > 0 and int(wc.get("article_id") or 0) == article_id:
            matches.append((cid, "wechat_json.article_id"))
        elif video_id > 0 and int(dy.get("video_project_id") or 0) == video_id:
            matches.append((cid, "douyin_json.video_project_id"))
        elif video_id > 0 and int(bl.get("video_project_id") or 0) == video_id:
            matches.append((cid, "bilibili_json.video_project_id"))
        elif topic and str(r.get("title") or "").strip() and (
            str(r.get("title")).strip() == topic.strip()
            or str(r.get("source_trend_title") or "").strip() == topic.strip()
        ):
            matches.append((cid, "source_trend_title"))
    return matches


def build_instance_lineage_graph(
    entity: EntityModel,
    raw_row: dict[str, Any],
    focus_instance: dict[str, Any],
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Traverse live SQLite foreign keys and JSON references to build an upstream/downstream Lineage Graph."""
    nodes_by_ref: dict[str, dict[str, Any]] = {}
    role_by_ref: dict[str, str] = {}
    edges: list[dict[str, Any]] = []
    seen_edges: set[tuple[str, str, str]] = set()

    focus_ref = str(focus_instance["ref"])
    nodes_by_ref[focus_ref] = focus_instance
    role_by_ref[focus_ref] = "focus"

    def _add_linked(
        target_entity_key: str,
        target_id: str | int,
        *,
        role: str,
        direction: str,  # "upstream" (linked -> focus) or "downstream" (focus -> linked)
        anchor_ref: str,
        via_field: str,
        label: str,
    ) -> dict[str, Any] | None:
        if target_id in (None, "", 0, "0"):
            return None
        inst = get_entity_instance(target_entity_key, target_id, db_path=db_path)
        if inst is None:
            return None
        t_ref = str(inst["ref"])
        if t_ref == focus_ref:
            return inst
        if t_ref not in nodes_by_ref:
            nodes_by_ref[t_ref] = inst
            role_by_ref[t_ref] = role
        src_ref, dst_ref = (t_ref, anchor_ref) if direction == "upstream" else (anchor_ref, t_ref)
        edge_sig = (src_ref, dst_ref, via_field)
        if edge_sig not in seen_edges:
            seen_edges.add(edge_sig)
            edges.append(
                {
                    "id": f"lin-{len(edges) + 1}-{src_ref.lstrip('@').replace(':', '_')}-{dst_ref.lstrip('@').replace(':', '_')}",
                    "source": src_ref,
                    "target": dst_ref,
                    "label": label,
                    "via_field": via_field,
                    "animated": True,
                }
            )
        return inst

    ek = entity.entity_key
    pk_str = str(focus_instance["instance_id"])
    pk_int = int(pk_str) if pk_str.isdigit() else 0

    try:
        with get_conn(db_path) as conn:
            if ek == "TrinityCampaign":
                trend_title = str(raw_row.get("source_trend_title") or raw_row.get("title") or "").strip()
                if trend_title and _table_exists(conn, "omni_trends"):
                    t_ids = _safe_query_ids(
                        conn,
                        "omni_trends",
                        "title = ? OR title LIKE ?",
                        (trend_title, f"%{trend_title[:10]}%"),
                        limit=2,
                    )
                    for tid in t_ids:
                        _add_linked("HotTrend", tid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_trend_title", label="对标热榜源")

                if trend_title and _table_exists(conn, "topic_dossiers"):
                    d_ids = _safe_query_ids(
                        conn,
                        "topic_dossiers",
                        "topic = ? OR topic LIKE ?",
                        (trend_title, f"%{trend_title[:10]}%"),
                        limit=2,
                    )
                    for did in d_ids:
                        _add_linked("TopicDossier", did, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="evidence_json", label="横纵证据支撑")

                wc = raw_row.get("wechat") if isinstance(raw_row.get("wechat"), dict) else {}
                dy = raw_row.get("douyin") if isinstance(raw_row.get("douyin"), dict) else {}
                bl = raw_row.get("bilibili") if isinstance(raw_row.get("bilibili"), dict) else {}

                aid = int(wc.get("article_id") or 0)
                if aid > 0:
                    art_inst = _add_linked("EditorialArticle", aid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="wechat_json.article_id", label="微信公众号深度长文")
                    if art_inst:
                        for cid in _safe_query_ids(conn, "content_calendar", "article_id = ?", (aid,), limit=3):
                            _add_linked("CalendarCard", cid, role="downstream_2", direction="downstream", anchor_ref=art_inst["ref"], via_field="article_id", label="排期看板")
                        for jid in _safe_query_ids(conn, "publish_jobs", "article_id = ?", (aid,), limit=3):
                            _add_linked("PublishJob", jid, role="downstream_2", direction="downstream", anchor_ref=art_inst["ref"], via_field="article_id", label="分发任务")

                dy_vid = int(dy.get("video_project_id") or 0)
                if dy_vid > 0:
                    _add_linked("VideoProject", dy_vid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="douyin_json.video_project_id", label="抖音 9:16 短视频工程")

                bl_vid = int(bl.get("video_project_id") or 0)
                if bl_vid > 0:
                    _add_linked("VideoProject", bl_vid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="bilibili_json.video_project_id", label="B站 16:9 分章节长视频")

                for nle_id in _safe_query_ids(
                    conn,
                    "omnicut_projects",
                    "source_type LIKE 'trinity%' AND source_ref_id = ?",
                    (pk_str,),
                    limit=4,
                ):
                    _add_linked("OmniCutTimeline", nle_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="source_ref_id", label="五轨 NLE 精剪时间轴")

            elif ek == "EditorialArticle":
                did = int(raw_row.get("dossier_id") or 0)
                if did > 0:
                    _add_linked("TopicDossier", did, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="dossier_id", label="证据档案来源")
                dis_id = int(raw_row.get("disassembly_id") or 0)
                if dis_id > 0:
                    _add_linked("ViralDisassembly", dis_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="disassembly_id", label="爆款骨架拆解源")
                for cid, via in _find_trinity_campaigns_linking(conn, article_id=pk_int):
                    camp_inst = _add_linked("TrinityCampaign", cid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field=via, label="所属一源三端战役")
                    if camp_inst:
                        for nle_id in _safe_query_ids(conn, "omnicut_projects", "source_type LIKE 'trinity%' AND source_ref_id = ?", (str(cid),), limit=3):
                            _add_linked("OmniCutTimeline", nle_id, role="downstream_2", direction="downstream", anchor_ref=camp_inst["ref"], via_field="source_ref_id", label="同战役五轨时间轴")

                for vid in _safe_query_ids(conn, "video_projects", "article_id = ?", (pk_int,), limit=4):
                    v_inst = _add_linked("VideoProject", vid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="article_id", label="衍生视频工程")
                    if v_inst:
                        for nle_id in _safe_query_ids(conn, "omnicut_projects", "source_type IN ('video_project', 'video') AND source_ref_id = ?", (str(vid),), limit=2):
                            _add_linked("OmniCutTimeline", nle_id, role="downstream_2", direction="downstream", anchor_ref=v_inst["ref"], via_field="source_ref_id", label="导入五轨时间轴")

                for cal_id in _safe_query_ids(conn, "content_calendar", "article_id = ?", (pk_int,), limit=4):
                    _add_linked("CalendarCard", cal_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="article_id", label="排期看板卡片")

                for job_id in _safe_query_ids(conn, "publish_jobs", "article_id = ?", (pk_int,), limit=5):
                    _add_linked("PublishJob", job_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="article_id", label="平台分发任务")

            elif ek == "VideoProject":
                aid = int(raw_row.get("article_id") or 0)
                if aid > 0:
                    _add_linked("EditorialArticle", aid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="article_id", label="源专栏长文")
                did = int(raw_row.get("dossier_id") or 0)
                if did > 0:
                    _add_linked("TopicDossier", did, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="dossier_id", label="源证据档案")
                dis_id = int(raw_row.get("disassembly_id") or 0)
                if dis_id > 0:
                    _add_linked("ViralDisassembly", dis_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="disassembly_id", label="源分镜拆解单")

                linked_camps = _find_trinity_campaigns_linking(conn, video_id=pk_int)
                for cid, via in linked_camps:
                    _add_linked("TrinityCampaign", cid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field=via, label="所属一源三端战役")
                    sub_type = "trinity_bilibili" if "bilibili" in via else "trinity_douyin"
                    for nle_id in _safe_query_ids(conn, "omnicut_projects", "source_type = ? AND source_ref_id = ?", (sub_type, str(cid)), limit=2):
                        _add_linked("OmniCutTimeline", nle_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="source_ref_id", label="对应五轨 NLE 时间轴")

                for nle_id in _safe_query_ids(conn, "omnicut_projects", "source_type IN ('video_project', 'video') AND source_ref_id = ?", (pk_str,), limit=3):
                    _add_linked("OmniCutTimeline", nle_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="source_ref_id", label="导入五轨时间轴")

                for cal_id in _safe_query_ids(conn, "content_calendar", "video_project_id = ?", (pk_int,), limit=4):
                    _add_linked("CalendarCard", cal_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="video_project_id", label="排期看板卡片")

                for job_id in _safe_query_ids(conn, "publish_jobs", "video_id = ?", (pk_int,), limit=5):
                    _add_linked("PublishJob", job_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="video_id", label="视频分发任务")

            elif ek == "OmniCutTimeline":
                stype = str(raw_row.get("source_type") or "").strip().lower()
                sref = str(raw_row.get("source_ref_id") or "").strip()
                if stype.startswith("trinity") and sref.isdigit():
                    cid = int(sref)
                    camp_found = fetch_raw_and_normalized_instance("TrinityCampaign", cid, db_path=db_path)
                    if camp_found:
                        _, camp_raw, camp_inst = camp_found
                        _add_linked("TrinityCampaign", cid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_ref_id", label="来源一源三端战役")
                        wc = camp_raw.get("wechat") if isinstance(camp_raw.get("wechat"), dict) else {}
                        dy = camp_raw.get("douyin") if isinstance(camp_raw.get("douyin"), dict) else {}
                        bl = camp_raw.get("bilibili") if isinstance(camp_raw.get("bilibili"), dict) else {}
                        if int(wc.get("article_id") or 0) > 0:
                            _add_linked("EditorialArticle", int(wc["article_id"]), role="upstream", direction="upstream", anchor_ref=camp_inst["ref"], via_field="wechat_json.article_id", label="同源公众号专栏稿")
                        vid_key = int(bl.get("video_project_id") or 0) if "bili" in stype else int(dy.get("video_project_id") or 0)
                        if vid_key > 0:
                            _add_linked("VideoProject", vid_key, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="video_project_id", label="来源视频合成工程")
                elif stype in ("video_project", "video") and sref.isdigit():
                    vp_inst = _add_linked("VideoProject", int(sref), role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_ref_id", label="来源视频合成工程")
                    if vp_inst and int((vp_inst.get("properties") or {}).get("article_id") or 0) > 0:
                        _add_linked("EditorialArticle", int(vp_inst["properties"]["article_id"]), role="upstream", direction="upstream", anchor_ref=vp_inst["ref"], via_field="article_id", label="源专栏长文")
                elif stype in ("media_asset", "asset") and sref.isdigit():
                    _add_linked("MediaAsset", int(sref), role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_ref_id", label="来源原始素材")

                _add_linked("EcosystemConnector", "pyjianying_vectcut", role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="jianying_zip_path", label="剪映/达芬奇开放互导引擎")

            elif ek == "TopicDossier":
                for tid in _extract_ref_ids(raw_row.get("trend_refs") or raw_row.get("trend_refs_json"))[:4]:
                    _add_linked("HotTrend", tid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="trend_refs_json", label="引用热榜信号")
                for ai_id in _extract_ref_ids(raw_row.get("ai_item_ids") or raw_row.get("ai_item_ids_json"))[:4]:
                    _add_linked("AihotSignal", ai_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="ai_item_ids_json", label="引用 AIHOT 一手情报")
                for sc_id in _extract_ref_ids(raw_row.get("article_refs") or raw_row.get("article_refs_json"))[:3]:
                    _add_linked("ScrapedArticle", sc_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="article_refs_json", label="引用外部去噪样文")
                for dis_id in _extract_ref_ids(raw_row.get("disassembly_refs") or raw_row.get("disassembly_refs_json"))[:3]:
                    _add_linked("ViralDisassembly", dis_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="disassembly_refs_json", label="引用爆款基因拆解")

                for aid in _safe_query_ids(conn, "articles", "dossier_id = ?", (pk_int,), limit=4):
                    _add_linked("EditorialArticle", aid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="dossier_id", label="衍生专栏长文")
                for vid in _safe_query_ids(conn, "video_projects", "dossier_id = ?", (pk_int,), limit=4):
                    _add_linked("VideoProject", vid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="dossier_id", label="衍生视频工程")
                for cid, via in _find_trinity_campaigns_linking(conn, topic=str(raw_row.get("topic") or "")):
                    _add_linked("TrinityCampaign", cid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field=via, label="支撑一源三端战役")

            elif ek == "ViralDisassembly":
                ttype = str(raw_row.get("target_type") or "").lower()
                sref_id = int(raw_row.get("source_ref_id") or 0)
                if sref_id > 0:
                    if ttype == "video":
                        _add_linked("MediaAsset", sref_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_ref_id", label="被拆解原始视频")
                    else:
                        _add_linked("ScrapedArticle", sref_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_ref_id", label="被拆解外部样文")

                for aid in _safe_query_ids(conn, "articles", "disassembly_id = ?", (pk_int,), limit=4):
                    _add_linked("EditorialArticle", aid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="disassembly_id", label="反同质化重写长文")
                for vid in _safe_query_ids(conn, "video_projects", "disassembly_id = ?", (pk_int,), limit=4):
                    _add_linked("VideoProject", vid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="disassembly_id", label="分镜复刻短视频")

            elif ek == "MediaAsset":
                _add_linked("EcosystemConnector", "ytdlp_sdk", role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_url", label="yt-dlp 提取引擎")
                for bid in _safe_query_ids(conn, "broll_library", "media_asset_id = ?", (pk_int,), limit=5):
                    _add_linked("BrollClip", bid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="media_asset_id", label="切片入库空镜")
                for did in _safe_query_ids(conn, "viral_disassemblies", "target_type = 'video' AND source_ref_id = ?", (pk_int,), limit=3):
                    _add_linked("ViralDisassembly", did, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="source_ref_id", label="短视频节奏拆解")

            elif ek == "BrollClip":
                maid = int(raw_row.get("media_asset_id") or 0)
                if maid > 0:
                    _add_linked("MediaAsset", maid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="media_asset_id", label="来源原始视频资产")

            elif ek == "ScrapedArticle":
                sname = str(raw_row.get("source_name") or "").strip()
                if sname:
                    for sid in _safe_query_ids(conn, "creator_subscriptions", "name = ? OR category = ?", (sname, sname), limit=2):
                        _add_linked("CreatorSubscription", sid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="source_name", label="来源创作者订阅源")
                for did in _safe_query_ids(conn, "viral_disassemblies", "target_type = 'article' AND source_ref_id = ?", (pk_int,), limit=3):
                    _add_linked("ViralDisassembly", did, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="source_ref_id", label="爆款结构拆解单")

            elif ek == "HotTrend":
                for cid, via in _find_trinity_campaigns_linking(conn, topic=str(raw_row.get("title") or "")):
                    _add_linked("TrinityCampaign", cid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field=via, label="立项一源三端战役")
                for did in _safe_query_ids(conn, "topic_dossiers", "trend_refs_json LIKE ?", (f"%\"id\": {pk_int}%",), limit=3):
                    _add_linked("TopicDossier", did, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="trend_refs_json", label="收录进证据档案")

            elif ek == "AihotSignal":
                clid = int(raw_row.get("cluster_id") or 0)
                if clid > 0:
                    _add_linked("SignalCluster", clid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="cluster_id", label="所属事件聚类")
                for did in _safe_query_ids(conn, "topic_dossiers", "ai_item_ids_json LIKE ?", (f"%{pk_int}%",), limit=3):
                    _add_linked("TopicDossier", did, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="ai_item_ids_json", label="支撑主题证据档案")

            elif ek == "SignalCluster":
                prim_id = int(raw_row.get("primary_item_id") or 0)
                if prim_id > 0:
                    _add_linked("AihotSignal", prim_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="primary_item_id", label="主报道情报")
                for iid in _safe_query_ids(conn, "ai_items", "cluster_id = ?", (pk_int,), limit=5):
                    _add_linked("AihotSignal", iid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="cluster_id", label="聚合子情报")

            elif ek == "CreatorSubscription":
                sname = str(raw_row.get("name") or "").strip()
                if sname:
                    for sc_id in _safe_query_ids(conn, "scraped_articles", "source_name = ? OR title LIKE ?", (sname, f"%{sname[:8]}%"), limit=3):
                        _add_linked("ScrapedArticle", sc_id, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="source_name", label="同步抽取样文")

            elif ek == "CalendarCard":
                aid = int(raw_row.get("article_id") or 0)
                vid = int(raw_row.get("video_project_id") or 0)
                if aid > 0:
                    _add_linked("EditorialArticle", aid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="article_id", label="排期绑定长文")
                    for jid in _safe_query_ids(conn, "publish_jobs", "article_id = ?", (aid,), limit=3):
                        _add_linked("PublishJob", jid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="article_id", label="派发分发任务")
                if vid > 0:
                    _add_linked("VideoProject", vid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="video_project_id", label="排期绑定视频")
                    for jid in _safe_query_ids(conn, "publish_jobs", "video_id = ?", (vid,), limit=3):
                        _add_linked("PublishJob", jid, role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="video_id", label="派发视频发布任务")

            elif ek == "PublishJob":
                aid = int(raw_row.get("article_id") or 0)
                vid = int(raw_row.get("video_id") or 0)
                if aid > 0:
                    _add_linked("EditorialArticle", aid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="article_id", label="发布源长文")
                    for cal_id in _safe_query_ids(conn, "content_calendar", "article_id = ?", (aid,), limit=2):
                        _add_linked("CalendarCard", cal_id, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="article_id", label="关联排期卡片")
                if vid > 0:
                    _add_linked("VideoProject", vid, role="upstream", direction="upstream", anchor_ref=focus_ref, via_field="video_id", label="发布源视频")
                _add_linked("EcosystemConnector", "social_auto_upload_postiz", role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="platform", label="Postiz/五端发布引擎")

            elif ek == "EcosystemConnector":
                cid_lower = pk_str.lower()
                if any(k in cid_lower for k in ("ytdlp", "douyin", "mediacrawler")):
                    for ma in list_entity_instances("MediaAsset", limit=2, db_path=db_path):
                        _add_linked("MediaAsset", ma["instance_id"], role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="connector_id", label="采集入库音视频素材")
                elif any(k in cid_lower for k in ("storm", "ollama")):
                    for td in list_entity_instances("TopicDossier", limit=2, db_path=db_path):
                        _add_linked("TopicDossier", td["instance_id"], role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="connector_id", label="推理生成证据档案")
                elif any(k in cid_lower for k in ("jianying", "moneyprinter", "cosyvoice", "musetalk", "comfyui")):
                    for oc in list_entity_instances("OmniCutTimeline", limit=2, db_path=db_path):
                        _add_linked("OmniCutTimeline", oc["instance_id"], role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="connector_id", label="渲染/草稿交换工程")
                else:
                    for pj in list_entity_instances("PublishJob", limit=2, db_path=db_path):
                        _add_linked("PublishJob", pj["instance_id"], role="downstream", direction="downstream", anchor_ref=focus_ref, via_field="connector_id", label="矩阵编排发布任务")
    except sqlite3.OperationalError:
        pass

    # Position React Flow lineage nodes cleanly across 4 horizontal columns by role
    col_x = {"upstream": 60, "focus": 420, "downstream": 780, "downstream_2": 1120}
    col_counts = {"upstream": 0, "focus": 0, "downstream": 0, "downstream_2": 0}

    flow_nodes: list[dict[str, Any]] = []
    upstream_list: list[dict[str, Any]] = []
    downstream_list: list[dict[str, Any]] = []

    for n_ref, inst in nodes_by_ref.items():
        role = role_by_ref.get(n_ref, "downstream")
        row_idx = col_counts.get(role, 0)
        col_counts[role] = row_idx + 1
        x = col_x.get(role, 780)
        y = 180 if role == "focus" else (50 + row_idx * 115)
        is_focus = n_ref == focus_ref

        summary_card = {
            "ref": n_ref,
            "entity_key": inst["entity_key"],
            "entity_label": inst["entity_label"],
            "domain_key": inst["domain_key"],
            "instance_id": inst["instance_id"],
            "title": inst["title"],
            "status": inst["status"],
            "studio_view": inst["studio_view"],
            "role": role,
        }
        if role == "upstream":
            upstream_list.append(summary_card)
        elif not is_focus:
            downstream_list.append(summary_card)

        flow_nodes.append(
            {
                "id": n_ref,
                "type": "default",
                "position": {"x": x, "y": y},
                "ref": n_ref,
                "entity_key": inst["entity_key"],
                "instance_id": inst["instance_id"],
                "title": inst["title"],
                "status": inst["status"],
                "studio_view": inst["studio_view"],
                "role": role,
                "is_focus": is_focus,
                "data": {
                    "label": f"{n_ref} · {str(inst['title'])[:26]}",
                    **summary_card,
                    "is_focus": is_focus,
                },
            }
        )

    return {
        "focus_ref": focus_ref,
        "nodes": flow_nodes,
        "edges": edges,
        "node_count": len(flow_nodes),
        "edge_count": len(edges),
        "upstream": upstream_list,
        "downstream": downstream_list,
    }


def get_entity_instance_detail(
    entity_key: str,
    instance_id: str | int,
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Return a live `EntityInstance` enriched with schema metadata, bound tool specs, and full Lineage Graph."""
    found = fetch_raw_and_normalized_instance(entity_key, instance_id, db_path=db_path)
    if found is None:
        return None
    entity, raw_row, norm_inst = found
    dom = DOMAIN_BY_KEY[entity.domain_key]
    bound_names, bound_specs = resolve_entity_bound_tools(entity)
    lineage = build_instance_lineage_graph(entity, raw_row, norm_inst, db_path=db_path)

    return {
        **norm_inst,
        "instance": norm_inst,
        "entity_schema": entity.to_dict(
            resolved_bound_tools=bound_names,
            bound_tool_specs=bound_specs,
            domain_label=dom.label_zh,
        ),
        "bound_tool_specs": bound_specs,
        "lineage": lineage,
    }
