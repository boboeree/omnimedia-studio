"""WeChat Channels (视频号) uploader enforcing strict 6-16 char short title without forbidden punctuation."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from ..compliance.autofixer import fix_wechat_channels_short_title
from .base import BasePlatformUploader

logger = logging.getLogger(__name__)


class WechatChannelsUploader(BasePlatformUploader):
    """Playwright uploader targeting channels.weixin.qq.com."""

    platform = "wechat_channels"
    creator_url = "https://channels.weixin.qq.com/platform"
    upload_url = "https://channels.weixin.qq.com/platform/post/create"

    async def upload(self, payload: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
        video_path = str(payload.get("video_path") or "").strip()
        short_title = fix_wechat_channels_short_title(
            str(payload.get("short_title") or payload.get("title") or "AI实战深度解析")
        )
        desc = str(payload.get("description") or payload.get("title") or "").strip()
        tags = [str(t).strip().lstrip("#") for t in (payload.get("hashtags") or payload.get("tags") or []) if str(t).strip()][:6]

        if not video_path or not Path(video_path).is_file():
            return {"ok": False, "platform": self.platform, "error": f"视频文件不存在: {video_path}"}

        page = self.page
        if page is None:
            return {"ok": False, "platform": self.platform, "error": "Playwright page 未初始化"}

        await page.goto(self.upload_url, wait_until="domcontentloaded", timeout=35000)
        await page.wait_for_timeout(1800)
        if await self._is_login_required():
            shot = await self._save_audit_screenshot("login_required")
            return {"ok": False, "platform": self.platform, "error": "视频号登录态失效，请重新导入 Cookie", "screenshot_path": shot}

        # Step 1: Upload video (WeChat Channels uses shadow/iframe or standard input[type=file]).
        file_input = page.locator("input[type='file'][accept*='video'], input[type='file']").first
        await file_input.set_input_files(video_path)
        await page.wait_for_timeout(2500)

        # Step 2: Fill description + #topics
        desc_editor = page.locator("div.input-editor[contenteditable='true'], div[contenteditable='true']").first
        if await desc_editor.count() > 0:
            await desc_editor.click()
            body = desc
            if tags:
                body = f"{body}\n" + " ".join(f"#{t}" for t in tags)
            await page.keyboard.type(body[:400], delay=12)

        # Step 3: Fill strict 6-16 char short title without forbidden punctuation
        short_input = page.locator("input[placeholder*='概括视频主要内容'], input[placeholder*='短标题']").first
        if await short_input.count() > 0:
            await short_input.fill(short_title)

        shot = await self._save_audit_screenshot("ready_to_publish")
        if dry_run:
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "dry_run",
                "short_title": short_title,
                "message": f"已完成视频号预填（短标题：{short_title}）",
                "screenshot_path": shot,
            }

        pub_btn = page.get_by_role("button", name="发表", exact=True)
        if await pub_btn.count() > 0:
            await pub_btn.first.click()
            await page.wait_for_timeout(3000)
            after_shot = await self._save_audit_screenshot("published")
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "live",
                "short_title": short_title,
                "remote_url": page.url,
                "screenshot_path": after_shot,
                "message": "已提交视频号发表请求",
            }
        return {"ok": False, "platform": self.platform, "error": "未定位到视频号发表按钮", "screenshot_path": shot}
