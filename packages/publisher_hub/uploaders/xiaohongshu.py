"""Xiaohongshu Creator Studio uploader supporting BOTH video and multi-image 3:4 notes."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from .base import BasePlatformUploader

logger = logging.getLogger(__name__)


class XiaohongshuUploader(BasePlatformUploader):
    """Playwright uploader targeting creator.xiaohongshu.com."""

    platform = "xiaohongshu"
    creator_url = "https://creator.xiaohongshu.com/"
    upload_url = "https://creator.xiaohongshu.com/publish/publish"

    async def upload(self, payload: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
        cards = [str(p) for p in (payload.get("cards") or payload.get("card_paths") or []) if p and Path(str(p)).is_file()]
        video_path = str(payload.get("video_path") or "").strip()
        note_mode = "images" if cards else "video"
        if note_mode == "video" and (not video_path or not Path(video_path).is_file()):
            return {"ok": False, "platform": self.platform, "error": "缺少小红书 3:4 图文卡片或视频文件"}

        title = str(payload.get("title") or "").strip()[:20]
        desc = str(payload.get("description") or payload.get("summary") or title).strip()
        tags = [str(t).strip().lstrip("#") for t in (payload.get("hashtags") or payload.get("tags") or []) if str(t).strip()][:10]

        page = self.page
        if page is None:
            return {"ok": False, "platform": self.platform, "error": "Playwright page 未初始化"}

        target_url = f"{self.upload_url}?target={'image' if note_mode == 'images' else 'video'}"
        await page.goto(target_url, wait_until="domcontentloaded", timeout=35000)
        await page.wait_for_timeout(1800)
        if await self._is_login_required():
            shot = await self._save_audit_screenshot("login_required")
            return {"ok": False, "platform": self.platform, "error": "小红书登录态失效，请重新导入 Cookie", "screenshot_path": shot}

        if note_mode == "images":
            # Switch tab via JS text click fallback (as in social-auto-upload).
            try:
                await page.evaluate(
                    """() => {
                        const nodes = [...document.querySelectorAll('span,div')].filter(
                            e => e.children.length === 0 && (e.textContent || '').trim() === '上传图文'
                        );
                        if (nodes.length) nodes[nodes.length - 1].click();
                    }"""
                )
                await page.wait_for_timeout(600)
            except Exception as exc:
                logger.debug("XHS tab switch skipped: %s", exc)
            file_input = page.locator("input[type='file']").first
            await file_input.set_input_files(cards[:18])
        else:
            file_input = page.locator("input[type='file']").first
            await file_input.set_input_files(video_path)

        await page.wait_for_timeout(2500)

        # Fill <=20 char title
        title_box = page.locator("input[placeholder*='填写标题'], input.d-text").first
        if await title_box.count() > 0:
            await title_box.fill(title)

        # Fill note body & hashtags
        body_box = page.locator("div.ql-editor[contenteditable='true'], div[contenteditable='true']").first
        if await body_box.count() > 0:
            await body_box.click()
            body = desc
            if tags:
                body = f"{body}\n" + " ".join(f"#{t}" for t in tags)
            await page.keyboard.type(body[:800], delay=10)

        shot = await self._save_audit_screenshot(f"{note_mode}_ready")
        if dry_run:
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "dry_run",
                "note_mode": note_mode,
                "card_count": len(cards),
                "message": f"已完成小红书{'图文卡片' if note_mode == 'images' else '视频'}预填",
                "screenshot_path": shot,
            }

        pub_btn = page.get_by_role("button", name="发布", exact=True)
        if await pub_btn.count() > 0:
            await pub_btn.first.click()
            await page.wait_for_timeout(3000)
            after_shot = await self._save_audit_screenshot("published")
            return {
                "ok": True,
                "platform": self.platform,
                "mode": "live",
                "note_mode": note_mode,
                "remote_url": page.url,
                "screenshot_path": after_shot,
                "message": "已提交小红书发布请求",
            }
        return {"ok": False, "platform": self.platform, "error": "未定位到小红书发布按钮", "screenshot_path": shot}
