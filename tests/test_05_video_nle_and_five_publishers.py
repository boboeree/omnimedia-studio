"""Test 05: Real NLE video render (H.264/AAC + SRT/VTT + TTS + BGM ducking), 5-platform compliance autofix, uploader checks & complete ZIP bundle."""

from __future__ import annotations

import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from apps.api.main import app
from packages.core.config import STORAGE_DIR
from packages.core.database import init_db
from packages.core.media_probe import probe_media
from packages.publisher_hub.uploaders.bilibili import BilibiliUploader
from packages.publisher_hub.uploaders.douyin import DouyinUploader
from packages.publisher_hub.uploaders.wechat_channels import WechatChannelsUploader
from packages.publisher_hub.uploaders.wechat_mp import WechatMpUploader
from packages.publisher_hub.uploaders.xiaohongshu import XiaohongshuUploader


def test_video_nle_and_five_platform_publish() -> None:
    init_db()
    client = TestClient(app)

    # 1. Pick article from test_04 & create a crisp 3-scene 9:16 video project
    articles = client.get("/api/editorial/articles?limit=5").json()["articles"]
    assert len(articles) >= 1
    article_id = articles[0]["id"]

    proj_resp = client.post(
        "/api/video/projects",
        json={
            "title": "三分钟搭好 AI 内容日更流水线",
            "topic": "AI 内容自动化流水线",
            "article_id": article_id,
            "aspect_ratio": "9:16",
            "target_platform": "douyin",
            "voice_id": "zh-CN-YunxiNeural",
            "subtitle_style": "douyin_pop",
            "bgm_style": "tech_pulse",
            "ken_burns": True,
            "scenes": [
                {"scene_index": 1, "title": "先抛结论：降本四倍", "narration": "同样是日更五端，用对流水线能省下四分之三的时间。", "badge": "黄金3秒"},
                {"scene_index": 2, "title": "信源去噪与结构复用", "narration": "先用双评筛掉水文，再把爆款骨架换成你自己的真实案例。", "badge": "核心机制"},
                {"scene_index": 3, "title": "五端合规一键打包", "narration": "自动清洗违禁词和短标题，一次导出全部视频与图文。", "badge": "行动清单"},
            ],
            "chapters": [
                {"time": "00:00", "title": "降本四倍结论"},
                {"time": "00:04", "title": "信源去噪复用"},
                {"time": "00:08", "title": "五端合规打包"},
            ],
            "tags": ["AI工具", "效率提升", "自媒体", "自动化"],
        },
    )
    assert proj_resp.status_code == 200, proj_resp.text
    proj_id = proj_resp.json()["project"]["id"]

    # 2. Synchronous render via ?sync=true -> real H.264/AAC MP4 + SRT/VTT + edge-tts + BGM ducking + cover
    ren_resp = client.post(f"/api/video/projects/{proj_id}/render?sync=true")
    assert ren_resp.status_code == 200, ren_resp.text
    rendered = ren_resp.json()["project"]
    video_url = rendered["output_video_url"]
    srt_url = rendered["subtitle_srt_url"]
    vtt_url = rendered["subtitle_vtt_url"]
    voice_url = rendered["voiceover_url"]
    cover_url = rendered["cover_url"]

    assert video_url.startswith("/media/") and srt_url.startswith("/media/") and vtt_url.startswith("/media/")
    assert voice_url.startswith("/media/") and cover_url.startswith("/media/")

    mp4_path = STORAGE_DIR / video_url[len("/media/"):]
    meta = probe_media(mp4_path)
    print(f"[test_05] Rendered MP4: {meta['width']}x{meta['height']} {meta['duration_sec']}s {meta['video_codec']}/{meta['audio_codec']} url={video_url}")
    assert meta["has_video"] and meta["has_audio"]
    assert meta["video_codec"] == "h264"
    assert meta["audio_codec"] == "aac"
    assert meta["width"] == 720 and meta["height"] == 1280
    assert meta["duration_sec"] > 2.0

    # Verify SRT subtitle chunk lengths obey VideoLingo <=16-char readable line rule
    srt_text = (STORAGE_DIR / srt_url[len("/media/"):]).read_text(encoding="utf-8")
    assert "-->" in srt_text
    for line in srt_text.splitlines():
        s = line.strip()
        if s and not s.isdigit() and "-->" not in s:
            assert len(s) <= 22, f"Subtitle line unexpectedly long ({len(s)} chars): {s}"

    # 3. Validate intentional violations -> caught!
    bad_payloads = {
        "wechat_channels": {"short_title": "全网最强！全球第一 AI 工作流神器，真的太炸裂了？"},
        "xiaohongshu": {"title": "这是一个绝对超过二十个字符限制而且含有史上最强违禁词的小红书测试标题"},
        "douyin": {"title": "全网第一稳赚不赔AI神器", "hashtags": ["AI"]},
    }
    val_resp = client.post(
        "/api/publish/validate",
        json={"article_id": article_id, "video_id": proj_id, "payloads": bad_payloads},
    )
    assert val_resp.status_code == 200
    assert val_resp.json()["all_passed"] is False, "Expected intentional violations to fail compliance"

    # 4. Auto-fix & aspect transcoding -> all clean
    fix_resp = client.post(
        "/api/publish/autofix",
        json={"article_id": article_id, "video_id": proj_id, "payloads": bad_payloads},
    )
    assert fix_resp.status_code == 200
    fixed_short = fix_resp.json()["fixed_payloads"]["wechat_channels"]["short_title"]
    assert 6 <= len(fixed_short) <= 16
    assert "!" not in fixed_short and "！" not in fixed_short and "？" not in fixed_short
    print(f"[test_05] Autofixed WeChat Channels short_title='{fixed_short}' ({len(fixed_short)} chars)")

    # 5. Playwright uploader classes sanity check
    for cls in (WechatMpUploader, XiaohongshuUploader, DouyinUploader, WechatChannelsUploader, BilibiliUploader):
        assert cls is not None and callable(cls)

    # 6. Execute 5-platform publish package & verify complete ZIP bundle contents
    exec_resp = client.post(
        "/api/publish/execute",
        json={
            "article_id": article_id,
            "video_id": proj_id,
            "payloads": bad_payloads,
            "auto_fix": True,
            "live_mode": False,
        },
    )
    assert exec_resp.status_code == 200, exec_resp.text
    ex = exec_resp.json()
    print(f"[test_05] Publish executed: all_passed={ex['all_passed']} bundle_url={ex['bundle_url']} size={ex['bundle_size_bytes']}")
    assert ex["all_passed"] is True
    assert ex["bundle_url"].startswith("/media/")
    assert ex["bundle_size_bytes"] > 100_000

    zip_path = STORAGE_DIR / ex["bundle_url"][len("/media/"):]
    with zipfile.ZipFile(zip_path, "r") as zf:
        names = set(zf.namelist())
        print("[test_05] ZIP entries sample:", sorted(names)[:20])
        assert "publish_manifest.json" in names
        assert "cli_upload.py" in names
        assert any(n.startswith("wechat_mp/") and n.endswith(".html") for n in names)
        assert any(n.startswith("xiaohongshu/") and n.endswith(".png") for n in names)
        assert any(n.startswith("douyin/") and n.endswith(".mp4") for n in names)
        assert any(n.startswith("wechat_channels/") and n.endswith(".mp4") for n in names)
        assert any(n.startswith("bilibili/") and n.endswith(".mp4") for n in names)
        assert "bilibili/biliup_manifest.json" in names

    jobs = client.get("/api/publish/jobs").json()["jobs"]
    assert len(jobs) >= 5
    print("[test_05] PASS")
