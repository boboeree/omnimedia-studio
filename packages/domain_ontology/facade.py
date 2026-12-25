"""Unified public Facade for `packages.domain_ontology` (`业务域 → 实体模型 → 实时数据实例 → 绑定原子工具与血缘图谱`)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .instance_resolver import (
    act_on_entity_instance,
    count_all_entity_instances,
    count_entity_instances,
    get_entity_instance,
    list_entity_instances,
    parse_mention_tokens,
    resolve_entity_mentions,
)
from .lineage import build_instance_lineage_graph, get_entity_instance_detail
from .models import (
    BusinessDomainSpec,
    EntityFieldSpec,
    EntityInstance,
    EntityModel,
    EntityRelationSpec,
    EntityStateMachineSpec,
    StateTransitionSpec,
)
from .registry import (
    BUSINESS_DOMAINS,
    DOMAIN_BY_KEY,
    ENTITY_BY_KEY,
    ENTITY_MODELS,
    build_er_flow_graph,
    collect_all_entity_relations,
    get_registered_tools_index,
    get_symmetric_relations_for_entity,
    resolve_entity_bound_tools,
    resolve_entity_model,
)


def _serialize_entity_model(
    entity: EntityModel,
    *,
    counts: dict[str, int] | None = None,
    tools_index: dict[str, dict[str, Any]] | None = None,
    include_latest_preview: bool = False,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    dom = DOMAIN_BY_KEY[entity.domain_key]
    bound_names, bound_specs = resolve_entity_bound_tools(entity, tools_index)
    cnt = (
        int(counts.get(entity.entity_key, 0))
        if counts is not None
        else count_entity_instances(entity, db_path=db_path)
    )
    latest_inst: dict[str, Any] | None = None
    if include_latest_preview and cnt > 0:
        sample = list_entity_instances(entity.entity_key, limit=1, db_path=db_path)
        if sample:
            s0 = sample[0]
            latest_inst = {
                "ref": s0["ref"],
                "instance_id": s0["instance_id"],
                "title": s0["title"],
                "status": s0["status"],
                "updated_at": s0["updated_at"],
            }

    payload = entity.to_dict(
        resolved_bound_tools=bound_names,
        bound_tool_specs=bound_specs,
        instance_count=cnt,
        latest_instance=latest_inst,
        domain_label=dom.label_zh,
    )
    symmetric_rels = get_symmetric_relations_for_entity(entity.entity_key)
    payload["relations"] = symmetric_rels
    payload["relation_count"] = len(symmetric_rels)
    return payload


def list_business_domains(*, db_path: Path | str | None = None) -> list[dict[str, Any]]:
    """Return all 6 Business Domains hydrated with their EntityModel summaries and live SQLite row counts."""
    counts = count_all_entity_instances(db_path=db_path)
    tools_idx = get_registered_tools_index()
    domains_out: list[dict[str, Any]] = []

    for dom in BUSINESS_DOMAINS:
        ent_summaries: list[dict[str, Any]] = []
        dom_total = 0
        for ek in dom.entity_keys:
            ent = ENTITY_BY_KEY[ek]
            cnt = int(counts.get(ek, 0))
            dom_total += cnt
            b_names, _ = resolve_entity_bound_tools(ent, tools_idx)
            ent_summaries.append(
                {
                    "entity_key": ent.entity_key,
                    "display_name": ent.display_name,
                    "label_zh": ent.label_zh,
                    "table_name": ent.table_name,
                    "primary_key": ent.primary_key,
                    "studio_view": ent.studio_view,
                    "instance_count": cnt,
                    "bound_tool_count": len(b_names),
                    "bound_tools": b_names,
                }
            )
        domains_out.append(
            dom.to_dict(
                entity_summaries=ent_summaries,
                live_instance_count=dom_total,
            )
        )
    return domains_out


def list_entity_models(
    domain_key: str = "",
    *,
    include_latest_preview: bool = False,
    db_path: Path | str | None = None,
) -> list[dict[str, Any]]:
    """Return all 16 formal EntityModels (or filtered by `domain_key`) with schema, state machine, relations & bound tools."""
    clean_dom = str(domain_key or "").strip()
    counts = count_all_entity_instances(db_path=db_path)
    tools_idx = get_registered_tools_index()

    models = [
        e for e in ENTITY_MODELS
        if not clean_dom or e.domain_key == clean_dom
    ]
    return [
        _serialize_entity_model(
            ent,
            counts=counts,
            tools_index=tools_idx,
            include_latest_preview=include_latest_preview,
            db_path=db_path,
        )
        for ent in models
    ]


def get_entity_model(
    entity_key: str,
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any] | None:
    """Return full schema metadata, state machine, relations, bound tools, and live count for one EntityModel."""
    ent = resolve_entity_model(entity_key)
    if ent is None:
        return None
    tools_idx = get_registered_tools_index()
    cnt = count_entity_instances(ent, db_path=db_path)
    return _serialize_entity_model(
        ent,
        counts={ent.entity_key: cnt},
        tools_index=tools_idx,
        include_latest_preview=True,
        db_path=db_path,
    )


def get_ontology_overview(*, db_path: Path | str | None = None) -> dict[str, Any]:
    """Return the complete 6-Domain x 16-Entity Ontology Overview, live SQLite counts, and React Flow ER graph."""
    counts = count_all_entity_instances(db_path=db_path)
    tools_idx = get_registered_tools_index()

    entities_out = [
        _serialize_entity_model(
            ent,
            counts=counts,
            tools_index=tools_idx,
            include_latest_preview=True,
            db_path=db_path,
        )
        for ent in ENTITY_MODELS
    ]

    domains_out: list[dict[str, Any]] = []
    entity_dict_by_key = {e["entity_key"]: e for e in entities_out}
    for dom in BUSINESS_DOMAINS:
        dom_entities = [entity_dict_by_key[ek] for ek in dom.entity_keys if ek in entity_dict_by_key]
        dom_live_total = sum(int(e["instance_count"]) for e in dom_entities)
        domains_out.append(
            dom.to_dict(
                entity_summaries=dom_entities,
                live_instance_count=dom_live_total,
            )
        )

    unique_bound_tools: set[str] = set()
    for ent_dict in entities_out:
        for tn in ent_dict.get("bound_tools") or []:
            unique_bound_tools.add(str(tn))

    er_graph = build_er_flow_graph(instance_counts=counts, tools_index=tools_idx)
    total_live_instances = sum(int(v) for v in counts.values())

    return {
        "ok": True,
        "architecture_name": "业务域 → 实体模型 → 实时数据实例 → 绑定原子工具与血缘图谱",
        "domain_count": len(domains_out),
        "total_domains": len(domains_out),
        "entity_count": len(entities_out),
        "total_entities": len(entities_out),
        "total_live_instances": total_live_instances,
        "total_bound_tools": len(unique_bound_tools),
        "total_relations": er_graph["edge_count"],
        "mention_syntax": "@EntityKey:InstanceID | @EntityKey:latest",
        "sample_mentions": [
            "@TrinityCampaign:1",
            "@EditorialArticle:latest",
            "@OmniCutTimeline:1",
            "@HotTrend:latest",
            "@EcosystemConnector:yt_dlp",
        ],
        "instance_counts": counts,
        "domains": domains_out,
        "entities": entities_out,
        "er_graph": er_graph,
        "nodes": er_graph["nodes"],
        "edges": er_graph["edges"],
    }


def list_business_domains_and_entities(
    domain_key: str = "",
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Tool-friendly summary returning 6 domains and 16 entities (optionally filtered by `domain_key`)."""
    overview = get_ontology_overview(db_path=db_path)
    clean_dom = str(domain_key or "").strip()
    if clean_dom:
        filtered_domains = [d for d in overview["domains"] if d["domain_key"] == clean_dom]
        filtered_entities = [e for e in overview["entities"] if e["domain_key"] == clean_dom]
        return {
            "ok": True,
            "domain_filter": clean_dom,
            "domain_count": len(filtered_domains),
            "entity_count": len(filtered_entities),
            "domains": filtered_domains,
            "entities": filtered_entities,
        }
    return overview


def query_entity_instances(
    entity_key: str,
    q: str = "",
    limit: int = 30,
    *,
    db_path: Path | str | None = None,
) -> dict[str, Any]:
    """Tool-friendly wrapper around `list_entity_instances` returning envelope + canonical entity metadata."""
    ent = resolve_entity_model(entity_key)
    if ent is None:
        raise KeyError(f"未知的业务实体模型: {entity_key!r}")
    items = list_entity_instances(ent.entity_key, q=q, limit=limit, db_path=db_path)
    total = count_entity_instances(ent, db_path=db_path)
    return {
        "ok": True,
        "entity_key": ent.entity_key,
        "entity_label": ent.display_name,
        "domain_key": ent.domain_key,
        "table_name": ent.table_name,
        "studio_view": ent.studio_view,
        "query": q,
        "count": len(items),
        "total_count": total,
        "instances": items,
    }


def export_mcp_ontology_resources(*, db_path: Path | str | None = None) -> list[dict[str, Any]]:
    """Export all 16 EntityModels as standard MCP `2024-11-05` `resources/list` descriptors."""
    counts = count_all_entity_instances(db_path=db_path)
    resources: list[dict[str, Any]] = [
        {
            "uri": "ontology://omnimedia/overview",
            "name": "OmniMedia 6-Domain x 16-Entity Business Ontology Overview",
            "description": "6 大业务域、16 个核心实体模型、ER 关系图与实时 SQLite 实例统计总览",
            "mimeType": "application/json",
        }
    ]
    for ent in ENTITY_MODELS:
        cnt = int(counts.get(ent.entity_key, 0))
        resources.append(
            {
                "uri": f"ontology://entities/{ent.entity_key}",
                "name": f"{ent.display_name} [{cnt} instances]",
                "description": f"{ent.description} (SQLite table: {ent.table_name}, studio: {ent.studio_view})",
                "mimeType": "application/json",
            }
        )
    return resources


__all__ = [
    "BUSINESS_DOMAINS",
    "ENTITY_MODELS",
    "DOMAIN_BY_KEY",
    "ENTITY_BY_KEY",
    "BusinessDomainSpec",
    "EntityFieldSpec",
    "StateTransitionSpec",
    "EntityStateMachineSpec",
    "EntityRelationSpec",
    "EntityModel",
    "EntityInstance",
    "resolve_entity_model",
    "resolve_entity_bound_tools",
    "collect_all_entity_relations",
    "build_er_flow_graph",
    "count_entity_instances",
    "count_all_entity_instances",
    "list_business_domains",
    "list_entity_models",
    "get_entity_model",
    "get_ontology_overview",
    "list_business_domains_and_entities",
    "list_entity_instances",
    "query_entity_instances",
    "get_entity_instance",
    "get_entity_instance_detail",
    "build_instance_lineage_graph",
    "parse_mention_tokens",
    "resolve_entity_mentions",
    "act_on_entity_instance",
    "export_mcp_ontology_resources",
]
