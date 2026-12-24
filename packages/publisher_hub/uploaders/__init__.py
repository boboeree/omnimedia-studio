"""Platform uploaders (Playwright creator studio adapters + WeChat MP official API)."""

from .base import BasePlatformUploader, check_cookie_status, save_cookie_state
from .bilibili import BilibiliUploader, build_biliup_manifest
from .douyin import DouyinUploader
from .wechat_channels import WechatChannelsUploader
from .wechat_mp import WechatMpUploader
from .xiaohongshu import XiaohongshuUploader

UPLOADER_CLASSES = {
    "douyin": DouyinUploader,
    "wechat_channels": WechatChannelsUploader,
    "bilibili": BilibiliUploader,
    "xiaohongshu": XiaohongshuUploader,
    "wechat_mp": WechatMpUploader,
}

__all__ = [
    "BasePlatformUploader",
    "BilibiliUploader",
    "DouyinUploader",
    "UPLOADER_CLASSES",
    "WechatChannelsUploader",
    "WechatMpUploader",
    "XiaohongshuUploader",
    "build_biliup_manifest",
    "check_cookie_status",
    "save_cookie_state",
]
