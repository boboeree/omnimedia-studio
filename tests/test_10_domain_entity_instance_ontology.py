"""Test 10: Formal 6-Domain x 16-Entity Business Ontology, Live SQLite Instances, Lineage Graph & Bound-Tool Execution."""

from __future__ import annotations

from collections import deque
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from apps.api.routers.ontology import router as ontology_router
from packages.agent_runtime.facade import list_registered_tools
from packages.core.database import get_conn, init_db
from packages.domain_ontology.facade import (
    act_on_entity_instance,
    count_all_entity_instances,
    export_mcp_ontology_resources,
    get_entity_instance_detail,
    get_ontology_overview,
    list_entity_instances,
    resolve_entity_mentions,
)
from packages.ecosystem_connectors.storage import ensure_connector_tables
from packages.flagship_trinity.storage import ensure_trinity_tables
from packages.media_harvester.storage_repo import ensure_harvester_tables
from packages.omnicut_nle.storage import ensure_omnicut_tables

EXPECTED_DOMAIN_ENTITIES: dict[str, list[tuple[str, str, str, str, str]]] = {
    "intelligence_domain": [
        ("HotTrend", "omni_trends", "id", "radar", "trend_id"),
        ("AihotSignal", "ai_items", "id", "aihot", "item_id"),
        ("SignalCluster", "ai_clusters", "id", "aihot", "cluster_id"),
        ("CreatorSubscription", "creator_subscriptions", "id", "extractor", "subscription_id"),
    ],
    "asset_domain": [
        ("MediaAsset", "media_assets", "id", "harvester", "asset_id"),
        ("BrollClip", "broll_library", "id", "harvester", "broll_id"),
    ],
    "campaign_research_domain": [
        ("TopicDossier", "topic_dossiers", "id", "replicator", "dossier_id"),
        ("ViralDisassembly", "viral_disassemblies", "id", "replicator", "disassembly_id"),
        ("TrinityCampaign", "trinity_campaigns", "id", "trinity", "campaign_id"),
    ],
    "editorial_visual_domain": [
        ("EditorialArticle", "articles", "id", "editorial", "article_id"),
        ("ScrapedArticle", "scraped_articles", "id", "extractor", "scraped_id"),
    ],
    "nle_av_domain": [
        ("VideoProject", "video_projects", "id", "video", "video_id"),
        ("OmniCutTimeline", "omnicut_projects", "id", "omnicut", "project_id"),
    ],
    "distribution_ecosystem_domain": [
        ("CalendarCard", "content_calendar", "id", "calendar", "entry_id"),
        ("PublishJob", "publish_jobs", "id", "publisher", "job_id"),
        ("EcosystemConnector", "ecosystem_connectors", "connector_id", "connectors", "connector_id"),
    ],
}

REQUIRED_INSTANCE_KEYS = {
    "ref",
    "entity_key",
    "entity_label",
    "domain_key",
    "instance_id",
    "title",
    "subtitle",
    "status",
    "studio_view",
    "created_at",
    "updated_at",
    "metrics",
    "summary",
    "properties",
    "bound_tools",
}


def _ensure_all_16_tables() -> None:
    init_db()
    ensure_harvester_tables()
    ensure_trinity_tables()
    ensure_omnicut_tables()
    ensure_connector_tables()


def _get_ontology_test_app() -> FastAPI:
    """Use `apps.api.main.app` when `/api/ontology` is wired, else a local FastAPI app mounting `ontology_router`."""
    try:
        from apps.api.main import app as main_app

        mounted_paths = {getattr(r, "path", "") for r in main_app.routes}
        if "/api/ontology/overview" in mounted_paths:
            return main_app
    except Exception:
        pass

    local_app = FastAPI(title="OmniMedia Ontology Test Host")
    local_app.include_router(ontology_router)
    return local_app


def test_six_domains_sixteen_entities_schema_sqlite_columns_and_connected_er_graph() -> None:
    _ensure_all_16_tables()
    app = _get_ontology_test_app()
    registered_tool_names = {str(t["name"]) for t in list_registered_tools(include_schema=False)}

    with TestClient(app) as client:
        ov_resp = client.get("/api/ontology/overview")
        assert ov_resp.status_code == 200, ov_resp.text
        overview = ov_resp.json()

        assert overview["ok"] is True
        assert overview["domain_count"] == 6
        assert overview["entity_count"] == 16
        assert overview["total_bound_tools"] >= 45
        assert overview["total_live_instances"] >= 16

        domains = overview["domains"]
        assert [d["domain_key"] for d in domains] == list(EXPECTED_DOMAIN_ENTITIES.keys())

        entities_by_key = {e["entity_key"]: e for e in overview["entities"]}
        assert len(entities_by_key) == 16

        with get_conn() as conn:
            for dom_key, expected_specs in EXPECTED_DOMAIN_ENTITIES.items():
                for ek, table_name, pk, view, id_param in expected_specs:
                    assert ek in entities_by_key, f"Missing EntityModel {ek}"
                    ent = entities_by_key[ek]
                    assert ent["domain_key"] == dom_key
                    assert ent["table_name"] == table_name
                    assert ent["primary_key"] == pk
                    assert ent["studio_view"] == view
                    assert ent["id_param"] == id_param
                    assert id_param in ent["id_param_aliases"]

                    # Verify every declared field exists 100% accurately in live SQLite PRAGMA table_info
                    actual_cols = {
                        str(r[1])
                        for r in conn.execute(f"PRAGMA table_info({table_name})").fetchall()
                    }
                    assert actual_cols, f"Table {table_name} missing in SQLite"
                    declared_fields = ent["fields"]
                    assert len(declared_fields) >= 10
                    for f_spec in declared_fields:
                        assert f_spec["name"] in actual_cols, (
                            f"Entity {ek} field {f_spec['name']!r} not in SQLite table {table_name}: {actual_cols}"
                        )
                        if f_spec["name"].endswith("_json"):
                            assert f_spec["is_json"] is True

                    # State machine integrity
                    sm = ent["state_machine"]
                    assert sm["initial_state"] in sm["states"]
                    assert set(sm["terminal_states"]).issubset(set(sm["states"]))
                    assert len(sm["transitions"]) >= 1

                    # Relations integrity
                    assert len(ent["relations"]) >= 1
                    for rel in ent["relations"]:
                        assert rel["relation_type"] in {"1:N", "N:1", "N:M"}
                        assert rel["source_entity"] in entities_by_key
                        assert rel["target_entity"] in entities_by_key

                    # Bound tools integrity against live agent_runtime tool registry
                    assert len(ent["bound_tools"]) >= 3
                    for t_name in ent["bound_tools"]:
                        assert t_name in registered_tool_names, f"Unregistered bound tool {t_name} on {ek}"

        # Verify React Flow ER graph forms a single connected component across all 16 entities
        er_graph = overview["er_graph"]
        assert len(er_graph["nodes"]) == 16
        assert len(er_graph["edges"]) >= 20

        adjacency: dict[str, set[str]] = {ek: set() for ek in entities_by_key}
        for edge in er_graph["edges"]:
            src, dst = edge["source"], edge["target"]
            adjacency[src].add(dst)
            adjacency[dst].add(src)

        visited: set[str] = set()
        queue: deque[str] = deque(["TrinityCampaign"])
        while queue:
            curr = queue.popleft()
            if curr in visited:
                continue
            visited.add(curr)
            queue.extend(adjacency[curr] - visited)

        assert visited == set(entities_by_key.keys()), (
            f"ER graph is disconnected! Unreached entities: {set(entities_by_key.keys()) - visited}"
        )


def test_live_instance_listing_search_and_zero_row_optional_table_safety(tmp_path: Path) -> None:
    _ensure_all_16_tables()
    app = _get_ontology_test_app()

    # 1. Verify empty/uninitialized SQLite DB never throws OperationalError and falls back for EcosystemConnector
    empty_db = tmp_path / "empty_optional_tables.db"
    empty_counts = count_all_entity_instances(db_path=empty_db)
    assert len(empty_counts) == 16
    assert empty_counts["TrinityCampaign"] == 0
    assert empty_counts["EcosystemConnector"] == 16
    empty_ov = get_ontology_overview(db_path=empty_db)
    assert empty_ov["ok"] is True
    assert list_entity_instances("OmniCutTimeline", db_path=empty_db) == []
    fallback_conns = list_entity_instances("EcosystemConnector", q="yt_dlp", db_path=empty_db)
    assert len(fallback_conns) == 1
    assert fallback_conns[0]["instance_id"] == "ytdlp_sdk"

    # 2. Verify live SQLite instances across REST endpoints
    with TestClient(app) as client:
        dom_resp = client.get("/api/ontology/domains")
        assert dom_resp.status_code == 200
        assert dom_resp.json()["count"] == 6

        ent_resp = client.get("/api/ontology/entities?domain_key=campaign_research_domain")
        assert ent_resp.status_code == 200
        assert [e["entity_key"] for e in ent_resp.json()["entities"]] == [
            "TopicDossier",
            "ViralDisassembly",
            "TrinityCampaign",
        ]

        single_ent = client.get("/api/ontology/entities/TrinityCampaign")
        assert single_ent.status_code == 200
        assert single_ent.json()["table_name"] == "trinity_campaigns"

        missing_ent = client.get("/api/ontology/entities/NonExistentEntity")
        assert missing_ent.status_code == 404

        for dom_specs in EXPECTED_DOMAIN_ENTITIES.values():
            for ek, _, _, expected_view, _ in dom_specs:
                inst_resp = client.get(f"/api/ontology/entities/{ek}/instances?limit=5")
                assert inst_resp.status_code == 200, f"Failed listing {ek}: {inst_resp.text}"
                body = inst_resp.json()
                assert body["ok"] is True
                assert body["entity_key"] == ek
                for inst in body["instances"]:
                    assert REQUIRED_INSTANCE_KEYS.issubset(set(inst.keys()))
                    assert inst["ref"].startswith(f"@{ek}:")
                    assert inst["studio_view"] == expected_view
                    assert "auth_token" not in inst["properties"]

    # Verify MCP resources export
    mcp_res = export_mcp_ontology_resources()
    assert len(mcp_res) == 17
    assert any(r["uri"] == "ontology://entities/TrinityCampaign" for r in mcp_res)


def test_mention_resolution_exact_id_latest_and_connector_alias() -> None:
    _ensure_all_16_tables()
    app = _get_ontology_test_app()

    # Ensure at least one campaign and article exist
    campaigns = list_entity_instances("TrinityCampaign", limit=1)
    articles = list_entity_instances("EditorialArticle", limit=1)
    timelines = list_entity_instances("OmniCutTimeline", limit=1)
    assert campaigns and articles and timelines

    camp_id = campaigns[0]["instance_id"]
    tl_id = timelines[0]["instance_id"]

    prompt = (
        f"请结合 @TrinityCampaign:{camp_id} 的破局账单，把 @EditorialArticle:latest 切为青金石排版，"
        f"同步检查 @OmniCutTimeline:{tl_id} 与 @EcosystemConnector:yt_dlp 的状态，忽略 @EditorialArticle:999999。"
    )
    direct = resolve_entity_mentions(
        prompt_text=prompt,
        explicit_refs=["@HotTrend:latest"],
        active_view="trinity",
    )
    assert direct["ok"] is True
    assert len(direct["mentions"]) == 6
    resolved_refs = [inst["ref"] for inst in direct["instances"]]
    assert f"@TrinityCampaign:{camp_id}" in resolved_refs
    assert f"@EditorialArticle:{articles[0]['instance_id']}" in resolved_refs
    assert f"@OmniCutTimeline:{tl_id}" in resolved_refs
    assert "@EcosystemConnector:ytdlp_sdk" in resolved_refs
    assert any(r.startswith("@HotTrend:") for r in resolved_refs)
    assert len(direct["instances"]) == 5

    unresolved = [m for m in direct["mentions"] if not m["resolved"]]
    assert len(unresolved) == 1
    assert unresolved[0]["requested_id"] == "999999"

    assert "实时业务实体本体上下文" in direct["context_markdown"]
    assert f"@TrinityCampaign:{camp_id}" in direct["context_markdown"]
    assert "@EcosystemConnector:ytdlp_sdk" in direct["context_markdown"]

    with TestClient(app) as client:
        api_resp = client.post(
            "/api/ontology/resolve-mentions",
            json={
                "text": f"优化 @TrinityCampaign:{camp_id} 和 @EcosystemConnector:yt_dlp",
                "refs": ["@EditorialArticle:latest"],
                "active_view": "editorial",
            },
        )
        assert api_resp.status_code == 200, api_resp.text
        api_data = api_resp.json()
        assert api_data["ok"] is True
        assert api_data["count"] == 3
        assert "editorial" in api_data["context_markdown"]


def test_entity_lineage_traversal_across_campaign_article_and_omnicut() -> None:
    _ensure_all_16_tables()
    app = _get_ontology_test_app()

    campaigns = list_entity_instances("TrinityCampaign", limit=5)
    assert campaigns, "Expected pre-seeded TrinityCampaign in SQLite"
    camp = campaigns[0]
    camp_id = camp["instance_id"]

    with TestClient(app) as client:
        # 1. TrinityCampaign lineage -> linked EditorialArticle, VideoProject(s), OmniCutTimeline(s)
        camp_resp = client.get(f"/api/ontology/instances/TrinityCampaign/{camp_id}")
        assert camp_resp.status_code == 200, camp_resp.text
        camp_detail = camp_resp.json()
        lineage = camp_detail["lineage"]
        assert lineage["focus_ref"] == f"@TrinityCampaign:{camp_id}"
        assert lineage["node_count"] >= 3
        assert lineage["edge_count"] >= 2

        linked_entity_keys = {n["entity_key"] for n in lineage["nodes"]}
        assert "TrinityCampaign" in linked_entity_keys
        assert "EditorialArticle" in linked_entity_keys or "VideoProject" in linked_entity_keys

        # 2. Traverse into linked EditorialArticle if present and verify upstream link back to TrinityCampaign
        article_nodes = [n for n in lineage["nodes"] if n["entity_key"] == "EditorialArticle"]
        if article_nodes:
            art_id = article_nodes[0]["instance_id"]
            art_detail = get_entity_instance_detail("EditorialArticle", art_id)
            assert art_detail is not None
            art_up_refs = {u["ref"] for u in art_detail["lineage"]["upstream"]}
            assert f"@TrinityCampaign:{camp_id}" in art_up_refs

        # 3. Traverse OmniCutTimeline:1 and verify upstream lineage back to TrinityCampaign / VideoProject
        tl_resp = client.get("/api/ontology/instances/OmniCutTimeline/1")
        assert tl_resp.status_code == 200, tl_resp.text
        tl_lineage = tl_resp.json()["lineage"]
        assert tl_lineage["focus_ref"] == "@OmniCutTimeline:1"
        tl_node_keys = {n["entity_key"] for n in tl_lineage["nodes"]}
        assert "OmniCutTimeline" in tl_node_keys
        assert len(tl_lineage["edges"]) >= 1

        # 4. Connector alias detail lookup (`yt_dlp` -> `ytdlp_sdk`)
        conn_resp = client.get("/api/ontology/instances/EcosystemConnector/yt_dlp")
        assert conn_resp.status_code == 200
        assert conn_resp.json()["instance_id"] == "ytdlp_sdk"

        # 5. Nonexistent instance returns 404
        not_found = client.get("/api/ontology/instances/EditorialArticle/999999")
        assert not_found.status_code == 404


def test_act_on_entity_instance_auto_injection_and_live_refresh() -> None:
    _ensure_all_16_tables()
    app = _get_ontology_test_app()

    articles = list_entity_instances("EditorialArticle", limit=1)
    assert articles
    target_article = articles[0]
    aid = target_article["instance_id"]
    original_theme = str(target_article["properties"].get("theme") or "vermilion_editorial")
    new_theme = "wenyan_lapis" if original_theme != "wenyan_lapis" else "wenyan_orangeheart"

    try:
        with TestClient(app) as client:
            # 1. Execute `evaluate_article_hkr` WITHOUT passing `article_id` — verify auto-injection!
            hkr_resp = client.post(
                f"/api/ontology/instances/EditorialArticle/{aid}/act",
                json={"tool_name": "evaluate_article_hkr", "arguments": {}},
            )
            assert hkr_resp.status_code == 200, hkr_resp.text
            hkr_data = hkr_resp.json()
            assert hkr_data["ok"] is True
            assert hkr_data["ref"] == f"@EditorialArticle:{aid}"
            assert hkr_data["injected_arguments"]["article_id"] == int(aid)
            assert isinstance(hkr_data["result"], dict)

            # 2. Mutate WeChat theme via `update_and_theme_wechat_article` and verify `refreshed_instance` reflects SQLite update!
            theme_resp = client.post(
                f"/api/ontology/instances/EditorialArticle/{aid}/act",
                json={
                    "tool_name": "update_and_theme_wechat_article",
                    "arguments": {"theme_id": new_theme},
                },
            )
            assert theme_resp.status_code == 200, theme_resp.text
            theme_data = theme_resp.json()
            assert theme_data["ok"] is True
            assert theme_data["injected_arguments"]["article_id"] == int(aid)
            assert theme_data["refreshed_instance"]["properties"]["theme"] == new_theme

            # 3. Execute `inspect_omnicut_timeline` on `@OmniCutTimeline:latest`
            nle_act = act_on_entity_instance("OmniCutTimeline", "latest", "inspect_omnicut_timeline", {})
            assert nle_act["ok"] is True
            assert isinstance(nle_act["injected_arguments"]["project_id"], int)
            assert nle_act["injected_arguments"]["project_id"] >= 1

            # 4. Execute `configure_and_probe_connector` on `@EcosystemConnector:yt_dlp`
            conn_resp = client.post(
                "/api/ontology/instances/EcosystemConnector/yt_dlp/act",
                json={"tool_name": "configure_and_probe_connector", "arguments": {"action": "probe"}},
            )
            assert conn_resp.status_code == 200, conn_resp.text
            conn_data = conn_resp.json()
            assert conn_data["ok"] is True
            assert conn_data["instance_id"] == "ytdlp_sdk"
            assert conn_data["injected_arguments"]["connector_id"] == "ytdlp_sdk"
    finally:
        # Restore original theme so shared DB state remains pristine
        act_on_entity_instance(
            "EditorialArticle",
            aid,
            "update_and_theme_wechat_article",
            {"theme_id": original_theme},
        )


def test_caller_override_precedence_and_agent_runtime_tool_integration() -> None:
    _ensure_all_16_tables()
    from packages.agent_runtime.facade import get_tool_spec, invoke_tool_direct

    # 1. Caller-supplied arguments must NOT be overwritten by auto-injection
    articles = list_entity_instances("EditorialArticle", limit=1)
    assert articles
    aid = articles[0]["instance_id"]
    override_title = "自定义覆盖标题测试不落库校验"
    comp = act_on_entity_instance(
        "EditorialArticle",
        aid,
        "validate_five_platform_compliance",
        {"title": override_title, "platforms": ["wechat_mp"]},
    )
    assert comp["ok"] is True
    assert comp["effective_arguments"]["title"] == override_title
    assert "title" not in comp["injected_arguments"]
    assert comp["injected_arguments"]["article_id"] == int(aid)

    # 2. Verify integration with agent_runtime ontology tools when registered
    if get_tool_spec("list_business_domains_and_entities") is not None:
        r1 = invoke_tool_direct("list_business_domains_and_entities", {"domain_key": ""})
        assert r1["ok"] is True
        assert r1["result"]["domain_count"] == 6
        assert r1["result"]["entity_count"] == 16

    if get_tool_spec("query_entity_instances") is not None:
        r2 = invoke_tool_direct(
            "query_entity_instances",
            {"entity_key": "TrinityCampaign", "instance_id": "latest"},
        )
        assert r2["ok"] is True
        assert r2["result"]["instance"]["lineage"]["node_count"] >= 2

