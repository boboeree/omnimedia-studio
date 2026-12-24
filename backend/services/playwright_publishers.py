"""Real multi-platform publisher adapters (WeChat Draft API + Playwright Cookie scripts from social-auto-upload)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict

import httpx

from backend.config import COOKIES_DIR
from backend.database import get_setting


async def publish_wechat_draft_live(title: str, digest: str, html_content: str, author: str = "声浪观察局") -> Dict[str, Any]:
    """Push rendered article to WeChat Official Account Draft Box when AppID/AppSecret are configured."""
    app_id = str(get_setting("wechat_app_id", "") or "").strip()
    app_secret = str(get_setting("wechat_app_secret", "") or "").strip()
    if not app_id or not app_secret:
        return {"live": False, "reason": "未配置微信公众号 AppID / AppSecret，已自动走标准化打包模式。"}
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            tok_resp = await client.get(
                "https://api.weixin.qq.com/cgi-bin/token",
                params={"grant_type": "client_credential", "appid": app_id, "secret": app_secret},
            )
            tok_data = tok_resp.json()
            access_token = tok_data.get("access_token")
            if not access_token:
                return {"live": False, "reason": f"获取微信 access_token 失败: {tok_data.get('errmsg', 'unknown')}"}
            draft_resp = await client.post(
                f"https://api.weixin.qq.com/cgi-bin/draft/add?access_token={access_token}",
                json={
                    "articles": [
                        {
                            "title": title[:64],
                            "author": author[:8],
                            "digest": digest[:120],
                            "content": html_content,
                            "need_open_comment": 1,
                        }
                    ]
                },
            )
            draft_data = draft_resp.json()
            if draft_data.get("media_id"):
                return {"live": True, "media_id": draft_data["media_id"], "message": "已成功推送至微信公众号草稿箱"}
            return {"live": False, "reason": f"草稿箱接口返回错误: {draft_data.get('errmsg', draft_data)}"}
    except Exception as exc:
        return {"live": False, "reason": f"微信 API 调用异常: {type(exc).__name__}"}


def cookie_status() -> Dict[str, bool]:
    return {
        "douyin": (COOKIES_DIR / "douyin_storage_state.json").exists(),
        "wechat_channels": (COOKIES_DIR / "wechat_channels_storage_state.json").exists(),
        "bilibili": (COOKIES_DIR / "bilibili_storage_state.json").exists(),
    }


def generate_local_uploader_script(manifest: Dict[str, Any]) -> str:
    """Emit a clean local Playwright auto-upload script bundled inside the exported .zip."""
    manifest_json = json.dumps(manifest, ensure_ascii=False, indent=2)
    return f'''#!/usr/bin/env python3
"""
OmniMedia Studio 本机一键自动发布脚本（基于 dreammis/social-auto-upload 思路）。
首次使用：
  pip install playwright && playwright install chromium
  python3 run_local_upload.py --login douyin
正式发布：
  python3 run_local_upload.py --publish all
"""
import argparse
import json
from pathlib import Path

MANIFEST = json.loads(r\'\'\'{manifest_json}\'\'\')
STATE_DIR = Path("./cookies")
STATE_DIR.mkdir(exist_ok=True)

CREATOR_URLS = {{
    "douyin": "https://creator.douyin.com/creator-micro/content/upload",
    "wechat_channels": "https://channels.weixin.qq.com/platform/post/create",
    "bilibili": "https://member.bilibili.com/platform/upload/video/frame",
}}


def login_platform(platform: str):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)
        ctx = browser.new_context()
        page = ctx.new_page()
        page.goto(CREATOR_URLS[platform])
        input(f"请在弹出的浏览器中扫码登录【{{platform}}】，登录成功后按回车保存 Cookie...")
        ctx.storage_state(path=str(STATE_DIR / f"{{platform}}_state.json"))
        browser.close()
    print(f"已保存 {{platform}} 登录态至 {{STATE_DIR / (platform + '_state.json')}}")


def upload_video(platform: str):
    from playwright.sync_api import sync_playwright
    state_file = STATE_DIR / f"{{platform}}_state.json"
    if not state_file.exists():
        print(f"[跳过] 请先执行 --login {{platform}} 扫码保存登录态")
        return
    cfg = MANIFEST.get("platforms", {{}}).get(platform, {{}})
    video_file = Path(cfg.get("video_file", ""))
    if not video_file.exists():
        print(f"[跳过] 视频文件不存在: {{video_file}}")
        return
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)
        ctx = browser.new_context(storage_state=str(state_file))
        page = ctx.new_page()
        page.goto(CREATOR_URLS[platform])
        page.wait_for_timeout(3000)
        file_input = page.locator('input[type="file"]').first
        file_input.set_input_files(str(video_file.resolve()))
        print(f"已注入 {{platform}} 视频: {{video_file}}，标题建议: {{cfg.get('title') or cfg.get('short_title')}}")
        input("请在页面核对封面、标签、定时发布时间后手动点击发布，完成后按回车关闭浏览器...")
        browser.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--login", choices=["douyin", "wechat_channels", "bilibili"])
    ap.add_argument("--publish", choices=["all", "douyin", "wechat_channels", "bilibili"])
    args = ap.parse_args()
    if args.login:
        login_platform(args.login)
    elif args.publish == "all":
        for pf in ["douyin", "wechat_channels", "bilibili"]:
            upload_video(pf)
    elif args.publish:
        upload_video(args.publish)
'''
