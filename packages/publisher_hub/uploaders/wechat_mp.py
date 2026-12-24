"""Real WeChat MP official API uploader: token -> media/uploadimg -> material/add_material -> draft/add -> optional freepublish/submit."""

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import Any

import httpx

from packages.core.config import BASE_DIR, STORAGE_DIR
from packages.core.database import get_setting

logger = logging.getLogger(__name__)

WECHAT_API_BASE = "https://api.weixin.qq.com/cgi-bin"


class WechatMpUploader:
    """Official WeChat MP API client (zero Playwright required)."""

    platform = "wechat_mp"

    def __init__(self, app_id: str = "", app_secret: str = "") -> None:
        self.app_id = (app_id or get_setting("wechat_app_id", "")).strip()
        self.app_secret = (app_secret or get_setting("wechat_app_secret", "")).strip()
        self._access_token: str = ""

    def is_configured(self) -> bool:
        return bool(self.app_id and self.app_secret)

    def fetch_access_token(self, client: httpx.Client) -> str:
        resp = client.get(
            f"{WECHAT_API_BASE}/token",
            params={
                "grant_type": "client_credential",
                "appid": self.app_id,
                "secret": self.app_secret,
            },
        )
        data = resp.json()
        token = data.get("access_token")
        if not token:
            raise RuntimeError(f"WeChat token error: {data.get('errcode')} {data.get('errmsg')}")
        self._access_token = str(token)
        return self._access_token

    def upload_inline_image(self, client: httpx.Client, image_path: Path) -> str:
        with image_path.open("rb") as fh:
            resp = client.post(
                f"{WECHAT_API_BASE}/media/uploadimg",
                params={"access_token": self._access_token},
                files={"media": (image_path.name, fh, "image/png")},
            )
        data = resp.json()
        url = data.get("url")
        if not url:
            raise RuntimeError(f"media/uploadimg failed: {data}")
        return str(url)

    def _rewrite_inline_local_images(self, client: httpx.Client, html: str) -> tuple[str, int]:
        """Find local /media/... or filesystem image src attributes and upload them via media/uploadimg."""
        uploaded = 0

        def _replace(match: re.Match[str]) -> str:
            nonlocal uploaded
            prefix, src, suffix = match.group(1), match.group(2), match.group(3)
            if src.startswith(("http://", "https://", "data:")):
                return match.group(0)
            local_path: Path | None = None
            if src.startswith("/media/"):
                cand = STORAGE_DIR / src[len("/media/") :]
                if cand.is_file():
                    local_path = cand
            else:
                cand = Path(src)
                if not cand.is_absolute():
                    cand = BASE_DIR / src
                if cand.is_file():
                    local_path = cand
            if not local_path:
                return match.group(0)
            try:
                remote_url = self.upload_inline_image(client, local_path)
                uploaded += 1
                return f"{prefix}{remote_url}{suffix}"
            except Exception as exc:
                logger.warning("WeChat inline image upload failed (%s): %s", local_path, exc)
                return match.group(0)

        rewritten = re.sub(r'(<img\b[^>]*\bsrc=["\'])([^"\']+)(["\'])', _replace, html, flags=re.I)
        return rewritten, uploaded

    def upload_permanent_thumb(self, client: httpx.Client, cover_path: Path) -> str:
        with cover_path.open("rb") as fh:
            resp = client.post(
                f"{WECHAT_API_BASE}/material/add_material",
                params={"access_token": self._access_token, "type": "thumb"},
                files={"media": (cover_path.name, fh, "image/png")},
            )
        data = resp.json()
        media_id = data.get("media_id")
        if not media_id:
            raise RuntimeError(f"material/add_material(thumb) failed: {data}")
        return str(media_id)

    def create_draft(self, client: httpx.Client, payload: dict[str, Any], thumb_media_id: str, html: str) -> str:
        article = {
            "title": str(payload.get("title") or "")[:64],
            "author": str(payload.get("author") or get_setting("persona_name", "声浪观察员"))[:16],
            "digest": str(payload.get("summary") or payload.get("description") or "")[:120],
            "content": html,
            "content_source_url": str(payload.get("source_url") or ""),
            "thumb_media_id": thumb_media_id,
            "need_open_comment": 1,
            "only_fans_can_comment": 0,
        }
        resp = client.post(
            f"{WECHAT_API_BASE}/draft/add",
            params={"access_token": self._access_token},
            json={"articles": [article]},
        )
        data = resp.json()
        draft_media_id = data.get("media_id")
        if not draft_media_id:
            raise RuntimeError(f"draft/add failed: {data}")
        return str(draft_media_id)

    def submit_freepublish(self, client: httpx.Client, draft_media_id: str) -> dict[str, Any]:
        resp = client.post(
            f"{WECHAT_API_BASE}/freepublish/submit",
            params={"access_token": self._access_token},
            json={"media_id": draft_media_id},
        )
        return resp.json()

    def publish_sync(self, payload: dict[str, Any], auto_submit: bool = False) -> dict[str, Any]:
        """Run the full official WeChat MP API flow synchronously."""
        if not self.is_configured():
            return {
                "ok": False,
                "platform": self.platform,
                "configured": False,
                "error": "未配置 wechat_app_id / wechat_app_secret，已转为离线合规 HTML 包导出",
            }
        cover_path = Path(str(payload.get("cover_path") or ""))
        if not cover_path.is_file():
            return {"ok": False, "platform": self.platform, "error": f"缺少 900×383 封面文件: {cover_path}"}

        raw_html = str(payload.get("html") or payload.get("wechat_html") or "")
        try:
            with httpx.Client(timeout=30.0) as client:
                self.fetch_access_token(client)
                html, uploaded_inline_count = self._rewrite_inline_local_images(client, raw_html)
                thumb_id = self.upload_permanent_thumb(client, cover_path)
                draft_id = self.create_draft(client, payload, thumb_id, html)
                result: dict[str, Any] = {
                    "ok": True,
                    "platform": self.platform,
                    "mode": "api_draft",
                    "thumb_media_id": thumb_id,
                    "draft_media_id": draft_id,
                    "inline_images_uploaded": uploaded_inline_count,
                    "message": f"已推送至公众号草稿箱（media_id={draft_id}）",
                }
                if auto_submit:
                    pub_res = self.submit_freepublish(client, draft_id)
                    result["freepublish"] = pub_res
                    if pub_res.get("errcode", 0) == 0:
                        result["mode"] = "api_published"
                        result["publish_id"] = pub_res.get("publish_id", "")
                        result["message"] = "已提交公众号群发审核"
                return result
        except Exception as exc:
            logger.exception("WeChat MP API publish failed")
            return {"ok": False, "platform": self.platform, "error": str(exc)}
