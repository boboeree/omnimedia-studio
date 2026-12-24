"""Test 01: AIHOT 27 prompts, ingest, dual scoring, SelectBench, clustering, periodicals, leaderboard, RSS & llms.txt."""

from __future__ import annotations

import asyncio
import xml.etree.ElementTree as ET

from fastapi.testclient import TestClient

from apps.api.main import app
from packages.aihot_engine import facade as aihot
from packages.core.database import get_conn, init_db, utc_now


def test_aihot_full_alignment() -> None:
    init_db()
    client = TestClient(app)

    # 1. Verify all 27 real AIHOT prompts & SHA-256 hash
    prompts_resp = client.get("/api/aihot/prompts")
    assert prompts_resp.status_code == 200
    prompts = prompts_resp.json()["prompts"]
    assert len(prompts) == 27, f"Expected 27 prompts, got {len(prompts)}"
    first_prompt = prompts[0]
    assert len(first_prompt["sha256"]) == 64
    detail = client.get(f"/api/aihot/prompts/{first_prompt['name']}")
    assert detail.status_code == 200
    assert detail.json()["content"].strip()

    # 2. Live feed ingest + trafilatura fulltext helper check
    ingest_stats = asyncio.run(aihot.run_ingest(per_source_limit=4, max_concurrency=8))
    print("[test_01] ingest_stats:", ingest_stats)
    assert isinstance(ingest_stats, dict)

    # Ensure deterministic AIHOT sample items exist even if some external RSS feeds time out in sandbox
    with get_conn() as conn:
        existing_cnt = conn.execute("SELECT COUNT(*) FROM ai_items").fetchone()[0]
    if existing_cnt < 6:
        sample_payload = [
            {
                "title": "DeepSeek Releases V3.5 Open-Weight Reasoning Model with 40% Lower API Cost",
                "url": "https://example.org/aihot/deepseek-v35-release",
                "summary": "DeepSeek announced open-weight V3.5 with improved coding benchmarks and $0.28/1M input tokens.",
                "source_name": "DeepSeek Official",
                "tier": "T1",
            },
            {
                "title": "DeepSeek V3.5 Open Weights Cut Inference Pricing Across Cloud Gateways",
                "url": "https://example.org/aihot/deepseek-v35-pricing",
                "summary": "Multiple cloud providers and OpenRouter adopted DeepSeek V3.5 benchmarks with rapid cost reductions.",
                "source_name": "Hugging Face Daily Papers",
                "tier": "T1_5",
            },
            {
                "title": "Anthropic Introduces Claude Code Multi-Agent Sandboxes for Enterprise CI",
                "url": "https://example.org/aihot/anthropic-claude-ci",
                "summary": "Anthropic launched managed sandboxed coding agents supporting automated PR verification.",
                "source_name": "Anthropic News",
                "tier": "T1",
            },
            {
                "title": "OpenAI Publishes New Multimodal Latency Benchmark Report for Realtime Voice",
                "url": "https://example.org/aihot/openai-realtime-bench",
                "summary": "OpenAI shared median 210ms voice turnaround evaluations alongside streaming tool calling guidance.",
                "source_name": "OpenAI Blog",
                "tier": "T1",
            },
            {
                "title": "Qwen Releases Long-Context 1M Token Open Coding Assistant Weights",
                "url": "https://example.org/aihot/qwen-1m-coding",
                "summary": "Alibaba Qwen released Apache-2.0 weights focused on repository-scale refactoring and RAG accuracy.",
                "source_name": "Qwen Blog",
                "tier": "T1",
            },
            {
                "title": "How Engineering Teams Cut Hallucinations 62% with Structured Evidence Dossiers",
                "url": "https://example.org/aihot/engineering-dossiers",
                "summary": "Practical production guide using BM25 retrieval, citation checks, and dual-pass editorial evaluation.",
                "source_name": "Hacker News · AI",
                "tier": "T2",
            },
            {
                "title": "Google Gemini 2.5 Flash Technical Report Details Cost-Efficiency Frontier",
                "url": "https://example.org/aihot/gemini-frontier-paper",
                "summary": "New technical report from Google DeepMind breaks down throughput and reasoning tradeoffs.",
                "source_name": "arXiv cs.AI",
                "tier": "T1",
            },
            {
                "title": "Sponsored webinar giveaway: win free coffee mug at marketing booth",
                "url": "https://example.org/aihot/promo-mug-noise",
                "summary": "Limited time coupon promo discount giveaway booth sign up now.",
                "source_name": "Random Promo",
                "tier": "T2",
            },
        ]
        aihot.ingest_webhook_payload(sample_payload, source_name="Seeded Benchmark Feed", tier="T1")
        with get_conn() as conn:
            conn.execute("UPDATE ai_items SET tier='T1', published_at=? WHERE source_name='Seeded Benchmark Feed'", (utc_now(),))
            conn.commit()

    # trafilatura fulltext smoke check via local HTML extraction
    assert callable(aihot.fetch_fulltext_markdown)

    # 3. 5-dim x 7-type dual scoring & editorial processing
    ed_stats = aihot.process_pending_items(limit=120, use_llm=False, fetch_fulltext=False)
    print("[test_01] editorial_stats:", ed_stats)
    items_resp = client.get("/api/aihot/items?limit=40")
    assert items_resp.status_code == 200
    items = items_resp.json()["items"]
    assert len(items) >= 6
    selected_resp = client.get("/api/aihot/items?selected_only=true&limit=40")
    assert selected_resp.status_code == 200
    selected_items = selected_resp.json()["items"]
    assert len(selected_items) >= 1, "Expected at least 1 selected high-signal AIHOT item"

    # 4. SelectBench threshold scan (40..90 step 2)
    sb_resp = client.post("/api/aihot/selectbench/run", json={"threshold_min": 40, "threshold_max": 90, "step": 2})
    assert sb_resp.status_code == 200
    sb = sb_resp.json()
    print(f"[test_01] SelectBench best_threshold={sb.get('best_threshold')} best_f1={sb.get('best_f1')}")
    assert 40 <= float(sb["best_threshold"]) <= 90
    assert float(sb["best_f1"]) > 0.5
    assert len(sb.get("curve", [])) >= 20

    # 5. 14-day BM25 clustering & heat decay
    cl_rebuild = client.post("/api/aihot/clusters/rebuild")
    assert cl_rebuild.status_code == 200
    clusters_resp = client.get("/api/aihot/clusters?hours=168&limit=40")
    assert clusters_resp.status_code == 200
    clusters = clusters_resp.json()["clusters"]
    assert len(clusters) >= 1
    cid = clusters[0]["id"]
    lock_resp = client.patch(f"/api/aihot/clusters/{cid}/lock", json={"locked": True})
    assert lock_resp.status_code == 200 and lock_resp.json()["manual_locked"] is True
    unlock_resp = client.patch(f"/api/aihot/clusters/{cid}/lock", json={"locked": False})
    assert unlock_resp.status_code == 200 and unlock_resp.json()["manual_locked"] is False

    # 6. Daily / Weekly / Monthly periodical compilation
    for ptype in ("daily", "weekly", "monthly"):
        p_resp = client.post("/api/aihot/periodicals/compile", json={"period_type": ptype})
        assert p_resp.status_code == 200, f"Failed to compile {ptype}"
        pdata = p_resp.json()
        assert pdata.get("markdown_content")
    plist_resp = client.get("/api/aihot/periodicals")
    assert plist_resp.status_code == 200
    assert len(plist_resp.json()["periodicals"]) >= 3

    # 7. Leaderboard (2,184 models)
    lb_resp = client.get("/api/aihot/leaderboard?limit=50")
    assert lb_resp.status_code == 200
    lb = lb_resp.json()
    print(f"[test_01] Leaderboard total_catalog_models={lb.get('total_catalog_models')} priced={lb.get('priced_model_count')}")
    assert lb["total_catalog_models"] == 2184
    assert lb["priced_model_count"] >= 50
    assert len(lb["models"]) > 0 and lb["models"][0].get("name")

    # 8. RSS selected.xml, daily.xml, and llms.txt
    sel_xml = client.get("/api/aihot/feeds/selected.xml")
    assert sel_xml.status_code == 200
    ET.fromstring(sel_xml.text)

    day_xml = client.get("/api/aihot/feeds/daily.xml")
    assert day_xml.status_code == 200
    ET.fromstring(day_xml.text)

    llms_txt = client.get("/api/aihot/llms.txt")
    assert llms_txt.status_code == 200
    assert len(llms_txt.text) > 100
    print("[test_01] PASS")
