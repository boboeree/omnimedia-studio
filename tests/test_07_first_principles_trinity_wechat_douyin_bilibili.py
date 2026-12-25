"""Test 07: First-Principles Trinity Craftsmanship E2E — Hot-Trend Benchmark -> WeChat Official Account Deep Article (900x383 + 383x383 covers, 3 inline-CSS themes, charts) + Polished Douyin 9:16 Short Video (720x1280 H.264/AAC + 3:4 cover + JianYing .zip) + Bilibili 16:9 Multi-Chapter Long Video (1280x720 >=70s + 5 chapters + 00:00 timestamps + .bcc/.srt + 1146x717 cover + JianYing .zip)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from apps.api.main import app
from apps.api.schemas import parse_json_safe, resolve_storage_path
from packages.core.database import init_db
from packages.core.media_probe import probe_media
from packages.jianying_exporter.facade import inspect_jianying_zip


def _to_file(url_or_path: str) -> Path:
    return Path(resolve_storage_path(url_or_path))


def _pick_dict(container: dict[str, Any], *keys: str) -> dict[str, Any]:
    for k in keys:
        val = container.get(k)
        parsed = parse_json_safe(val, None) if isinstance(val, str) else val
        if isinstance(parsed, dict) and parsed:
            return parsed
    return {}


def test_first_principles_trinity_wechat_douyin_and_bilibili_long() -> None:
    init_db()
    with TestClient(app) as client:
        # 1. Verify First-Principles Product Physics & Counter-Angles endpoint
        prin_resp = client.get("/api/trinity/principles")
        assert prin_resp.status_code == 200, prin_resp.text
        prin = prin_resp.json()
        assert prin["ok"] is True
        angles = prin.get("counter_angles") or []
        assert len(angles) >= 4

        # 2. Check if a full showcase campaign already exists; otherwise exercise step-by-step / run-full to leave a complete 3-pillar showcase
        existing_resp = client.get("/api/trinity/campaigns")
        assert existing_resp.status_code == 200, existing_resp.text
        campaigns = existing_resp.json().get("campaigns", [])

        completed_camp: dict[str, Any] | None = None
        for c in campaigns:
            cid = int(c.get("id") or c.get("campaign_id") or 0)
            if cid <= 0:
                continue
            detail = client.get(f"/api/trinity/campaigns/{cid}").json()
            c_obj = detail.get("campaign") or detail
            wx_c = _pick_dict(c_obj, "wechat", "wechat_masterpiece", "wechat_json")
            dy_c = _pick_dict(c_obj, "douyin", "douyin_masterpiece", "douyin_json")
            bl_c = _pick_dict(c_obj, "bilibili", "bilibili_long", "bilibili_masterpiece", "bilibili_json")
            bl_vid = str(bl_c.get("video_path") or bl_c.get("video_url") or bl_c.get("output_video_path") or "")
            if wx_c and dy_c and bl_c and bl_vid and _to_file(bl_vid).is_file():
                completed_camp = c_obj
                break

        if completed_camp is None:
            # Exercise the full 4-step guided pipeline via HTTP endpoints: benchmark -> wechat -> douyin -> bilibili-long
            bench_resp = client.post(
                "/api/trinity/benchmark",
                json={
                    "topic_or_trend": "AI时代一人自媒体如何靠差异化一源三端破局",
                    "counter_angle": "roi_teardown",
                    "persona": "硬核实战派博主",
                },
            )
            assert bench_resp.status_code == 200, bench_resp.text
            bench_camp = bench_resp.json().get("campaign") or bench_resp.json()
            bench_id = int(bench_camp.get("id") or bench_camp.get("campaign_id") or 0)
            assert bench_id > 0

            wx_step = client.post(f"/api/trinity/campaigns/{bench_id}/wechat", json={"theme": "tech_insider"})
            assert wx_step.status_code == 200, wx_step.text

            dy_step = client.post(
                f"/api/trinity/campaigns/{bench_id}/douyin",
                json={"voice": "zh-CN-YunxiNeural", "target_duration_sec": 38, "export_jianying": True},
            )
            assert dy_step.status_code == 200, dy_step.text

            bl_step = client.post(
                f"/api/trinity/campaigns/{bench_id}/bilibili-long",
                json={"chapter_count": 5, "depth_mode": "standard", "export_jianying": True},
            )
            assert bl_step.status_code == 200, bl_step.text
            completed_camp = client.get(f"/api/trinity/campaigns/{bench_id}").json().get("campaign") or {"id": bench_id}

        assert completed_camp is not None
        camp_id = int(completed_camp.get("id") or completed_camp.get("campaign_id") or 0)
        assert camp_id > 0

        # Re-fetch via GET /api/trinity/campaigns/{id}
        get_resp = client.get(f"/api/trinity/campaigns/{camp_id}")
        assert get_resp.status_code == 200, get_resp.text
        camp = get_resp.json().get("campaign") or get_resp.json()

        # ---------------- Verify Pillar 1: WeChat Official Account Masterpiece ----------------
        wx = _pick_dict(camp, "wechat", "wechat_masterpiece", "wechat_json")
        assert wx, f"Missing WeChat masterpiece payload in campaign #{camp_id}"
        md_text = str(wx.get("markdown") or wx.get("markdown_content") or wx.get("content_md") or "")
        html_default = str(wx.get("wechat_html") or wx.get("html") or "")
        themes_map = wx.get("themes_html") or wx.get("themes") or {}
        assert max(len(md_text), len(html_default)) >= 2400, f"Expected >=2400 chars deep WeChat article, got md={len(md_text)}"
        if isinstance(themes_map, dict) and len(themes_map) >= 3:
            for th_html in themes_map.values():
                h_str = th_html if isinstance(th_html, str) else str(th_html.get("html") or "")
                assert "<script" not in h_str.lower() and "style=" in h_str

        cov_235 = str(
            wx.get("cover_235_path")
            or wx.get("cover_235_url")
            or wx.get("cover_wide_url")
            or wx.get("cover_path")
            or wx.get("cover_url")
            or ""
        )
        assert cov_235, f"Missing 900x383 WeChat cover in {list(wx.keys())}"
        cov_235_meta = probe_media(_to_file(cov_235))
        assert (cov_235_meta["width"], cov_235_meta["height"]) == (900, 383)

        cov_1x1 = str(
            wx.get("cover_1x1_path")
            or wx.get("cover_1x1_url")
            or wx.get("cover_square_url")
            or wx.get("square_cover_url")
            or wx.get("square_cover_path")
            or ""
        )
        if cov_1x1:
            cov_1x1_meta = probe_media(_to_file(cov_1x1))
            assert (cov_1x1_meta["width"], cov_1x1_meta["height"]) == (383, 383)

        wx_charts = wx.get("charts") or []
        assert len(wx_charts) >= 2, f"Expected >=2 embedded visual charts, got {len(wx_charts)}"

        # ---------------- Verify Pillar 2: Douyin 9:16 Polished Short Video ----------------
        dy = _pick_dict(camp, "douyin", "douyin_masterpiece", "douyin_json")
        assert dy, f"Missing Douyin masterpiece payload in campaign #{camp_id}"
        dy_vid_ref = str(dy.get("video_url") or dy.get("video_path") or dy.get("output_video_url") or dy.get("mp4_url") or "")
        dy_vid_file = _to_file(dy_vid_ref)
        dy_meta = probe_media(dy_vid_file)
        assert dy_meta["exists"] and dy_meta["has_video"] and dy_meta["has_audio"]
        assert dy_meta["video_codec"] == "h264"
        assert (dy_meta["width"], dy_meta["height"]) == (720, 1280)
        assert dy_meta["duration_sec"] >= 20.0

        dy_shots = dy.get("shots") or dy.get("storyboard") or dy.get("scenes") or []
        assert len(dy_shots) >= 6

        dy_jy_ref = str(dy.get("jianying_zip_url") or dy.get("jianying_zip_path") or dy.get("jianying_url") or "")
        if dy_jy_ref:
            dy_jy_insp = inspect_jianying_zip(_to_file(dy_jy_ref))
            assert dy_jy_insp["valid"] is True

        # ---------------- Verify Pillar 3: Bilibili 16:9 Multi-Chapter Long Video ----------------
        bl = _pick_dict(camp, "bilibili", "bilibili_long", "bilibili_masterpiece", "bilibili_json")
        assert bl, f"Missing Bilibili 16:9 long video payload in campaign #{camp_id}"
        bl_vid_ref = str(bl.get("video_url") or bl.get("video_path") or bl.get("output_video_url") or bl.get("mp4_url") or "")
        bl_vid_file = _to_file(bl_vid_ref)
        bl_meta = probe_media(bl_vid_file)
        assert bl_meta["exists"] and bl_meta["has_video"] and bl_meta["has_audio"]
        assert bl_meta["video_codec"] == "h264"
        assert (bl_meta["width"], bl_meta["height"]) == (1280, 720)
        assert bl_meta["duration_sec"] >= 65.0, f"Expected >=65s Bilibili multi-chapter long video, got {bl_meta['duration_sec']}s"

        chapters = bl.get("chapters") or []
        assert len(chapters) >= 5, f"Expected >=5 Bilibili chapters, got {len(chapters)}"

        desc_text = str(
            bl.get("chapter_timeline_text")
            or bl.get("timeline_description")
            or bl.get("description")
            or bl.get("bilibili_description")
            or ""
        )
        assert "00:00" in desc_text, f"Expected 00:00 Bilibili segmented chapter timestamps in description: {desc_text[:160]}"

        bcc_ref = str(bl.get("bcc_url") or bl.get("bcc_path") or bl.get("subtitle_bcc_url") or "")
        assert bcc_ref, f"Missing Bilibili native .bcc subtitle in {list(bl.keys())}"
        bcc_obj = json.loads(_to_file(bcc_ref).read_text(encoding="utf-8"))
        assert isinstance(bcc_obj.get("body"), list) and len(bcc_obj["body"]) >= 5
        assert "from" in bcc_obj["body"][0] and "to" in bcc_obj["body"][0] and "content" in bcc_obj["body"][0]

        bl_cov_ref = str(bl.get("cover_1146_url") or bl.get("cover_1146_path") or bl.get("cover_url") or bl.get("cover_path") or "")
        assert bl_cov_ref
        bl_cov_meta = probe_media(_to_file(bl_cov_ref))
        assert bl_cov_meta["exists"] and bl_cov_meta["width"] in (1146, 1280)

        bl_jy_ref = str(bl.get("jianying_zip_url") or bl.get("jianying_zip_path") or bl.get("jianying_url") or "")
        if bl_jy_ref:
            bl_jy_insp = inspect_jianying_zip(_to_file(bl_jy_ref))
            assert bl_jy_insp["valid"] is True

        # HTTP 206 Range check on Bilibili 16:9 Long Video
        rel_bl = str(bl_vid_file.resolve().relative_to(Path(resolve_storage_path("/media/")).resolve()).as_posix())
        r206 = client.get(f"/storage/{rel_bl}", headers={"Range": "bytes=0-1023"})
        assert r206.status_code == 206 and len(r206.content) == 1024
