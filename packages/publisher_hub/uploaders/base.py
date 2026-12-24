"""Playwright uploader base class with storage_state.json cookie loader/validator and audit screenshot hook."""

from __future__ import annotations

import json
import logging
import time
from pathlib import Path
from typing import Any

from packages.core.config import COOKIES_DIR, EXPORTS_DIR
from packages.core.database import get_conn, utc_now

logger = logging.getLogger(__name__)


def cookie_path_for(platform: str) -> Path:
    COOKIES_DIR.mkdir(parents=True, exist_ok=True)
    return COOKIES_DIR / f"{platform}_storage_state.json"


def check_cookie_status(platform: str, custom_path: str | Path | None = None) -> dict[str, Any]:
    """Validate a Playwright storage_state.json cookie file (structure, cookie count, expiry)."""
    path = Path(custom_path) if custom_path else cookie_path_for(platform)
    if not path.is_file():
        return {
            "platform": platform,
            "cookie_path": str(path),
            "exists": False,
            "valid": False,
            "cookie_count": 0,
            "expired_count": 0,
            "reason": "未上传 Cookie storage_state.json 文件",
        }
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {
            "platform": platform,
            "cookie_path": str(path),
            "exists": True,
            "valid": False,
            "cookie_count": 0,
            "expired_count": 0,
            "reason": f"Cookie JSON 解析失败: {exc}",
        }

    if isinstance(data, list):
        cookies = data
    elif isinstance(data, dict):
        cookies = data.get("cookies") if isinstance(data.get("cookies"), list) else []
    else:
        cookies = []

    now_ts = time.time()
    active = 0
    expired = 0
    for c in cookies:
        if not isinstance(c, dict) or not c.get("name"):
            continue
        exp = c.get("expires")
        if exp is None or float(exp) <= 0 or float(exp) > now_ts:
            active += 1
        else:
            expired += 1

    valid = active > 0
    return {
        "platform": platform,
        "cookie_path": str(path),
        "exists": True,
        "valid": valid,
        "cookie_count": active,
        "expired_count": expired,
        "reason": f"有效 Cookie {active} 条" + (f"（已过期 {expired} 条）" if expired else "") if valid else "无有效未过期 Cookie",
    }


def save_cookie_state(platform: str, state_json: str | dict[str, Any] | list[Any]) -> dict[str, Any]:
    """Persist Playwright storage_state.json and sync validity into publish_accounts."""
    path = cookie_path_for(platform)
    if isinstance(state_json, str):
        parsed = json.loads(state_json)
    else:
        parsed = state_json
    if isinstance(parsed, list):
        normalized = {"cookies": parsed, "origins": []}
    elif isinstance(parsed, dict):
        normalized = parsed
    else:
        raise ValueError("Invalid cookie storage_state format")

    path.write_text(json.dumps(normalized, ensure_ascii=False, indent=2), encoding="utf-8")
    status = check_cookie_status(platform, path)
    now = utc_now()
    try:
        with get_conn() as conn:
            conn.execute(
                """
                UPDATE publish_accounts
                SET cookie_path = ?, cookie_valid = ?, last_checked_at = ?,
                    status = ?, updated_at = ?
                WHERE platform = ?
                """,
                (
                    str(path),
                    1 if status["valid"] else 0,
                    now,
                    "ready" if status["valid"] else "invalid_cookie",
                    now,
                    platform,
                ),
            )
            conn.commit()
    except Exception as exc:
        logger.debug("publish_accounts update skipped: %s", exc)
    return status


class BasePlatformUploader:
    """Async Playwright context manager & shared helpers modeled after social-auto-upload."""

    platform: str = "base"
    creator_url: str = ""
    upload_url: str = ""

    def __init__(
        self,
        cookie_path: str | Path | None = None,
        headless: bool = True,
        screenshot_dir: str | Path | None = None,
    ) -> None:
        self.cookie_path = Path(cookie_path) if cookie_path else cookie_path_for(self.platform)
        self.headless = headless
        self.screenshot_dir = Path(screenshot_dir) if screenshot_dir else (EXPORTS_DIR / "audit_screenshots")
        self._playwright = None
        self._browser = None
        self._context = None
        self.page = None

    def validate_cookie(self) -> dict[str, Any]:
        return check_cookie_status(self.platform, self.cookie_path)

    async def __aenter__(self) -> "BasePlatformUploader":
        cookie_status = self.validate_cookie()
        if not cookie_status["valid"]:
            raise RuntimeError(f"[{self.platform}] {cookie_status['reason']}")

        from playwright.async_api import async_playwright  # type: ignore

        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(
            headless=self.headless,
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--disable-dev-shm-usage",
            ],
        )
        self._context = await self._browser.new_context(
            storage_state=str(self.cookie_path),
            viewport={"width": 1366, "height": 860},
            locale="zh-CN",
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
            ),
        )
        # Lightweight webdriver fingerprint mitigation
        await self._context.add_init_script(
            "Object.defineProperty(navigator, 'webdriver', {get: () => undefined});"
        )
        self.page = await self._context.new_page()
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        try:
            if self._context is not None:
                await self._context.close()
        finally:
            try:
                if self._browser is not None:
                    await self._browser.close()
            finally:
                if self._playwright is not None:
                    await self._playwright.stop()

    async def _save_audit_screenshot(self, label: str = "step") -> str:
        """Capture an audit screenshot of the current Playwright page state."""
        if self.page is None:
            return ""
        self.screenshot_dir.mkdir(parents=True, exist_ok=True)
        out = self.screenshot_dir / f"{self.platform}_{label}_{int(time.time())}.png"
        try:
            await self.page.screenshot(path=str(out), full_page=False)
            return str(out)
        except Exception as exc:
            logger.debug("Screenshot capture failed (%s): %s", self.platform, exc)
            return ""

    async def _is_login_required(self) -> bool:
        if self.page is None:
            return True
        url = (self.page.url or "").lower()
        return any(tok in url for tok in ("login", "passport", "signin", "auth"))

    async def upload(self, payload: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
        raise NotImplementedError
