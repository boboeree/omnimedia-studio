"""Test 03: Viral video disassembly (ASR/fallback + gt(scene) keyframes) -> clone_video, article disassembly -> dossier -> clone_article + originality audit."""

from __future__ import annotations

from fastapi.testclient import TestClient

from apps.api.main import app
from packages.core.database import init_db


def test_viral_replicator_end_to_end() -> None:
    init_db()
    client = TestClient(app)

    # 1. Pick real extracted/dewatermarked video asset from test_02
    assets = client.get("/api/extractor/assets?asset_type=video&limit=10").json()["assets"]
    assert len(assets) >= 1, "Expected at least one video asset from test_02"
    target_asset = assets[0]

    # 2. Disassemble real video -> ASR/fallback + FFmpeg gt(scene) cuts + keyframe JPGs
    vd_resp = client.post(
        "/api/replicator/disassemble/video",
        json={"asset_id": target_asset["id"], "scene_threshold": 0.22},
    )
    assert vd_resp.status_code == 200, vd_resp.text
    v_dis = vd_resp.json()["disassembly"]
    shots = v_dis["shots"]
    print(f"[test_03] Video disassembly #{v_dis['id']} shots={len(shots)} pacing={v_dis.get('pacing_dna')}")
    assert len(shots) >= 1
    assert any(s.get("keyframe_url", "").startswith("/media/") for s in shots)

    # 3. Build real topic dossier (hv-analysis) referencing seeded AIHOT items
    ai_items = client.get("/api/aihot/items?selected_only=true&limit=5").json()["items"]
    ai_ids = [it["id"] for it in ai_items[:3]]
    d_resp = client.post(
        "/api/replicator/dossiers",
        json={
            "topic": "开源大模型成本腰斩：团队如何用 AI 流水线把日更效率拉升 4 倍",
            "keywords": ["DeepSeek", "AI 工作流", "降本", "自动化分发"],
            "ai_item_ids": ai_ids,
            "use_llm": False,
        },
    )
    assert d_resp.status_code == 200, d_resp.text
    dossier = d_resp.json()["dossier"]
    print(f"[test_03] Dossier #{dossier['id']} topic={dossier['topic']}")
    assert dossier["id"] > 0

    # 4. Clone new video project from video disassembly + dossier (借骨换肉)
    cv_resp = client.post(
        "/api/replicator/clone/video",
        json={
            "disassembly_id": v_dis["id"],
            "dossier_id": dossier["id"],
            "topic_prompt": "开源大模型成本腰斩后，普通团队怎么搭日更流水线",
            "target_platform": "douyin",
            "aspect_ratio": "9:16",
            "use_llm": False,
        },
    )
    assert cv_resp.status_code == 200, cv_resp.text
    cloned_proj = cv_resp.json()["project"]
    print(f"[test_03] Cloned video project #{cloned_proj['id']} scenes={len(cloned_proj['scenes'])}")
    assert cloned_proj["id"] > 0 and len(cloned_proj["scenes"]) >= 2

    # 5. Disassemble scraped WeChat article skeleton
    scraped = client.get("/api/crawlers/scraped?limit=5").json()["articles"]
    assert len(scraped) >= 1
    ad_resp = client.post(
        "/api/replicator/disassemble/article",
        json={"scraped_id": scraped[0]["id"], "use_llm": False},
    )
    assert ad_resp.status_code == 200, ad_resp.text
    a_dis = ad_resp.json()["disassembly"]
    assert a_dis["skeleton"].get("headline_formula")
    print(f"[test_03] Article disassembly #{a_dis['id']} formula={a_dis['skeleton'].get('headline_formula')}")

    # 6. Clone new article from skeleton + dossier
    ca_resp = client.post(
        "/api/replicator/clone/article",
        json={
            "disassembly_id": a_dis["id"],
            "dossier_id": dossier["id"],
            "topic_prompt": "2026年个人团队的 AI 内容流水线实测账单",
            "use_llm": False,
        },
    )
    assert ca_resp.status_code == 200, ca_resp.text
    cloned_art = ca_resp.json()["article"]
    assert cloned_art["id"] > 0 and len(cloned_art["markdown_content"]) > 300

    # 7. Originality audit check
    audit_resp = client.post(
        "/api/replicator/audit",
        json={
            "draft_text": cloned_art["markdown_content"],
            "source_text": scraped[0]["markdown_content"],
            "source_dhash": target_asset.get("dhash_before", ""),
            "candidate_dhash": target_asset.get("dhash_after", ""),
        },
    )
    assert audit_resp.status_code == 200, audit_resp.text
    audit = audit_resp.json()["audit"]
    print(f"[test_03] Originality audit: {audit}")
    assert "score" in audit and "risk" in audit and "overlap_3gram" in audit
    assert float(audit["score"]) >= 50
    assert int(audit.get("frame_hamming_dist", -1)) >= 0
    print("[test_03] PASS")
