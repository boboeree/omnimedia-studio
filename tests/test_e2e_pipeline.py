"""End-to-end real media verification suite for OmniMedia Studio (including AIHOT feed engine)."""
from __future__ import annotations

import asyncio
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from backend.database import init_db
from backend.main import app
from backend.services.aihot_engine import (
    compile_daily_digest,
    list_ai_clusters,
    list_ai_items,
    refresh_aihot_feeds,
)
from backend.services.compliance_and_publisher import (
    autofix_platform,
    build_default_payloads,
    execute_omni_publish,
    validate_platform,
)
from backend.services.ideation_agent import analyze_topic, clean_ai_cliches, evaluate_originality
from backend.services.trend_radar import list_trends, refresh_all_trends
from backend.services.video_extractor import (
    _normalize_douyin_wm_url,
    dewatermark_video,
    extract_video,
    parse_share_text,
    probe_media,
)
from backend.services.visual_generator import generate_cover


def setup_module():
    init_db()


def test_01_aihot_feed_cluster_and_digest():
    res = asyncio.run(refresh_aihot_feeds(limit_per_source=5))
    assert res["fetched_sources"] >= 5
    items = list_ai_items(selected_only=False, limit=30)
    assert len(items) >= 3, "AIHOT should ingest real AI feeds"
    clusters = list_ai_clusters(limit=10)
    assert len(clusters) >= 1, "AIHOT should cluster items into events"
    digest = compile_daily_digest(max_items=8)
    assert digest["item_count"] >= 3
    assert "## " in digest["markdown_content"]
    print(f"[AIHOT PASS] sources={res['fetched_sources']} items={len(items)} clusters={len(clusters)} digest_items={digest['item_count']}")


def test_02_trends_and_anti_homogenization():
    res = asyncio.run(refresh_all_trends())
    assert res["total_collected"] >= 5
    trends = list_trends(limit=20)
    assert len(trends) >= 5
    idea = analyze_topic(trends[0]["title"], trends[0]["summary"], trends[0]["platform_label"])
    assert len(idea["angles"]) == 4
    assert len(idea["homogenization_trap"]) >= 3

    dirty = "在当今AI快速发展的时代，赋能创作者构建闭环，全网第一史上最强！"
    cleaned, notes = clean_ai_cliches(dirty)
    assert "赋能" not in cleaned and "全网第一" not in cleaned and len(notes) >= 3
    orig = evaluate_originality(cleaned + " 实测 12 分钟省 3 小时。" * 10, "无关背景文本")
    assert 40 <= orig["score"] <= 98
    print(f"[RADAR PASS] collected={res['total_collected']} angles={len(idea['angles'])} cleaned_notes={len(notes)}")


def test_03_video_extract_and_ffmpeg_dewatermark():
    # Verify Douyin share-text parser & playwm->play trick
    parsed = parse_share_text("7.82 复制打开抖音 https://v.douyin.com/iABC123/ 看看")
    assert parsed["platform"] == "douyin"
    assert _normalize_douyin_wm_url("https://aweme.snssdk.com/aweme/v1/playwm/?video_id=123") == "https://aweme.snssdk.com/aweme/v1/play/?video_id=123"

    # Extract real public Bilibili popular video clip
    bili_list = list_trends(platform="bilibili", limit=5)
    bvid = next((t["extra"]["bvid"] for t in bili_list if t.get("extra", {}).get("bvid")), "")
    assert bvid, "Expected a real Bilibili BVID from live trends"
    raw_asset = extract_video(bvid, max_seconds=6)
    raw_probe = probe_media(raw_asset["file_path"])
    assert raw_probe["has_video"] and raw_probe["width"] > 0 and raw_probe["duration"] >= 2.0

    # Apply real FFmpeg delogo + dedup filter
    clean_asset = dewatermark_video(raw_asset["id"], region="top_right", crop_bars=True, flip_horizontal=False, color_boost=True, speed_factor=1.02)
    clean_probe = probe_media(clean_asset["file_path"])
    assert clean_asset["watermark_removed"] == 1
    assert clean_probe["has_video"] and clean_probe["video_codec"] == "h264"
    print(f"[MEDIA PASS] bvid={bvid} raw={raw_probe['width']}x{raw_probe['height']} clean={clean_probe['width']}x{clean_probe['height']} ({clean_probe['duration']}s)")


def test_04_wechat_article_and_cover_900x383():
    cover = generate_cover("AIHOT 每日精选拆解", "拒绝二手焦虑 · 一手算账视角", "测试封面", ratio="2.35:1", theme="vermilion")
    c_probe = probe_media(cover)
    assert c_probe["width"] == 900 and c_probe["height"] == 383

    with TestClient(app) as client:
        r = client.post("/api/aihot/digest/to-article", json={"theme": "vermilion_editorial"})
        assert r.status_code == 200
        art = r.json()["article"]
        assert 'style="' in art["wechat_html"]
        assert "<script" not in art["wechat_html"].lower()
        assert len(art["markdown_content"]) >= 250
        print(f"[WECHAT PASS] article_id={art['id']} chars={len(art['markdown_content'])} score={art['originality_score']}")


def test_05_video_studio_tts_ffmpeg_and_four_platform_bundle():
    with TestClient(app) as client:
        assets = client.get("/api/assets").json()["assets"]
        clean_id = next((a["id"] for a in assets if a["watermark_removed"]), 0)

        r_script = client.post(
            "/api/videos/script",
            json={
                "topic_title": "AI 智能体正在改写一人工作室效率账单",
                "topic_summary": "一手实测多源情报采集、去水印剪辑与四端分发工作流。",
                "angle_key": "contrarian",
                "target_platform": "douyin",
                "voice_id": "zh-CN-YunxiNeural",
                "bgm_style": "tech_pulse",
                "preferred_asset_id": clean_id,
            },
        )
        assert r_script.status_code == 200
        vid_id = r_script.json()["video"]["id"]

        r_render = client.post(f"/api/videos/render/{vid_id}")
        assert r_render.status_code == 200, r_render.text
        rendered = r_render.json()["video"]
        vp = probe_media(rendered["video_path"])
        assert vp["video_codec"] == "h264" and vp["has_audio"] and vp["audio_codec"] == "aac"
        assert vp["width"] == 720 and vp["height"] == 1280 and vp["duration"] >= 8.0
        print(f"[VIDEO PASS] id={vid_id} {vp['width']}x{vp['height']} {vp['video_codec']}/{vp['audio_codec']} dur={vp['duration']}s engines={rendered.get('tts_engines')}")

        # Test compliance catching violations -> autofix -> 4-platform ZIP bundle
        articles = client.get("/api/articles").json()["articles"]
        payloads = build_default_payloads(articles[0], rendered)
        # Inject intentional violations
        payloads["wechat_channels"]["short_title"] = "这是一个超过十六个字而且带感叹号的违规短标题！！"
        payloads["douyin"]["title"] = "史上最强全网第一 AI 神器！"
        bad_ch = validate_platform("wechat_channels", payloads["wechat_channels"])
        bad_dy = validate_platform("douyin", payloads["douyin"])
        assert not bad_ch["passed"] and not bad_dy["passed"]

        # Execute omni-publish with autofix enabled (creates 3:4 & 16:9 aspect variants automatically)
        pub_res = asyncio.run(execute_omni_publish(payloads, article_id=articles[0]["id"], video_id=vid_id, auto_fix_before_publish=True))
        assert pub_res["all_passed"], f"Reports: {pub_res['reports']}"
        zp = Path(pub_res["bundle_path"])
        assert zp.exists()
        with zipfile.ZipFile(str(zp), "r") as zf:
            names = set(zf.namelist())
            for req_file in [
                "wechat_mp/article.html",
                "wechat_mp/cover_900x383.png",
                "douyin/video.mp4",
                "wechat_channels/video.mp4",
                "bilibili/video.mp4",
                "publish_manifest.json",
                "run_local_upload.py",
            ]:
                assert req_file in names, f"Missing {req_file} in bundle: {names}"
        print(f"[PUBLISH PASS] bundle={zp.name} size={zp.stat().st_size} bytes files={len(names)}")
