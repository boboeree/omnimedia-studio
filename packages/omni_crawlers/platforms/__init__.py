"""16 real platform trend crawlers for OmniMedia Studio v2."""
from __future__ import annotations

from packages.omni_crawlers.platforms.baidu import BaiduCrawler
from packages.omni_crawlers.platforms.bilibili import BilibiliCrawler
from packages.omni_crawlers.platforms.douyin import DouyinCrawler
from packages.omni_crawlers.platforms.github_trending import GitHubTrendingCrawler
from packages.omni_crawlers.platforms.hackernews import HackerNewsCrawler
from packages.omni_crawlers.platforms.huggingface_papers import HuggingFacePapersCrawler
from packages.omni_crawlers.platforms.ithome import ITHomeCrawler
from packages.omni_crawlers.platforms.juejin import JuejinCrawler
from packages.omni_crawlers.platforms.kr36 import Kr36Crawler
from packages.omni_crawlers.platforms.sspai import SspaiCrawler
from packages.omni_crawlers.platforms.toutiao import ToutiaoCrawler
from packages.omni_crawlers.platforms.v2ex import V2exCrawler
from packages.omni_crawlers.platforms.wechat_article import (
    WechatArticleCrawler,
    scrape_article_url,
)
from packages.omni_crawlers.platforms.weibo import WeiboCrawler
from packages.omni_crawlers.platforms.xiaohongshu import XiaohongshuCrawler
from packages.omni_crawlers.platforms.zhihu import ZhihuCrawler

__all__ = [
    "BaiduCrawler",
    "BilibiliCrawler",
    "DouyinCrawler",
    "GitHubTrendingCrawler",
    "HackerNewsCrawler",
    "HuggingFacePapersCrawler",
    "ITHomeCrawler",
    "JuejinCrawler",
    "Kr36Crawler",
    "SspaiCrawler",
    "ToutiaoCrawler",
    "V2exCrawler",
    "WechatArticleCrawler",
    "WeiboCrawler",
    "XiaohongshuCrawler",
    "ZhihuCrawler",
    "scrape_article_url",
]
