"""Test 06: Comprehensive v3 Full-Stack E2E Verification — Observability, SSE, Subscriptions & Reader, yt-dlp Harvester & B-Roll Slicer, 4 Visual Charts, Dual-Host Podcast [阿泽×知夏], Digital Human PiP, JianYing Pro .zip, Calendar & A/B Titles, 16 Giant Connectors, Dual-Mode 40-Tool Agent + OmniSuperAgent, and 5-Stage Autopilot."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from apps.api.main import app
from apps.api.schemas import resolve_storage_path
from packages.core.database import init_db
from packages.core.media_probe import probe_media


def _to_local_file(url_or_path: str) -> Path:
    return Path(resolve_storage_path(url_or_path))


def test_v3_architecture_observability_sse_and_bridge() -> None:
    init_db()
    with TestClient(app) as client:
        # 1. Observability headers & /api/system/architecture
        custom_req_id = "req_v3_e2e_arch_check_01"
        arch_resp = client.get("/api/system/architecture", headers={"X-Request-ID": custom_req_id})
        assert arch_resp.status_code == 200, arch_resp.text
        assert arch_resp.headers.get("x-request-id") == custom_req_id
        proc_ms = float(arch_resp.headers.get("x-process-time-ms", "-1"))
        assert proc_ms >= 0.0

        arch = arch_resp.json()
        assert arch["ok"] is True
        assert arch["migrations"]["up_to_date"] is True
        assert arch["database"]["table_count"] >= 25
        assert arch["oss_count"] == 28 and len(arch["oss_matrix"]) == 28
        assert "api_metrics" in arch and "event_bus" in arch and "scheduler" in arch and "agent_runtime" in arch

        # 2. Desktop monorepo metadata & isomorphic browser-sdk.js bridge
        desk_resp = client.get("/api/system/desktop-info")
        assert desk_resp.status_code == 200, desk_resp.text
        desk = desk_resp.json()
        assert desk["ok"] is True
        assert desk["app_id"] == "com.omnimedia.studio"
        assert set(desk["targets_by_os"].keys()) == {"mac", "win", "linux"}
        assert "macos" in desk["jianying_os_paths"] and "windows" in desk["jianying_os_paths"]

        sdk_resp = client.get("/bridge/browser-sdk.js")
        assert sdk_resp.status_code == 200
        assert "javascript" in sdk_resp.headers.get("content-type", "")
        assert "OmniRuntime" in sdk_resp.text

        # 3. Domain events & SSE task stream
        ev_resp = client.get("/api/system/events?limit=20")
        assert ev_resp.status_code == 200
        assert "events" in ev_resp.json()

        with client.stream("GET", "/api/system/tasks/1/stream") as sse_resp:
            assert sse_resp.status_code == 200
            assert "text/event-stream" in sse_resp.headers.get("content-type", "")
            raw_sse = "".join(list(sse_resp.iter_text()))
            assert "event:" in raw_sse and "data:" in raw_sse


def test_v3_subscriptions_and_clean_reader() -> None:
    with TestClient(app) as client:
        tpl_resp = client.get("/api/subscriptions/templates")
        assert tpl_resp.status_code == 200
        assert len(tpl_resp.json()["templates"]) >= 7

        list_resp = client.get("/api/subscriptions")
        assert list_resp.status_code == 200
        subs = list_resp.json()["subscriptions"]
        assert len(subs) >= 3

        # Add, toggle, sync, and clean up a test subscription
        add_resp = client.post(
            "/api/subscriptions",
            json={
                "name": "Crawl4AI Release Watch",
                "sub_type": "github_release",
                "target_id_or_url": "unclecode/crawl4ai",
                "category": "开源动态",
            },
        )
        assert add_resp.status_code == 200, add_resp.text
        sub_id = add_resp.json()["subscription"]["id"]

        tog_resp = client.patch(f"/api/subscriptions/{sub_id}/toggle", json={"enabled": False})
        assert tog_resp.status_code == 200
        assert tog_resp.json()["subscription"]["enabled"] is False
        client.patch(f"/api/subscriptions/{sub_id}/toggle", json={"enabled": True})

        sync_resp = client.post(f"/api/subscriptions/{sub_id}/sync")
        assert sync_resp.status_code == 200

        del_resp = client.delete(f"/api/subscriptions/{sub_id}")
        assert del_resp.status_code == 200

        # Clean reader view extraction on realistic WeChat #js_content HTML
        sample_html = """
        <html><head><title>一人自媒体如何算清大模型工作流ROI</title></head>
        <body>
          <div class="ad-banner">扫码领课广告噪音</div>
          <div id="js_content">
            <h2>01 为什么传统堆人手模式跑不通了</h2>
            <p>过去团队生产一篇深度公众号外加抖音与B站视频需要整整6个小时，其中70%消耗在重复搬运和排版上。</p>
            <h2>02 证据驱动流水线的三个关键指标</h2>
            <p>当我们把一手信源降噪、数据图表自动生成和剪映多轨草稿打通后，全套交付耗时压缩到了18分钟。</p>
          </div>
        </body></html>
        """
        reader_resp = client.post(
            "/api/subscriptions/reader-extract",
            json={
                "url": "https://mp.weixin.qq.com/s/omnimedia_v3_test",
                "raw_html": sample_html,
                "save_to_scraped": True,
            },
        )
        assert reader_resp.status_code == 200, reader_resp.text
        rdoc = reader_resp.json()
        md = rdoc.get("markdown") or rdoc.get("markdown_content") or ""
        assert "6个小时" in md and "18分钟" in md


def test_v3_harvester_broll_shot_slicer_and_audio_subs() -> None:
    with TestClient(app) as client:
        cap_resp = client.get("/api/harvester/capabilities")
        assert cap_resp.status_code == 200, cap_resp.text
        cap = cap_resp.json()
        assert cap["ok"] is True
        ext_cnt = int(cap.get("extractor_count") or cap.get("extractors_count") or 0)
        assert ext_cnt >= 1750, f"Expected >=1750 yt-dlp extractors, got {ext_cnt}"

        # Search B-Roll & download procedural/open H.264 clip
        search_resp = client.get("/api/harvester/broll/search?q=AI+datacenter&limit=6")
        assert search_resp.status_code == 200, search_resp.text
        results = search_resp.json()["results"]
        assert len(results) >= 1

        dl_resp = client.post(
            "/api/harvester/broll/download",
            json={
                "source_url_or_spec": "procedural://AI算力机房空镜?aspect=16:9&duration=7",
                "title": "AI算力中心服务器流光空镜",
                "source": "procedural",
                "tags": ["datacenter", "AI", "broll"],
                "max_seconds": 7,
            },
        )
        assert dl_resp.status_code == 200, dl_resp.text
        dl_data = dl_resp.json()
        broll_item = dl_data.get("item") or dl_data.get("asset") or dl_data
        broll_path = _to_local_file(
            broll_item.get("file_path") or broll_item.get("local_path") or broll_item.get("media_url") or ""
        )
        broll_probe = probe_media(broll_path)
        assert broll_probe["exists"] and broll_probe["has_video"]
        assert broll_probe["video_codec"] == "h264"

        asset_id = int(
            broll_item.get("media_asset_id")
            or dl_data.get("media_asset_id")
            or broll_item.get("asset_id")
            or broll_item.get("id")
        )
        lib_item_id = int(broll_item.get("id") or asset_id)

        # Tag item in unified material library
        tag_resp = client.patch(
            f"/api/harvester/library/{lib_item_id}/tags",
            json={"tags": ["科技空镜", "算力机房", "H264"], "mode": "set"},
        )
        assert tag_resp.status_code == 200

        # FFmpeg Smart Shot Slicer
        slice_resp = client.post(
            "/api/harvester/slice-shots",
            json={"asset_id": asset_id, "input_path": str(broll_path), "threshold": 0.25, "max_shots": 3},
        )
        assert slice_resp.status_code == 200, slice_resp.text
        shots = slice_resp.json().get("shots") or slice_resp.json().get("items") or []
        assert len(shots) >= 1
        shot_file = _to_local_file(shots[0].get("file_path") or shots[0].get("media_url") or "")
        shot_meta = probe_media(shot_file)
        assert shot_meta["exists"] and shot_meta["video_codec"] == "h264"

        # Audio & SRT extraction on an asset with voiceover (use rendered video from test_05 if present, else broll)
        vids = client.get("/api/video/projects?limit=5").json().get("projects", [])
        src_for_audio = (
            vids[0]["output_video_path"]
            if (vids and vids[0].get("output_video_path") and Path(vids[0]["output_video_path"]).is_file())
            else str(broll_path)
        )
        aud_resp = client.post("/api/harvester/extract-audio-subs", json={"input_path": src_for_audio})
        assert aud_resp.status_code == 200, aud_resp.text
        aud_data = aud_resp.json()
        mp3_file = _to_local_file(aud_data.get("audio_path") or aud_data.get("audio_url") or "")
        srt_file = _to_local_file(aud_data.get("srt_path") or aud_data.get("srt_url") or "")
        assert mp3_file.is_file() and mp3_file.stat().st_size > 100
        assert srt_file.is_file()

        lib_resp = client.get("/api/harvester/library?limit=20")
        assert lib_resp.status_code == 200
        assert len(lib_resp.json()["items"]) >= 2


def test_v3_visual_charts_podcast_pip_jianying_and_http_206_range() -> None:
    with TestClient(app) as client:
        # 1. 4 Visual Chart types (testing frontend payload shapes!)
        c_bar = client.post(
            "/api/charts/comparison",
            json={
                "title": "传统手工内容流 vs 声浪工坊 v3 效能实测",
                "labels": ["深研取证(分)", "长文排版(分)", "视频播客(分)", "五端分发(分)"],
                "series_a": [120, 95, 160, 55],
                "series_b": [12, 10, 18, 5],
                "series_a_name": "传统手工作业",
                "series_b_name": "声浪 v3 工作流",
            },
        )
        assert c_bar.status_code == 200, c_bar.text
        bar_meta = probe_media(_to_local_file(c_bar.json()["url"]))
        assert (bar_meta["width"], bar_meta["height"]) == (1200, 675)

        c_rad = client.post(
            "/api/charts/radar",
            json={
                "title": "单人创作者五维竞争力评估雷达",
                "dimensions": ["信息密度", "一手实证", "原创差异度", "情绪共鸣", "多端传播力"],
                "values": [91, 88, 94, 86, 92],
            },
        )
        assert c_rad.status_code == 200, c_rad.text
        rad_meta = probe_media(_to_local_file(c_rad.json()["url"]))
        assert (rad_meta["width"], rad_meta["height"]) == (1080, 1350)

        c_flow = client.post(
            "/api/charts/flowchart",
            json={
                "title": "一源多端高信噪比创作 SOP",
                "steps": ["热点对标降噪", "STORM三视角深研", "图文与数据图生成", "视频播客与剪映包"],
            },
        )
        assert c_flow.status_code == 200, c_flow.text
        flow_meta = probe_media(_to_local_file(c_flow.json()["url"]))
        assert (flow_meta["width"], flow_meta["height"]) == (1200, 675)

        c_quote = client.post(
            "/api/charts/quote-poster",
            json={
                "quote": "真正拉开创作者差距的从不是追热点的手速，而是把每一次深研沉淀为可复用资产的工程闭环。",
                "author": "声浪工坊 · 年度方法论",
            },
        )
        assert c_quote.status_code == 200, c_quote.text
        quote_meta = probe_media(_to_local_file(c_quote.json()["url"]))
        assert (quote_meta["width"], quote_meta["height"]) == (1080, 1440)

        assert len(client.get("/api/charts").json()["charts"]) >= 4

        # 2. Dual-Host Podcast [阿泽 × 知夏] script + MP3/MP4 synthesis
        sc_resp = client.post(
            "/api/podcast/script",
            json={"topic": "开源大模型降价潮下，一人自媒体如何建立护城河", "num_turns": 6},
        )
        assert sc_resp.status_code == 200, sc_resp.text
        turns = sc_resp.json()["turns"]
        assert len(turns) >= 4
        speakers = {t["speaker"] for t in turns}
        assert "阿泽" in speakers and "知夏" in speakers

        pod_resp = client.post(
            "/api/podcast/render",
            json={
                "title": "阿泽×知夏：一人自媒体AI工作流算账实录",
                "topic": "一人自媒体AI工作流算账",
                "turns": turns[:2],
                "aspect_ratio": "16:9",
            },
        )
        assert pod_resp.status_code == 200, pod_resp.text
        pod_data = pod_resp.json()
        pod_mp3 = _to_local_file(pod_data["audio_url"])
        pod_mp4 = _to_local_file(pod_data["video_url"])
        mp3_probe = probe_media(pod_mp3)
        mp4_probe = probe_media(pod_mp4)
        assert mp3_probe["exists"] and mp3_probe["has_audio"] and mp3_probe["duration_sec"] > 2.0
        assert mp4_probe["exists"] and mp4_probe["video_codec"] == "h264" and mp4_probe["has_audio"]
        assert (mp4_probe["width"], mp4_probe["height"]) == (1280, 720)

        # Verify HTTP 206 Partial Content byte-range streaming on BOTH /media/... and /storage/...
        rel_pod = pod_data["video_url"].replace("/media/", "")
        for prefix in ("/media/", "/storage/"):
            range_resp = client.get(f"{prefix}{rel_pod}", headers={"Range": "bytes=0-1023"})
            assert range_resp.status_code == 206, f"Expected 206 on {prefix}{rel_pod}, got {range_resp.status_code}"
            assert "bytes 0-1023/" in range_resp.headers.get("content-range", "")
            assert len(range_resp.content) == 1024

        # 3. Digital Human PiP & JianYing Pro .zip Draft Export + Inspector
        av_resp = client.get("/api/video/avatars")
        assert av_resp.status_code == 200
        assert len(av_resp.json()["avatars"]) >= 4

        projects = client.get("/api/video/projects?limit=5").json()["projects"]
        if not projects:
            cr = client.post(
                "/api/video/projects",
                json={
                    "title": "AI工作流极速实测短片",
                    "aspect_ratio": "9:16",
                    "scenes": [
                        {"scene_index": 1, "title": "省下80%排版时间", "narration": "实测把五端内容交付从四小时压缩到十五分钟。"},
                        {"scene_index": 2, "title": "剪映轨道自由精修", "narration": "一键导出四轨剪映草稿，字幕和配乐全部独立可改。"},
                    ],
                },
            ).json()["project"]
            proj_id = cr["id"]
            client.post(f"/api/video/projects/{proj_id}/render?sync=true")
        else:
            proj_id = projects[0]["id"]

        pip_resp = client.post(
            f"/api/video/projects/{proj_id}/pip",
            json={"preset": "analyst_aze", "position": "bottom_right"},
        )
        assert pip_resp.status_code == 200, pip_resp.text
        pip_probe = probe_media(_to_local_file(pip_resp.json()["output_video_url"]))
        assert pip_probe["exists"] and pip_probe["video_codec"] == "h264" and pip_probe["has_audio"]

        jy_resp = client.post(f"/api/jianying/export/{proj_id}")
        assert jy_resp.status_code == 200, jy_resp.text
        jy_data = jy_resp.json()
        assert jy_data["ok"] is True
        assert jy_data["tracks_count"] == 4
        assert jy_data["total_duration_us"] > 1_000_000

        insp_resp = client.post("/api/jianying/inspect", json={"zip_url": jy_data["zip_url"]})
        assert insp_resp.status_code == 200, insp_resp.text
        insp = insp_resp.json()
        assert insp["valid"] is True
        assert insp["materials_integrity"] is True
        assert insp["tracks_count"] == 4


def test_v3_calendar_ab_titles_connectors_and_dual_mode_super_agent() -> None:
    with TestClient(app) as client:
        # 1. Title A/B CTR Generator & Scorer
        ab_gen = client.post(
            "/api/publish/ab-titles/generate",
            json={"topic": "AI一人自媒体高信噪比日更流水线", "platform": "wechat_mp"},
        )
        assert ab_gen.status_code == 200, ab_gen.text
        cands = ab_gen.json()["candidates"]
        assert len(cands) == 4
        assert all("dimensions" in c and c["ctr_score"] > 50 for c in cands)

        ab_score = client.post(
            "/api/publish/ab-titles/score",
            json={
                "titles": [
                    "算完这笔账：用AI工作流跑通五端日更，每周省下14小时",
                    "震惊！全网第一史上最强AI神器必火！",
                ],
                "platform": "wechat_mp",
            },
        )
        assert ab_score.status_code == 200
        scored = ab_score.json()["candidates"]
        assert scored[0]["compliant"] is True

        # 2. Content Calendar Kanban & Cron Rules
        cal_cr = client.post(
            "/api/calendar/items",
            json={
                "title": "周四晚8点黄金档：一人自媒体开源巨无霸整合深度复盘",
                "stage": "backlog",
                "priority": "high",
                "target_platforms": ["wechat_mp", "douyin", "bilibili"],
            },
        )
        assert cal_cr.status_code == 200, cal_cr.text
        cal_id = cal_cr.json()["item"]["id"]

        cal_mv = client.patch(f"/api/calendar/items/{cal_id}", json={"stage": "scheduled"})
        assert cal_mv.status_code == 200
        assert cal_mv.json()["item"]["stage"] == "scheduled"
        assert len(client.get("/api/calendar/items").json()["items"]) >= 1

        rules_resp = client.get("/api/calendar/rules")
        assert rules_resp.status_code == 200
        assert len(rules_resp.json()["rules"]) >= 2

        new_rule = client.post(
            "/api/calendar/rules",
            json={
                "name": "午间创作者订阅池自动巡检",
                "cron_expr": "30 12 * * *",
                "pipeline_preset": "sync_subscriptions",
                "enabled": True,
            },
        )
        assert new_rule.status_code == 200, new_rule.text
        rid = new_rule.json()["rule"]["id"]
        assert client.patch(f"/api/calendar/rules/{rid}/toggle", json={"enabled": False}).status_code == 200
        assert client.delete(f"/api/calendar/rules/{rid}").status_code == 200

        # 3. 16 Flagship Giant Connectors & Blueprints
        conn_resp = client.get("/api/connectors")
        assert conn_resp.status_code == 200, conn_resp.text
        conns = conn_resp.json()["connectors"]
        assert len(conns) == 16

        probe_all_resp = client.post("/api/connectors/probe-all?timeout_sec=1.5")
        assert probe_all_resp.status_code == 200

        inv_conn = client.post(
            "/api/connectors/ytdlp_sdk/invoke",
            json={"action": "capabilities", "payload": {"query": "technology"}},
        )
        assert inv_conn.status_code == 200, inv_conn.text
        assert inv_conn.json()["ok"] is True

        bp_resp = client.get("/api/connectors/blueprints")
        assert bp_resp.status_code == 200, bp_resp.text
        bp = bp_resp.json()
        for req_key in ("n8n_workflow_json", "dify_openapi_schema", "mcp_server_config", "docker_compose_giants_yaml"):
            assert req_key in bp and bp[req_key]

        # 4. Dual-Mode Agent, 40+ Tools, MCP Manifest, Custom SKILL.md & OmniSuperAgent
        tools_resp = client.get("/api/agent/tools")
        assert tools_resp.status_code == 200
        tools = tools_resp.json()["tools"]
        assert len(tools) >= 38

        mcp_resp = client.get("/api/agent/mcp-manifest")
        assert mcp_resp.status_code == 200
        mcp = mcp_resp.json()
        assert mcp["protocolVersion"] == "2024-11-05"
        assert len(mcp["tools"]) >= 38

        trad_inv = client.post(
            "/api/agent/tools/generate_ab_ctr_titles/invoke",
            json={
                "arguments": {"topic": "开源大模型成本实测", "platform": "wechat_mp"},
                "mode": "traditional",
            },
        )
        assert trad_inv.status_code == 200, trad_inv.text
        assert trad_inv.json()["ok"] is True

        # Custom SKILL.md CRUD & Traditional Execution
        sk_save = client.post(
            "/api/agent/skills",
            json={
                "name": "e2e_chart_and_ab_skill",
                "display_name": "E2E 数据图与爆款标题组合技能",
                "category": "editorial_visuals",
                "description": "先生成对比柱状图再测算高点击A/B标题",
                "bound_tools": ["render_comparison_bar_chart", "generate_ab_ctr_titles"],
                "instructions_md": "# E2E Custom Skill SOP\n1. Render comparison chart\n2. Score 4 A/B titles",
            },
        )
        assert sk_save.status_code == 200, sk_save.text
        assert client.get("/api/agent/skills/e2e_chart_and_ab_skill").status_code == 200

        sk_exec = client.post(
            "/api/agent/skills/e2e_chart_and_ab_skill/execute",
            json={"mode": "traditional", "inputs": {"topic": "AI自媒体提效闭环实测"}},
        )
        assert sk_exec.status_code == 200, sk_exec.text
        assert sk_exec.json()["ok"] is True
        assert client.delete("/api/agent/skills/e2e_chart_and_ab_skill").status_code == 200

        # Multi-tool Conversational Agent turn (leaves showcase session in DB!)
        chat_resp = client.post(
            "/api/agent/chat",
            json={
                "prompt": "帮我围绕AI一人自媒体工作流生成一组爆款A/B标题、一张对比柱状图并排入内容日历",
                "max_steps": 6,
            },
        )
        assert chat_resp.status_code == 200, chat_resp.text
        chat_data = chat_resp.json()
        assert chat_data["ok"] is True
        assert len(chat_data.get("tool_traces", [])) >= 2
        assert chat_data.get("session_id")
        assert client.get(f"/api/agent/sessions/{chat_data['session_id']}").status_code == 200
        assert len(client.get("/api/agent/logs?limit=15").json()["logs"]) >= 2

        # OmniSuperAgent Roster & Hierarchical Multi-Agent Mission
        roster_resp = client.get("/api/agent/super-roster")
        assert roster_resp.status_code == 200, roster_resp.text
        assert len(roster_resp.json().get("sub_agents", [])) == 6

        super_resp = client.post(
            "/api/agent/super-mission",
            json={
                "prompt": "围绕「开源大模型降价潮下的一人自媒体五端矩阵打法」产出数据对比图、爆款A/B标题、五端合规校验并排入内容日历",
                "deliverables_profile": "matrix_growth_pack",
                "prefer_external_connectors": True,
            },
        )
        assert super_resp.status_code == 200, super_resp.text
        sdata = super_resp.json()
        assert sdata["ok"] is True
        assert len(sdata.get("sub_agent_delegations", [])) >= 2
        assert sdata.get("chief_editor_review")


def test_v3_five_stage_autopilot_full_showcase_run() -> None:
    with TestClient(app) as client:
        presets_resp = client.get("/api/autopilot/presets")
        assert presets_resp.status_code == 200
        assert len(presets_resp.json()["presets"]) >= 4

        run_resp = client.post(
            "/api/autopilot/run-sync",
            json={
                "preset": "hot_trend_full_pack",
                "mode": "topic",
                "topic": "开源大模型成本腰斩后，一人自媒体如何搭建高信噪比五端内容矩阵",
                "angle": "contrarian",
                "video_mode": "single",
                "export_jianying": True,
                "create_calendar": True,
                "use_llm": False,
            },
        )
        assert run_resp.status_code == 200, run_resp.text
        run = run_resp.json()["run"]
        assert run["status"] == "completed"
        assert int(run["progress"]) == 100
        assert int(run["article_id"]) > 0
        assert int(run["video_project_id"]) > 0

        jy_file = _to_local_file(run.get("jianying_zip_url") or run.get("jianying_zip_path") or "")
        bundle_file = _to_local_file(run.get("bundle_zip_url") or run.get("bundle_zip_path") or "")
        assert jy_file.is_file() and jy_file.stat().st_size > 1000
        assert bundle_file.is_file() and bundle_file.stat().st_size > 1000

        runs_list = client.get("/api/autopilot/runs?limit=10").json()["runs"]
        assert any(int(r["id"]) == int(run["id"]) for r in runs_list)
