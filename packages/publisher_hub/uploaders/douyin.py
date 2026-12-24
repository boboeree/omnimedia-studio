"""Douyin Creator Studio uploader modeled after social-auto-upload."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from .base import BasePlatformUploader

logger = logging.getLogger(__name__)


class DouyinUploader(BasePlatformUploader):
    """Playwright uploader targeting creator.douyin.com."""

    platform = "douyin"
    creator_url = "https://creator.douyin.com/"
    upload_url = "https://creator.douyin.com/creator-micro/content/upload"

    async def upload(self, payload: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
        video_path = str(payload.get("video_path") or "").strip()
        title = str(payload.get("title") or "").strip()[:30]
        tags = [str(t).strip().lstrip("#") for t in (payload.get("hashtags") or payload.get("tags") or []) if str(t).strip()][:5]
        desc = str(payload.get("description") or title).strip()
        cover_path = str(payload.get("cover_path") or "").strip()

        if not video_path or not Path(video_path).is_file():
            return {"ok": False, "platform": self.platform, "error": f"视频文件不存在: {video_path}"}

        page = self.page
        if page is None:
            return {"ok": False, "platform": self.platform, "error": "Playwright page 未初始化"}

        await page.goto(self.upload_url, wait_until="domcontentloaded", timeout=35000)
        await page.wait_for_timeout(1500)
        if await self._is_login_required():
            shot = await self._save_audit_screenshot("login_required")
            return {"ok": False, "platform": self.platform, "error": "抖音登录态已失效，请重新导入 Cookie", "screenshot_path": shot}

        # Step 1: Upload video file input
        file_input = page.locator("input[type='file'][accept*='video'], input[type='file']").first
        await file_input.set_input_files(video_path)
        await page.wait_for_timeout(2500)

        # Step 2: Fill title & hashtags into editor
        title_box = page.locator("input[placeholder*='填写作品标题'], input[placeholder*='标题']").first
        if await title_box.count() > 0:
            await title_box.fill(title)

        editor = page.locator("div.zone-container[contenteditable='true'], div[contenteditable='true']").first
        if await editor.count() > 0:
            await editor.click()
            body = desc
            if tags:
                body = f"{body} " + " ".join(f"#{t}" for t in tags)
            await page.keyboard.type(body[:400], delay=12)

        # Step 3: Optional custom vertical cover
        if cover_path and Path(cover_path).is_file():
            cov_btn = page.locator("div:has-text('选择封面'), button:has-text('选择封面')").first
            if await cov_btn.count() > 0:
                try:
                    await cov_btn.click(timeout=3000)
                    cov_input = page.locator("input[type='file'][accept*='image']").first
                    if await cov_input.count() > 0:
                        await cov_input.set_input_files(cover_path)
                except Exception as exc:
                    logger.debug("Douyin cover attach skipped: %s", exc)

        shot = await self._save_audit_screenshot("ready_to_publish")
        if dry_run:
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "dry_run",
                "message": "已完成抖音视频与标题/标签预填，未触发最终发布按钮",
                "screenshot_path": shot,
            }

        publish_btn = page.get_by_role("button", name="发布", exact=True)
        if await publish_btn.count() > 0:
            await publish_btn.first.click()
            await page.wait_for_timeout(3000)
            after_shot = await self._save_audit_screenshot("published")
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "live",
                "remote_url": page.url,
                "screenshot_path": after_shot,
                "message": "已提交抖音发布请求",
            }
        return {"ok": False, "platform": self.platform, "error": "未定位到抖音发布按钮", "screenshot_path": shot}
