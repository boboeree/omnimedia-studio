"""Bilibili uploader targeting member.bilibili.com plus biliup-compatible metadata schema builder."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from .base import BasePlatformUploader

logger = logging.getLogger(__name__)


def build_biliup_manifest(payload: dict[str, Any]) -> dict[str, Any]:
    """Generate a biliup-compatible JSON metadata schema for CLI batch uploaders."""
    tags = [str(t).strip().lstrip("#") for t in (payload.get("tags") or payload.get("hashtags") or []) if str(t).strip()][:10]
    if not tags:
        tags = ["AI", "科技", "教程"]
    return {
        "video": str(payload.get("video_path") or ""),
        "cover": str(payload.get("cover_path") or ""),
        "copyright": int(payload.get("copyright", 1)),  # 1=自制, 2=转载
        "title": str(payload.get("title") or "")[:80],
        "desc": str(payload.get("description") or "")[:2000],
        "tid": int(payload.get("tid") or 231),
        "tag": ",".join(tags),
        "dynamic": str(payload.get("dynamic") or payload.get("title") or "")[:200],
        "open_elec": 0,
        "up_close_danmaku": False,
        "up_close_reply": False,
        "chapters": payload.get("chapters") or [],
    }


class BilibiliUploader(BasePlatformUploader):
    """Playwright uploader targeting member.bilibili.com/platform/upload/video/frame."""

    platform = "bilibili"
    creator_url = "https://member.bilibili.com/platform/home"
    upload_url = "https://member.bilibili.com/platform/upload/video/frame"

    async def upload(self, payload: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
        video_path = str(payload.get("video_path") or "").strip()
        cover_path = str(payload.get("cover_path") or "").strip()
        manifest = build_biliup_manifest(payload)

        if not video_path or not Path(video_path).is_file():
            return {"ok": False, "platform": self.platform, "error": f"视频文件不存在: {video_path}"}

        page = self.page
        if page is None:
            return {"ok": False, "platform": self.platform, "error": "Playwright page 未初始化"}

        await page.goto(self.upload_url, wait_until="domcontentloaded", timeout=35000)
        await page.wait_for_timeout(1800)
        if await self._is_login_required():
            shot = await self._save_audit_screenshot("login_required")
            return {"ok": False, "platform": self.platform, "error": "B站登录态失效，请重新导入 Cookie", "screenshot_path": shot}

        # Step 1: Attach 16:9 MP4
        file_input = page.locator("input[type='file'][accept*='mp4'], input[type='file']").first
        await file_input.set_input_files(video_path)
        await page.wait_for_timeout(2500)

        # Step 2: Fill title
        title_input = page.locator("input[placeholder*='请输入稿件标题'], input.input-val").first
        if await title_input.count() > 0:
            await title_input.fill(manifest["title"])

        # Step 3: Fill description containing 00:00 chapters
        desc_box = page.locator("div.ql-editor[contenteditable='true'], textarea[placeholder*='简介']").first
        if await desc_box.count() > 0:
            await desc_box.click()
            await page.keyboard.type(manifest["desc"][:800], delay=8)

        # Step 4: Enter tags (3-10 tags)
        tag_input = page.locator("input[placeholder*='按回车键Enter创建标签']").first
        if await tag_input.count() > 0:
            for tag in manifest["tag"].split(",")[:10]:
                t = tag.strip()
                if not t:
                    continue
                await tag_input.fill(t)
                await page.keyboard.press("Enter")
                await page.wait_for_timeout(180)

        # Optional 16:9 cover upload
        if cover_path and Path(cover_path).is_file():
            cov_input = page.locator("input[type='file'][accept*='image']").first
            if await cov_input.count() > 0:
                try:
                    await cov_input.set_input_files(cover_path)
                except Exception as exc:
                    logger.debug("Bilibili cover attach skipped: %s", exc)

        shot = await self._save_audit_screenshot("ready_to_publish")
        if dry_run:
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "dry_run",
                "biliup_manifest": manifest,
                "message": f"已完成B站稿件预填（TID={manifest['tid']}）",
                "screenshot_path": shot,
            }

        submit_btn = page.locator("span.submit-add, button:has-text('立即投稿')").first
        if await submit_btn.count() > 0:
            await submit_btn.click()
            await page.wait_for_timeout(3000)
            after_shot = await self._save_audit_screenshot("published")
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "live",
                "remote_url": page.url,
                "biliup_manifest": manifest,
                "screenshot_path": after_shot,
                "message": "已提交B站投稿请求",
            }
        return {"ok": False, "platform": self.platform, "error": "未定位到B站立即投稿按钮", "screenshot_path": shot}
