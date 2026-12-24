"""Parser for messy Chinese copy-paste share texts across short-video/social apps."""
from __future__ import annotations

import re
from typing import Dict

_BV_RE = re.compile(r"(BV[0-9A-Za-z]{10})")
_AV_RE = re.compile(r"(?:^|[^a-zA-Z])(av\d{4,12})(?:[^0-9]|$)", re.I)
_URL_RE = re.compile(r"https?://[^\s\u4e00-\u9fff，。！？；：、“”‘’（）【】《》\"'<>]+")
_XHS_ID_RE = re.compile(r"/(?:explore|discovery/item|notes)/([0-9a-fA-F]{16,32})")
_DY_ID_RE = re.compile(r"/(?:video|note|share/video)/(\d{15,22})")


def parse_share_text(raw_text: str) -> Dict[str, str]:
    """Extract normalized platform, URL, and platform-specific ID from share copy."""
    text = (raw_text or "").strip()
    if not text:
        return {"platform": "unknown", "url": "", "bvid": "", "item_id": "", "raw_text": ""}

    # Direct Bilibili BV code anywhere in text
    bv_match = _BV_RE.search(text)
    if bv_match:
        bvid = bv_match.group(1)
        return {
            "platform": "bilibili",
            "url": f"https://www.bilibili.com/video/{bvid}",
            "bvid": bvid,
            "item_id": bvid,
            "raw_text": text[:200],
        }

    url_match = _URL_RE.search(text)
    if url_match:
        url = url_match.group(0).rstrip(".,;)]}")
        low = url.lower()
        if any(d in low for d in ("douyin.com", "iesdouyin.com", "v.douyin.com")):
            dm = _DY_ID_RE.search(url)
            return {
                "platform": "douyin",
                "url": url,
                "bvid": "",
                "item_id": dm.group(1) if dm else "",
                "raw_text": text[:200],
            }
        if any(d in low for d in ("bilibili.com", "b23.tv")):
            return {
                "platform": "bilibili",
                "url": url,
                "bvid": "",
                "item_id": "",
                "raw_text": text[:200],
            }
        if any(d in low for d in ("xiaohongshu.com", "xhslink.com")):
            xm = _XHS_ID_RE.search(url)
            return {
                "platform": "xiaohongshu",
                "url": url,
                "bvid": "",
                "item_id": xm.group(1) if xm else "",
                "raw_text": text[:200],
            }
        if "tiktok.com" in low:
            return {"platform": "tiktok", "url": url, "bvid": "", "item_id": "", "raw_text": text[:200]}
        if "mp.weixin.qq.com" in low:
            return {"platform": "wechat_mp", "url": url, "bvid": "", "item_id": "", "raw_text": text[:200]}
        if any(d in low for d in ("youtube.com", "youtu.be")):
            return {"platform": "youtube", "url": url, "bvid": "", "item_id": "", "raw_text": text[:200]}
        return {"platform": "generic", "url": url, "bvid": "", "item_id": "", "raw_text": text[:200]}

    av_match = _AV_RE.search(text)
    if av_match:
        aid = av_match.group(1).lower()
        return {
            "platform": "bilibili",
            "url": f"https://www.bilibili.com/video/{aid}",
            "bvid": "",
            "item_id": aid,
            "raw_text": text[:200],
        }

    return {"platform": "unknown", "url": "", "bvid": "", "item_id": "", "raw_text": text[:200]}
