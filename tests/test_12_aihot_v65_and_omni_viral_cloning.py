"""End-to-end test suite for v6.5 AIHOT 1:1 intelligence pipeline & 4-Platform Omni Viral Cloning Studio."""
from __future__ import annotations

from pathlib import Path
from fastapi.testclient import TestClient
from PIL import Image

from apps.api.main import app
from packages.core.config import STORAGE_DIR

client = TestClient(app)


def _resolve_media_file(media_url: str) -> Path:
    clean = media_url.split("?", 1)[0].strip()
    assert clean.startswith("/media/"), f"Expected /media/ URL, got {media_url}"
    return STORAGE_DIR / clean.removeprefix("/media/")


def test_aihot_overview_bundle_and_first_party_filter() -> None:
    resp = client.get("/api/aihot/overview", params={"mode": "selected", "limit": 20})
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert len(data["items"]) >= 5
    assert "river_stats" in data
    assert data["river_stats"]["sources_count"] >= 15
    assert data["river_stats"]["selected_count"] >= 5

    # Ensure selected items have clean Chinese editorial headlines without legacy boilerplate
    first = data["items"][0]
    title = str(first.get("zh_title") or first.get("original_title") or "")
    summary = str(first.get("answer_summary") or "")
    assert len(title) >= 4
    assert not summary.startswith("【核心结论】")

    # First-party filter
    fp_resp = client.get("/api/aihot/overview", params={"mode": "all", "channel": "firstParty", "limit": 20})
    assert fp_resp.status_code == 200
    assert fp_resp.json()["ok"] is True


def test_four_platform_omni_viral_cloning_and_xhs_3x4_rendering() -> None:
    # 1. Presets & pre-seeded showcase records
    p_resp = client.get("/api/replicator/omni-presets")
    assert p_resp.status_code == 200
    p_data = p_resp.json()
    assert p_data["ok"] is True
    assert len(p_data["presets"]) >= 8
    assert len(p_data["history"]) >= 4

    # 2. Viral DNA analysis
    a_resp = client.post(
        "/api/replicator/omni-analyze",
        json={
            "raw_text": "实测了14天本地AI自媒体工作流，退掉3个吃灰会员，把单篇深度稿和短视频总耗时从5小时压到50分钟。",
            "source_platform": "auto",
            "title": "实测14天本地AI工作流真实账单",
        },
    )
    assert a_resp.status_code == 200
    analysis = a_resp.json()["analysis"]
    assert analysis["hkr_score"]["total"] >= 60
    assert len(analysis["anti_homogenization_angles"]) >= 4

    # 3. 4-Platform simultaneous viral cloning
    c_resp = client.post(
        "/api/replicator/omni-clone",
        json={
            "source_text": "实测了14天本地AI自媒体工作流，退掉3个吃灰会员，把单篇深度稿和短视频总耗时从5小时压到50分钟。",
            "source_title": "实测14天本地AI工作流真实账单",
            "new_topic": "下班后两小时做技术自媒体：零废话四端内容流水线实测",
            "angle_id": "first_hand_test",
            "style_persona": "khazix_live",
            "personal_experience": "连续两周每晚9点到11点实测，把找选题到排版剪辑压进95分钟。",
            "target_platforms": ["wechat", "xiaohongshu", "douyin", "bilibili"],
            "xhs_card_count": 6,
            "xhs_template": "cream_magazine",
            "wechat_theme": "wenyan_lapis",
        },
    )
    assert c_resp.status_code == 200
    c_data = c_resp.json()
    assert c_data["ok"] is True
    clone_id = int(c_data["clone_id"])
    assert c_data["originality"]["originality_score"] >= 80.0
    assert c_data["originality"]["compliance_passed"] is True

    outputs = c_data["outputs"]
    # WeChat assertions (anti-AI-cliché + inline HTML + cover)
    wx = outputs["wechat"]
    assert len(wx["titles"]) >= 3
    assert len(wx["markdown"]) >= 1200
    for forbidden_ai in ("说白了", "意味着什么", "综上所述", "——"):
        assert forbidden_ai not in wx["markdown"]
    assert "<" in wx["wechat_html"]
    assert _resolve_media_file(wx["cover_url"]).is_file()

    # Xiaohongshu assertions (<=20 char titles + real 1080x1440 3:4 PNG cards)
    xhs = outputs["xiaohongshu"]
    assert len(xhs["selected_title"]) <= 20
    assert len(xhs["cards"]) == 6
    for card in xhs["cards"]:
        img_path = _resolve_media_file(card["image_url"])
        assert img_path.is_file(), f"Missing rendered XHS PNG: {img_path}"
        with Image.open(img_path) as im:
            assert im.size == (1080, 1440), f"Expected (1080, 1440) 3:4 PNG, got {im.size}"

    # Douyin assertions (3s hooks + MoneyPrinterTurbo/NarratoAI broll_keywords)
    dy = outputs["douyin"]
    assert len(dy["hook_variants"]) >= 3
    assert len(dy["segments"]) >= 5
    assert isinstance(dy["segments"][0].get("broll_keywords"), list)
    assert len(dy["segments"][0]["broll_keywords"]) >= 1

    # Bilibili assertions (16:9 cover + 00:00 chapters + energy_peak & danmaku_cue)
    bili = outputs["bilibili"]
    assert "00:00" in bili["chapters_desc"]
    assert len(bili["chapters"]) >= 4
    assert bili["chapters"][0].get("energy_peak", 0) >= 75
    assert _resolve_media_file(bili["cover_url"]).is_file()

    # 4. Natural-language Xiaohongshu card edit & style switch re-render
    rr_resp = client.post(
        "/api/replicator/xhs-render-cards",
        json={
            "clone_id": clone_id,
            "template_id": "minimal_compare",
            "cards": xhs["cards"],
            "instruction": "把第 3 页改成四步时间轴实操清单",
        },
    )
    assert rr_resp.status_code == 200
    rr_cards = rr_resp.json()["cards"]
    assert len(rr_cards) == 6
    p3_file = _resolve_media_file(rr_cards[2]["image_url"])
    assert p3_file.is_file()

    # 5. Direct handoff into OpenCut 6-track NLE timeline
    ho_resp = client.post(
        "/api/replicator/handoff",
        json={"clone_id": clone_id, "target": "omnicut", "platform": "douyin"},
    )
    assert ho_resp.status_code == 200
    assert int(ho_resp.json()["nle_project_id"]) > 0
