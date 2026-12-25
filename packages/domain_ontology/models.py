"""Core typed meta-models for OmniMedia Studio's 6-Domain x 16-Entity Business Ontology."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class BusinessDomainSpec:
    """Formal specification of one of OmniMedia Studio's 6 macro business domains."""

    domain_key: str
    display_name: str
    label_zh: str
    label_en: str
    order: int
    accent_color: str
    studio_views: tuple[str, ...]
    description: str
    entity_keys: tuple[str, ...]

    def to_dict(
        self,
        *,
        entity_summaries: list[dict[str, Any]] | None = None,
        live_instance_count: int | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "domain_key": self.domain_key,
            "key": self.domain_key,
            "name": self.label_zh,
            "display_name": self.display_name,
            "label": self.label_zh,
            "label_zh": self.label_zh,
            "label_en": self.label_en,
            "order": self.order,
            "accent_color": self.accent_color,
            "studio_views": list(self.studio_views),
            "description": self.description,
            "entity_keys": list(self.entity_keys),
            "entity_count": len(self.entity_keys),
        }
        if entity_summaries is not None:
            payload["entities"] = entity_summaries
        if live_instance_count is not None:
            payload["live_instance_count"] = int(live_instance_count)
            payload["instance_count"] = int(live_instance_count)
        return payload


@dataclass(frozen=True)
class EntityFieldSpec:
    """Typed column/property schema metadata for an EntityModel."""

    name: str
    field_type: str
    label: str
    required: bool = False
    is_json: bool = False
    is_primary_key: bool = False
    foreign_entity: str = ""
    description: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "field_type": self.field_type,
            "label": self.label,
            "required": self.required,
            "is_json": self.is_json,
            "is_primary_key": self.is_primary_key,
            "foreign_entity": self.foreign_entity,
            "description": self.description,
        }


@dataclass(frozen=True)
class StateTransitionSpec:
    """Single valid lifecycle transition driven by a bound atomic tool."""

    from_state: str
    to_state: str
    trigger_tool: str
    label: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "from_state": self.from_state,
            "to_state": self.to_state,
            "trigger_tool": self.trigger_tool,
            "label": self.label,
        }


@dataclass(frozen=True)
class EntityStateMachineSpec:
    """Lifecycle state machine governing an EntityModel."""

    state_field: str
    states: tuple[str, ...]
    initial_state: str
    terminal_states: tuple[str, ...]
    transitions: tuple[StateTransitionSpec, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "state_field": self.state_field,
            "states": list(self.states),
            "initial_state": self.initial_state,
            "terminal_states": list(self.terminal_states),
            "transitions": [t.to_dict() for t in self.transitions],
        }


@dataclass(frozen=True)
class EntityRelationSpec:
    """Directed ontological ER & lineage relation connecting two EntityModels."""

    source_entity: str
    target_entity: str
    relation_type: str  # "1:N" | "N:1" | "N:M"
    via_field: str
    label: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_entity": self.source_entity,
            "target_entity": self.target_entity,
            "relation_type": self.relation_type,
            "via_field": self.via_field,
            "label": self.label,
        }


@dataclass(frozen=True)
class EntityModel:
    """Complete formal Ontology Entity definition mapped 1:1 to a live SQLite table."""

    entity_key: str
    display_name: str
    label_zh: str
    label_en: str
    domain_key: str
    table_name: str
    primary_key: str
    id_param: str
    id_param_aliases: tuple[str, ...]
    studio_view: str
    description: str
    fields: tuple[EntityFieldSpec, ...]
    state_machine: EntityStateMachineSpec
    relations: tuple[EntityRelationSpec, ...]
    explicit_bound_tools: tuple[str, ...]
    title_fields: tuple[str, ...] = ("title", "name", "topic")
    subtitle_fields: tuple[str, ...] = ("subtitle", "category", "platform")
    status_field: str = "status"
    flow_position: tuple[int, int] = (0, 0)
    search_columns: tuple[str, ...] = ("title",)
    aliases: tuple[str, ...] = field(default_factory=tuple)

    def to_dict(
        self,
        *,
        resolved_bound_tools: list[str] | None = None,
        bound_tool_specs: list[dict[str, Any]] | None = None,
        instance_count: int | None = None,
        latest_instance: dict[str, Any] | None = None,
        domain_label: str = "",
    ) -> dict[str, Any]:
        tools_list = list(resolved_bound_tools) if resolved_bound_tools is not None else list(self.explicit_bound_tools)
        payload: dict[str, Any] = {
            "entity_key": self.entity_key,
            "key": self.entity_key,
            "display_name": self.display_name,
            "label": self.label_zh,
            "label_zh": self.label_zh,
            "label_en": self.label_en,
            "domain_key": self.domain_key,
            "domain_label": domain_label,
            "table_name": self.table_name,
            "primary_key": self.primary_key,
            "id_param": self.id_param,
            "id_param_aliases": list(self.id_param_aliases),
            "studio_view": self.studio_view,
            "description": self.description,
            "mention_template": f"@{self.entity_key}:<id>",
            "latest_mention": f"@{self.entity_key}:latest",
            "fields": [f.to_dict() for f in self.fields],
            "field_count": len(self.fields),
            "state_machine": self.state_machine.to_dict(),
            "relations": [r.to_dict() for r in self.relations],
            "relation_count": len(self.relations),
            "bound_tools": tools_list,
            "bound_tool_count": len(tools_list),
            "flow_position": {"x": self.flow_position[0], "y": self.flow_position[1]},
        }
        if bound_tool_specs is not None:
            payload["bound_tool_specs"] = bound_tool_specs
        if instance_count is not None:
            payload["instance_count"] = int(instance_count)
            payload["count"] = int(instance_count)
        if latest_instance is not None:
            payload["latest_instance"] = latest_instance
        return payload


@dataclass(frozen=True)
class EntityInstance:
    """Normalized live database entity snapshot with bound tools and canonical @EntityKey:ID ref."""

    ref: str
    entity_key: str
    entity_label: str
    domain_key: str
    instance_id: str
    title: str
    subtitle: str
    status: str
    studio_view: str
    created_at: str
    updated_at: str
    metrics: dict[str, Any]
    summary: str
    properties: dict[str, Any]
    bound_tools: list[str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "ref": self.ref,
            "entity_key": self.entity_key,
            "entity_label": self.entity_label,
            "domain_key": self.domain_key,
            "instance_id": self.instance_id,
            "id": self.instance_id,
            "title": self.title,
            "subtitle": self.subtitle,
            "status": self.status,
            "studio_view": self.studio_view,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "metrics": dict(self.metrics),
            "summary": self.summary,
            "properties": dict(self.properties),
            "bound_tools": list(self.bound_tools),
        }
