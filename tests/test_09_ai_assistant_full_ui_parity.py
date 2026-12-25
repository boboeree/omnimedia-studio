"""Test 09: AI Assistant 1:1 Full UI-to-Tool Parity (15 Studios x 64 Atomic Tools), Live `ui_context` Binding & `ui_effects` Sync."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from apps.api.main import app
from apps.api.schemas import resolve_storage_path
from packages.core.database import get_setting, init_db, set_setting
from packages.core.media_probe import probe_media

EXPECTED_15_STUDIOS = {
    "trinity",
    "omnicut",
    "autopilot",
    "agent",
    "calendar",
    "radar",
    "aihot",
    "harvester",
    "replicator",
    "extractor",
    "editorial",
    "video",
    "publisher",
    "connectors",
    "settings",
}

EXPECTED_16_NEW_PARITY_TOOLS = {
    "manage_creator_subscription",
    "batch_harvest_videos",
    "extract_video_audio_and_subs",
    "manage_material_library",
    "list_and_inspect_articles",
    "update_and_theme_wechat_article",
    "inspect_omnicut_timeline",
    "auto_cut_omnicut_scenedetect",
    "export_omnicut_interchange_format",
    "import_jianying_draft_to_omnicut",
    "move_calendar_card_stage",
    "manage_cron_automation_rule",
    "configure_and_probe_connector",
    "export_ecosystem_blueprints",
    "dispatch_platform_publish_job",
    "manage_studio_settings_and_prompts",
}


def _to_local_file(url_or_path: str) -> Path:
    return Path(resolve_storage_path(url_or_path))


def test_64_tools_registry_and_15_studio_100_pct_parity_matrix() -> None:
    init_db()
    with TestClient(app) as client:
        tools_resp = client.get("/api/agent/tools")
        assert tools_resp.status_code == 200, tools_resp.text
        tools = tools_resp.json()["tools"]
        assert len(tools) >= 64, f"Expected >= 64 atomic tools, got {len(tools)}"

        tool_names = {t["name"] for t in tools}
        missing_new = EXPECTED_16_NEW_PARITY_TOOLS - tool_names
        assert not missing_new, f"Missing new parity tools: {missing_new}"

        # Verify render_omnicut_nle_master explicitly exposes backend_engine (mlt_melt / ffmpeg_filtergraph / moviepy)
        render_spec = next(t for t in tools if t["name"] == "render_omnicut_nle_master")
        engine_prop = render_spec["parameters_schema"]["properties"]["backend_engine"]
        assert set(engine_prop["enum"]) == {"mlt_melt", "ffmpeg_filtergraph", "moviepy"}

        # Verify MCP Manifest & OpenAI function-calling export also expose all 64 tools
        mcp_resp = client.get("/api/agent/mcp-manifest")
        assert mcp_resp.status_code == 200
        mcp = mcp_resp.json()
        assert len(mcp["tools"]) >= 64
        assert len(mcp["openaiTools"]) >= 64

        # Verify GET /api/agent/parity-matrix covers 15/15 Studios at 100.0%
        pm_resp = client.get("/api/agent/parity-matrix")
        assert pm_resp.status_code == 200, pm_resp.text
        pm = pm_resp.json()
        assert pm["ok"] is True
        assert pm["total_studios"] == 15
        assert pm["covered_studios"] == 15
        assert pm["coverage_pct"] == 100.0
        assert pm["total_tools"] >= 64
        assert pm["mapped_unique_tools"] >= 64
        assert pm["ui_context_supported"] is True
        assert pm["ui_effects_supported"] is True

        studios = pm["studios"]
        assert len(studios) == 15
        assert {s["studio_key"] for s in studios} == EXPECTED_15_STUDIOS
        for st in studios:
            assert st["covered"] is True
            assert st["coverage_pct"] == 100.0
            assert st["tool_count"] >= 2
            assert len(st["manual_operations"]) >= 2
            assert all(isinstance(op, str) and op.strip() for op in st["manual_operations"])
            assert st["sample_prompt"].strip()


def test_context_aware_editorial_wenyan_themes_and_article_inspection() -> None:
    init_db()
    with TestClient(app) as client:
        # 1. Inspect articles + 14 open-source WeChat themes (6 @wenyan-md/core + 8 doocs/md)
        insp_resp = client.post(
            "/api/agent/tools/list_and_inspect_articles/invoke",
            json={"arguments": {"include_themes": True, "limit": 10}},
        )
        assert insp_resp.status_code == 200, insp_resp.text
        insp_res = insp_resp.json()["result"]
        assert insp_res["theme_count"] >= 14
        for wy_id in (
            "wenyan_orangeheart",
            "wenyan_lapis",
            "wenyan_pie",
            "wenyan_phycat",
            "wenyan_maize",
            "wenyan_rainbow",
        ):
            assert wy_id in insp_res["wenyan_theme_ids"], f"Missing Wenyan theme {wy_id}"

        # Ensure a target article exists in SQLite
        gen_resp = client.post(
            "/api/editorial/articles/generate",
            json={"topic": "AI 助手与全工作台 1:1 协同实测", "theme": "vermilion_editorial", "use_llm": False},
        )
        assert gen_resp.status_code == 200, gen_resp.text
        target_aid = int(gen_resp.json()["article"]["id"])

        # 2. Context-aware POST /api/agent/chat switching active article to Wenyan Lapis ("文颜·青金石")
        chat_resp = client.post(
            "/api/agent/chat",
            json={
                "prompt": "把当前文章换成文颜·青金石主题",
                "ui_context": {
                    "active_studio": "editorial",
                    "active_topic": "AI 助手与全工作台 1:1 协同实测",
                    "article_id": target_aid,
                },
            },
        )
        assert chat_resp.status_code == 200, chat_resp.text
        chat = chat_resp.json()
        assert chat["ok"] is True
        called_names = [t["tool_name"] for t in chat["tool_traces"]]
        assert "update_and_theme_wechat_article" in called_names

        ui_effects = chat["ui_effects"]
        assert "editorial" in ui_effects["mutated_studios"]
        assert ui_effects["recommended_studio"] == "editorial"
        assert ui_effects["entity_ids"]["article_id"] == target_aid

        # Confirm SQLite live persistence on GET /api/editorial/articles/{target_aid}
        art_detail = client.get(f"/api/editorial/articles/{target_aid}").json()["article"]
        assert art_detail["theme"] == "wenyan_lapis"
        assert "style=" in art_detail["wechat_html"]
        assert "<script" not in art_detail["wechat_html"].lower()

        # Also test /api/agent/copilot alias switching to Wenyan OrangeHeart ("橙心") with camelCase ui_context
        cop_resp = client.post(
            "/api/agent/copilot",
            json={
                "prompt": "切换当前文章为文颜·橙心主题",
                "ui_context": {
                    "activeStudio": "editorial",
                    "activeArticleId": target_aid,
                },
            },
        )
        assert cop_resp.status_code == 200, cop_resp.text
        assert client.get(f"/api/editorial/articles/{target_aid}").json()["article"]["theme"] == "wenyan_orangeheart"


def test_context_aware_omnicut_scenedetect_fcpxml_mlt_render_and_jianying_import() -> None:
    init_db()
    with TestClient(app) as client:
        cr_resp = client.post(
            "/api/nle/projects",
            json={"title": "AI Copilot 时间轴上下文直控工程", "aspect_ratio": "16:9"},
        )
        assert cr_resp.status_code == 200, cr_resp.text
        nle_pid = int(cr_resp.json()["project"]["id"])

        try:
            # 1. Inspect OmniCut timeline tool
            insp_nle = client.post(
                "/api/agent/tools/inspect_omnicut_timeline/invoke",
                json={"arguments": {"project_id": nle_pid}},
            )
            assert insp_nle.status_code == 200, insp_nle.text
            assert insp_nle.json()["result"]["project_id"] == nle_pid

            # 2. Context-aware multi-tool Copilot turn: PySceneDetect + DaVinci/Premiere .fcpxml export
            chat_cut_ix = client.post(
                "/api/agent/chat",
                json={
                    "prompt": "帮我用 PySceneDetect 切分当前时间轴镜头，再导出达芬奇 fcpxml",
                    "ui_context": {
                        "active_studio": "omnicut",
                        "nle_project_id": nle_pid,
                    },
                },
            )
            assert chat_cut_ix.status_code == 200, chat_cut_ix.text
            c_data = chat_cut_ix.json()
            traces_by_name = {t["tool_name"]: t for t in c_data["tool_traces"]}
            assert "auto_cut_omnicut_scenedetect" in traces_by_name
            assert "export_omnicut_interchange_format" in traces_by_name
            assert traces_by_name["auto_cut_omnicut_scenedetect"]["arguments"]["project_id"] == nle_pid
            assert traces_by_name["export_omnicut_interchange_format"]["arguments"]["project_id"] == nle_pid

            ix_res = traces_by_name["export_omnicut_interchange_format"]["result"]
            assert ix_res["target_format"] == "fcpxml"
            fcpxml_path = _to_local_file(ix_res["download_url"] or ix_res["file_path"])
            assert fcpxml_path.is_file() and "<fcpxml" in fcpxml_path.read_text(encoding="utf-8")

            assert "omnicut" in c_data["ui_effects"]["mutated_studios"]
            assert c_data["ui_effects"]["entity_ids"]["nle_project_id"] == nle_pid

            # 3. Context-aware MLT/melt C++ engine master MP4 render
            chat_mlt = client.post(
                "/api/agent/chat",
                json={
                    "prompt": "用 MLT 内核把当前剪辑工程渲染成 MP4",
                    "ui_context": {
                        "active_studio": "omnicut",
                        "nle_project_id": nle_pid,
                    },
                },
            )
            assert chat_mlt.status_code == 200, chat_mlt.text
            mlt_traces = {t["tool_name"]: t for t in chat_mlt.json()["tool_traces"]}
            assert "render_omnicut_nle_master" in mlt_traces
            assert mlt_traces["render_omnicut_nle_master"]["arguments"]["backend_engine"] == "mlt_melt"
            assert mlt_traces["render_omnicut_nle_master"]["arguments"]["project_id"] == nle_pid

            ren_res = mlt_traces["render_omnicut_nle_master"]["result"]
            mp4_ref = (
                ren_res.get("video_url")
                or ren_res.get("render_output_url")
                or ren_res.get("render_output_path")
                or ""
            )
            assert mp4_ref
            mp4_probe = probe_media(_to_local_file(mp4_ref))
            assert mp4_probe["exists"] and mp4_probe["has_video"] and mp4_probe["video_codec"] == "h264"

            # 4. JianYing .zip reverse import tool into OmniCut
            jy_zip = ren_res.get("zip_path") or ren_res.get("zip_url") or ""
            imp_jy = client.post(
                "/api/agent/tools/import_jianying_draft_to_omnicut/invoke",
                json={"arguments": {"draft_path": jy_zip, "title": "Copilot 剪映反向导入验证"}},
            )
            assert imp_jy.status_code == 200, imp_jy.text
            assert imp_jy.json()["ok"] is True
            imp_id = int(imp_jy.json()["result"].get("id") or imp_jy.json()["result"].get("project_id") or 0)
            assert imp_id > 0
            client.delete(f"/api/nle/projects/{imp_id}")
        finally:
            client.delete(f"/api/nle/projects/{nle_pid}")


def test_context_aware_calendar_cron_subscriptions_connectors_harvester_and_settings() -> None:
    init_db()
    with TestClient(app) as client:
        # 1. Calendar stage move + Cron 9am rule creation via Copilot chat
        cal_cr = client.post(
            "/api/calendar/items",
            json={
                "title": "Copilot 排期状态流转验证卡片",
                "stage": "backlog",
                "priority": "high",
                "target_platforms": ["wechat_mp", "douyin"],
            },
        )
        assert cal_cr.status_code == 200, cal_cr.text
        cal_id = int(cal_cr.json()["item"]["id"])

        created_rule_id = 0
        created_sub_id = 0
        try:
            mv_chat = client.post(
                "/api/agent/chat",
                json={
                    "prompt": "把排期看板卡片移到已发布",
                    "ui_context": {"active_studio": "calendar", "calendar_item_id": cal_id},
                },
            )
            assert mv_chat.status_code == 200, mv_chat.text
            mv_data = mv_chat.json()
            assert any(t["tool_name"] == "move_calendar_card_stage" for t in mv_data["tool_traces"])
            assert mv_data["ui_effects"]["recommended_studio"] == "calendar"
            assert mv_data["ui_effects"]["entity_ids"]["calendar_item_id"] == cal_id

            cal_items = client.get("/api/calendar/items").json()["items"]
            moved_card = next(it for it in cal_items if int(it["id"]) == cal_id)
            assert moved_card["stage"] == "published"

            cron_chat = client.post(
                "/api/agent/chat",
                json={
                    "prompt": "新建一条每天早9点的定时规则",
                    "ui_context": {"active_studio": "calendar"},
                },
            )
            assert cron_chat.status_code == 200, cron_chat.text
            cron_traces = {t["tool_name"]: t for t in cron_chat.json()["tool_traces"]}
            assert "manage_cron_automation_rule" in cron_traces
            rule_obj = cron_traces["manage_cron_automation_rule"]["result"]["rule"]
            created_rule_id = int(rule_obj["id"])
            assert rule_obj["cron_expr"] == "0 9 * * *"

            # 2. Subscription CRUD via Copilot chat ("添加一条 GitHub 订阅源")
            sub_chat = client.post(
                "/api/agent/chat",
                json={
                    "prompt": "添加一条 GitHub 订阅源 unclecode/crawl4ai",
                    "ui_context": {"active_studio": "radar"},
                },
            )
            assert sub_chat.status_code == 200, sub_chat.text
            sub_traces = {t["tool_name"]: t for t in sub_chat.json()["tool_traces"]}
            assert "manage_creator_subscription" in sub_traces
            sub_res = sub_traces["manage_creator_subscription"]["result"]
            created_sub_id = int(sub_res["sub_id"])
            assert created_sub_id > 0
            assert sub_chat.json()["ui_effects"]["recommended_studio"] == "radar"

            # 3. 16 Giant Connectors probe_all + n8n/Dify blueprints export via Copilot chat
            conn_chat = client.post(
                "/api/agent/chat",
                json={
                    "prompt": "探活全部 16 个开源接入点并导出 n8n 工作流蓝图",
                    "ui_context": {"active_studio": "connectors"},
                },
            )
            assert conn_chat.status_code == 200, conn_chat.text
            conn_traces = {t["tool_name"]: t for t in conn_chat.json()["tool_traces"]}
            assert "configure_and_probe_connector" in conn_traces
            assert "export_ecosystem_blueprints" in conn_traces
            assert conn_traces["configure_and_probe_connector"]["result"]["total"] == 16
            bp_res = conn_traces["export_ecosystem_blueprints"]["result"]
            assert bp_res["n8n_workflow_json"] and bp_res["dify_openapi_schema"] and bp_res["mcp_server_config"]

            # 4. Harvester batch harvest, audio+subs extraction, material library, publisher job, and secret-safe settings
            batch_inv = client.post(
                "/api/agent/tools/batch_harvest_videos/invoke",
                json={
                    "arguments": {
                        "urls_text": "procedural://AI助手全景测试空镜?aspect=16:9&duration=4",
                        "max_seconds": 4,
                    }
                },
            )
            assert batch_inv.status_code == 200 and batch_inv.json()["result"]["succeeded"] >= 1
            harvested_asset = batch_inv.json()["result"]["assets"][0]
            h_aid = int(harvested_asset.get("asset_id") or harvested_asset.get("media_asset_id") or 1)
            h_broll_id = int(harvested_asset.get("broll_id") or harvested_asset.get("id") or 1)

            aud_inv = client.post(
                "/api/agent/tools/extract_video_audio_and_subs/invoke",
                json={"arguments": {"asset_id": h_aid}},
            )
            assert aud_inv.status_code == 200, aud_inv.text
            assert _to_local_file(aud_inv.json()["result"]["audio_url"]).is_file()
            assert _to_local_file(aud_inv.json()["result"]["srt_url"]).is_file()

            lib_inv = client.post(
                "/api/agent/tools/manage_material_library/invoke",
                json={"arguments": {"action": "tag", "item_id": h_broll_id, "tags": ["CopilotParity", "H264"]}},
            )
            assert lib_inv.status_code == 200 and "CopilotParity" in lib_inv.json()["result"]["tags"]

            pub_inv = client.post(
                "/api/agent/tools/dispatch_platform_publish_job/invoke",
                json={"arguments": {"action": "dispatch", "platforms": ["wechat_mp", "douyin"], "dry_run": True}},
            )
            assert pub_inv.status_code == 200 and pub_inv.json()["result"]["ok"] is True

            # Verify manage_studio_settings_and_prompts enforces strict secret redaction & lists 27 AIHOT prompts
            orig_key = get_setting("llm_api_key", "")
            set_setting("llm_api_key", "sk-top-secret-should-never-leak-12345")
            try:
                st_get = client.post(
                    "/api/agent/tools/manage_studio_settings_and_prompts/invoke",
                    json={"arguments": {"action": "get_settings"}},
                ).json()["result"]
                assert "sk-top-secret-should-never-leak" not in str(st_get)
                assert st_get["settings"]["llm_api_key"] == "[REDACTED]"
                assert st_get["prompt_count"] >= 27

                st_upd = client.post(
                    "/api/agent/tools/manage_studio_settings_and_prompts/invoke",
                    json={
                        "arguments": {
                            "action": "update_settings",
                            "settings_updates": {
                                "llm_api_key": "sk-attacker-attempt",
                                "default_wechat_theme": "wenyan_lapis",
                            },
                        }
                    },
                ).json()["result"]
                assert "llm_api_key" in st_upd["blocked_secret_keys"]
                assert get_setting("llm_api_key", "") == "sk-top-secret-should-never-leak-12345"
                set_setting("default_wechat_theme", "vermilion_editorial")
            finally:
                set_setting("llm_api_key", orig_key)
        finally:
            client.delete(f"/api/calendar/items/{cal_id}")
            if created_rule_id > 0:
                client.delete(f"/api/calendar/rules/{created_rule_id}")
            if created_sub_id > 0:
                client.delete(f"/api/subscriptions/{created_sub_id}")


def test_domain_ontology_tools_entity_refs_and_permission_guardrail() -> None:
    init_db()
    with TestClient(app) as client:
        tools = {t["name"] for t in client.get("/api/agent/tools").json()["tools"]}
        for ont_tool in (
            "list_business_domains_and_entities",
            "query_entity_instances",
            "act_on_entity_instance",
        ):
            assert ont_tool in tools, f"Missing ontology tool {ont_tool}"

        # 1. list_business_domains_and_entities (6 domains, 16 core entities)
        dom_resp = client.post(
            "/api/agent/tools/list_business_domains_and_entities/invoke",
            json={"arguments": {}},
        )
        assert dom_resp.status_code == 200, dom_resp.text
        dom_res = dom_resp.json()["result"]
        assert len(dom_res.get("domains") or []) == 6
        assert len(dom_res.get("entities") or []) >= 16

        # 2. query_entity_instances & act_on_entity_instance
        inst_resp = client.post(
            "/api/agent/tools/query_entity_instances/invoke",
            json={"arguments": {"entity_key": "EditorialArticle", "limit": 5}},
        )
        assert inst_resp.status_code == 200, inst_resp.text
        instances = inst_resp.json()["result"].get("instances") or []
        assert len(instances) >= 1
        first_ref = instances[0]["ref"]
        first_iid = str(instances[0]["instance_id"])

        act_resp = client.post(
            "/api/agent/tools/act_on_entity_instance/invoke",
            json={
                "arguments": {
                    "entity_key": "EditorialArticle",
                    "instance_id": first_iid,
                    "tool_name": "update_and_theme_wechat_article",
                    "arguments": {"theme_id": "wenyan_pie"},
                }
            },
        )
        assert act_resp.status_code == 200, act_resp.text
        assert act_resp.json()["result"]["ok"] is True

        # 3. POST /api/agent/chat with entity_refs, harness_driver, and permission_mode="read_only" vs "auto_approve"
        ro_resp = client.post(
            "/api/agent/chat",
            json={
                "prompt": "把文章切为文颜·物理猫薄荷主题",
                "entity_refs": [first_ref],
                "permission_mode": "read_only",
                "harness_driver": "local_deterministic",
            },
        )
        assert ro_resp.status_code == 200, ro_resp.text
        ro_data = ro_resp.json()
        assert ro_data["permission_mode"] == "read_only"
        assert len(ro_data["resolved_entities"]) >= 1
        assert len(ro_data["thinking_trace"]) >= 2

        rw_resp = client.post(
            "/api/agent/chat",
            json={
                "prompt": "把这篇文章换成文颜·物理猫薄荷主题",
                "entity_refs": [first_ref],
                "permission_mode": "auto_approve",
                "harness_driver": "auto",
            },
        )
        assert rw_resp.status_code == 200, rw_resp.text
        rw_data = rw_resp.json()
        assert rw_data["executed_driver"]
        assert rw_data["resolved_entities"]
        assert rw_data["ui_effects"]["entity_ids"]["article_id"] == int(first_iid)
        assert client.get(f"/api/editorial/articles/{first_iid}").json()["article"]["theme"] == "wenyan_phycat"
