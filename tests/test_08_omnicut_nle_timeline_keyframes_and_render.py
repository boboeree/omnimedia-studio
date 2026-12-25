"""Test 08: OmniCut Built-in JianYing / AE-Class 5-Track Timeline, Cubic-Bezier/Spring Keyframes, AI Timeline Copilot, Multi-Track FFmpeg Master Render & Bidirectional JianYing Pro .zip Roundtrip."""

from __future__ import annotations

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


def _extract_tracks(project_obj: dict[str, Any]) -> Any:
    tl = parse_json_safe(project_obj.get("timeline") or project_obj.get("timeline_json"), {})
    if isinstance(tl, dict) and tl.get("tracks"):
        return tl["tracks"]
    return project_obj.get("tracks") or []


def test_omnicut_nle_5track_timeline_keyframes_ai_edit_render_and_jianying_roundtrip() -> None:
    init_db()
    with TestClient(app) as client:
        # 1. Capabilities: AE motion presets, transitions, color grades, 5 track types
        cap_resp = client.get("/api/nle/capabilities")
        assert cap_resp.status_code == 200, cap_resp.text
        cap = cap_resp.json()
        assert cap["ok"] is True

        # 2. Pre-seeded showcase 9:16 & 16:9 NLE timelines
        list_resp = client.get("/api/nle/projects")
        assert list_resp.status_code == 200, list_resp.text
        seeded_projects = list_resp.json()["projects"]
        assert len(seeded_projects) >= 2, f"Expected >=2 pre-seeded showcase NLE timelines, got {len(seeded_projects)}"

        # 3. 1-Click Import from Flagship Trinity Campaign #1
        temp_nle_ids: list[int] = []
        campaigns = client.get("/api/trinity/campaigns").json().get("campaigns", [])
        if campaigns:
            cid = int(campaigns[0]["id"])
            imp_resp = client.post(
                "/api/nle/import",
                json={"source_type": "trinity_douyin", "source_id": cid, "target": "douyin"},
            )
            assert imp_resp.status_code == 200, imp_resp.text
            imp_proj = imp_resp.json()["project"]
            temp_nle_ids.append(int(imp_proj["id"]))
            imp_tracks = _extract_tracks(imp_proj)
            assert len(imp_tracks) >= 4

        # Create a crisp multi-track project for fast deterministic E2E render & roundtrip
        cr_resp = client.post(
            "/api/nle/projects",
            json={
                "title": "OmniCut E2E 五轨关键帧与调色测试工程",
                "aspect_ratio": "16:9",
            },
        )
        assert cr_resp.status_code == 200, cr_resp.text
        proj = cr_resp.json()["project"]
        pid = int(proj["id"])
        assert pid > 0
        temp_nle_ids.append(pid)

        get_resp = client.get(f"/api/nle/projects/{pid}")
        assert get_resp.status_code == 200
        loaded = get_resp.json()["project"]
        tracks = _extract_tracks(loaded)
        assert len(tracks) >= 4

        # 4. AE Cubic-Bezier & Spring Keyframe Evaluation
        from packages.omnicut_nle.keyframes import compile_ffmpeg_expr, evaluate_property_at

        sample_kfs = [
            {"time": 0.0, "value": 1.0, "easing": "cubic_bezier", "bezier": [0.25, 0.1, 0.25, 1.0]},
            {"time": 2.0, "value": 1.25, "easing": "spring_overshoot"},
            {"time": 4.0, "value": 1.05, "easing": "ease_in_out"},
        ]
        v0 = evaluate_property_at(sample_kfs, 0.0)
        vmid = evaluate_property_at(sample_kfs, 1.0)
        vend = evaluate_property_at(sample_kfs, 4.0)
        assert abs(v0 - 1.0) < 0.05
        assert 1.0 < vmid < 1.35
        assert abs(vend - 1.05) < 0.05
        ff_expr = compile_ffmpeg_expr(sample_kfs, 1.0)
        assert isinstance(ff_expr, str) and len(ff_expr) > 0

        # 5. AI Timeline Copilot Edit (keyframes + transitions + cinema_teal_orange color grade)
        ai_resp = client.post(
            f"/api/nle/projects/{pid}/ai-edit",
            json={
                "prompt": "给所有镜头加上推镜关键帧和溶解转场，切为电影青橙色调",
            },
        )
        assert ai_resp.status_code == 200, ai_resp.text
        assert ai_resp.json()["ok"] is True

        # 5b. PySceneDetect Smart Scene Auto-Cut via /ai-edit operation="auto_scene_cut"
        sc_resp = client.post(
            f"/api/nle/projects/{pid}/ai-edit",
            json={"operation": "auto_scene_cut", "params": {"threshold": 27.0}},
        )
        assert sc_resp.status_code == 200, sc_resp.text
        assert sc_resp.json()["ok"] is True

        # Verify mature OSS Python libraries are genuinely installed and importable
        import moviepy  # noqa: F401
        import opentimelineio as otio
        import pyJianYingDraft  # noqa: F401
        import scenedetect  # noqa: F401

        # Verify PUT timeline update persistence
        refreshed = client.get(f"/api/nle/projects/{pid}").json()["project"]
        tl_obj = parse_json_safe(refreshed.get("timeline") or refreshed.get("timeline_json"), {})
        put_resp = client.put(
            f"/api/nle/projects/{pid}",
            json={"title": "OmniCut E2E 五轨精剪成片", "timeline": tl_obj},
        )
        assert put_resp.status_code == 200, put_resp.text

        # 6a. Multi-Track Master Render via Kdenlive/Shotcut C++ MLT Engine (backend_engine="mlt_melt")
        mlt_resp = client.post(
            f"/api/nle/projects/{pid}/render",
            json={"resolution": "720p", "backend_engine": "mlt_melt"},
        )
        assert mlt_resp.status_code == 200, mlt_resp.text
        mlt_data = mlt_resp.json()
        mlt_ref = str(
            mlt_data.get("video_url")
            or mlt_data.get("render_output_url")
            or mlt_data.get("output_video_url")
            or mlt_data.get("render_output_path")
            or mlt_data.get("video_path")
            or ""
        )
        assert mlt_ref, f"Missing MLT rendered video path/url in {list(mlt_data.keys())}"
        mlt_file = _to_file(mlt_ref)
        mlt_meta = probe_media(mlt_file)
        assert mlt_meta["exists"] and mlt_meta["has_video"]
        assert mlt_meta["video_codec"] == "h264"
        assert mlt_meta["duration_sec"] >= 1.5

        # 6b. Multi-Track Master Render via FFmpeg Keyframe Filtergraph Component (backend_engine="ffmpeg_filtergraph") + HTTP 206 Range check
        ren_resp = client.post(
            f"/api/nle/projects/{pid}/render",
            json={"resolution": "720p", "backend_engine": "ffmpeg_filtergraph"},
        )
        assert ren_resp.status_code == 200, ren_resp.text
        ren_data = ren_resp.json()
        vid_ref = str(
            ren_data.get("video_url")
            or ren_data.get("render_output_url")
            or ren_data.get("output_video_url")
            or ren_data.get("render_output_path")
            or ren_data.get("video_path")
            or ""
        )
        assert vid_ref, f"Missing rendered video path/url in {list(ren_data.keys())}"
        mp4_file = _to_file(vid_ref)
        meta = probe_media(mp4_file)
        assert meta["exists"] and meta["has_video"]
        assert meta["video_codec"] == "h264"
        assert meta["duration_sec"] >= 1.5

        rel_mp4 = str(mp4_file.resolve().relative_to(Path(resolve_storage_path("/media/")).resolve()).as_posix())
        r206 = client.get(f"/media/{rel_mp4}", headers={"Range": "bytes=0-1023"})
        assert r206.status_code == 206 and len(r206.content) == 1024

        # 7. Multi-NLE Professional Interchange Exports (OpenTimelineIO .otio, FCPXML .fcpxml, Kdenlive/Shotcut .mlt, LosslessCut .llc, OpenCut)
        for fmt in ("otio", "fcpxml", "kdenlive_mlt", "losslesscut", "opencut"):
            ix_resp = client.post(
                f"/api/nle/projects/{pid}/export-interchange",
                json={"target_format": fmt},
            )
            assert ix_resp.status_code == 200, f"Interchange {fmt} failed: {ix_resp.text}"
            ix_data = ix_resp.json()
            assert ix_data["ok"] is True
            ix_ref = str(
                ix_data.get("file_path")
                or ix_data.get("export_path")
                or ix_data.get("file_url")
                or ix_data.get("download_url")
                or ix_data.get("url")
                or ""
            )
            assert ix_ref, f"Missing exported file ref for {fmt}: {list(ix_data.keys())}"
            ix_file = _to_file(ix_ref)
            assert ix_file.is_file() and ix_file.stat().st_size > 50, f"Empty/missing {fmt} export at {ix_file}"
            if fmt == "otio":
                parsed_otio = otio.adapters.read_from_file(str(ix_file))
                assert len(parsed_otio.tracks) >= 1
            elif fmt == "fcpxml":
                assert "<fcpxml" in ix_file.read_text(encoding="utf-8").lower()
            elif fmt == "kdenlive_mlt":
                assert "<mlt" in ix_file.read_text(encoding="utf-8").lower()

        # 8. Bidirectional JianYing Pro .zip Export (via pyJianYingDraft) -> Re-Import Roundtrip!
        jy_exp = client.post(f"/api/nle/projects/{pid}/export-jianying")
        assert jy_exp.status_code == 200, jy_exp.text
        jy_data = jy_exp.json()
        zip_ref = str(
            jy_data.get("zip_url")
            or jy_data.get("jianying_zip_url")
            or jy_data.get("zip_path")
            or jy_data.get("jianying_zip_path")
            or ""
        )
        assert zip_ref
        zip_file = _to_file(zip_ref)
        insp = inspect_jianying_zip(zip_file)
        assert insp["valid"] is True

        roundtrip_resp = client.post(
            "/api/nle/import",
            json={
                "source_type": "jianying_zip",
                "zip_path": str(zip_file),
                "title": "剪映草稿双向回导 OmniCut 工程",
            },
        )
        assert roundtrip_resp.status_code == 200, roundtrip_resp.text
        rt_proj = roundtrip_resp.json()["project"]
        assert int(rt_proj["id"]) > 0
        temp_nle_ids.append(int(rt_proj["id"]))
        assert len(_extract_tracks(rt_proj)) >= 3

        # Clean up temporary test project rows so pre-seeded Showcase Timelines #1 (9:16) & #2 (16:9) stay at top of UI
        for tid in temp_nle_ids:
            client.delete(f"/api/nle/projects/{tid}")
