"""Central configuration, font resolution, AIHOT taxonomy, and platform compliance specs."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, List

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
STORAGE_DIR = BASE_DIR / "storage"
ASSETS_DIR = STORAGE_DIR / "assets"
RENDERS_DIR = STORAGE_DIR / "renders"
EXPORTS_DIR = STORAGE_DIR / "exports"
COOKIES_DIR = STORAGE_DIR / "cookies"
COVERS_DIR = STORAGE_DIR / "covers"
FRONTEND_DIR = BASE_DIR / "frontend"

DB_PATH = DATA_DIR / "omnimedia.db"

for _d in (DATA_DIR, ASSETS_DIR, RENDERS_DIR, EXPORTS_DIR, COOKIES_DIR, COVERS_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def resolve_cjk_font(prefer_serif: bool = False) -> str:
    """Locate an installed Chinese-capable TrueType/OpenType font on Linux/macOS/Windows."""
    sans_candidates = [
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
        "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "C:/Windows/Fonts/msyhbd.ttc",
        "C:/Windows/Fonts/msyh.ttc",
    ]
    serif_candidates = [
        "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
        "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
        *sans_candidates,
    ]
    candidates = serif_candidates if prefer_serif else sans_candidates
    for path in candidates:
        if os.path.exists(path):
            return path
    return ""


# ── AIHOT (inspired by KKKKhazix/AIHOT) Grading & Taxonomy ─────────────────────

AIHOT_THRESHOLDS: Dict[str, int] = {
    "T1": 60,     # Official first-party releases (OpenAI, DeepMind, Hugging Face, arXiv, etc.)
    "T1_5": 65,   # Verified research labs & major OSS orgs
    "T2": 76,     # Media, newsletters, and individual researchers
}

AIHOT_CATEGORIES: List[Dict[str, str]] = [
    {"key": "ai-models", "label": "模型", "section": "模型发布 / 更新"},
    {"key": "ai-products", "label": "产品", "section": "产品发布 / 更新"},
    {"key": "paper", "label": "论文", "section": "论文研究"},
    {"key": "industry", "label": "行业", "section": "行业动态"},
    {"key": "tip", "label": "教程", "section": "技巧与实践"},
    {"key": "opinion", "label": "观点", "section": "深度观点"},
]

# Anti-hallucination entity dictionary: only attach if actually present in source text.
AIHOT_ENTITIES: Dict[str, Dict[str, object]] = {
    "openai": {"name": "OpenAI", "aliases": ["openai", "chatgpt", "sora", "codex", "gpt-"]},
    "anthropic": {"name": "Anthropic", "aliases": ["anthropic", "claude"]},
    "google": {"name": "Google / DeepMind", "aliases": ["google", "deepmind", "gemini", "gemma", "谷歌"]},
    "deepseek": {"name": "DeepSeek", "aliases": ["deepseek", "深度求索"]},
    "qwen": {"name": "千问 Qwen", "aliases": ["qwen", "tongyi", "通义", "alibaba"]},
    "kimi": {"name": "Kimi", "aliases": ["kimi", "moonshot", "月之暗面"]},
    "minimax": {"name": "MiniMax", "aliases": ["minimax", "hailuo", "海螺"]},
    "zhipu": {"name": "智谱 GLM", "aliases": ["zhipu", "glm-", "智谱", "chatglm"]},
    "xai": {"name": "xAI", "aliases": ["xai", "grok"]},
    "meta": {"name": "Meta", "aliases": ["meta ", "llama", "fair "]},
    "microsoft": {"name": "Microsoft", "aliases": ["microsoft", "copilot", "azure ai", "微软"]},
    "nvidia": {"name": "NVIDIA", "aliases": ["nvidia", "cuda", "blackwell", "英伟达"]},
    "hugging-face": {"name": "Hugging Face", "aliases": ["hugging face", "huggingface", "transformers", "diffusers"]},
    "github": {"name": "GitHub", "aliases": ["github", "copilot workspace"]},
    "cursor": {"name": "Cursor", "aliases": ["cursor", "anysphere"]},
    "openrouter": {"name": "OpenRouter", "aliases": ["openrouter"]},
    "arxiv": {"name": "arXiv", "aliases": ["arxiv"]},
}

AIHOT_SEED_SOURCES: List[Dict[str, object]] = [
    {
        "id": "rss-openai-news",
        "name": "OpenAI News",
        "kind": "rss",
        "feed_url": "https://openai.com/news/rss.xml",
        "tier": "T1",
        "first_party": 1,
        "enabled": 1,
    },
    {
        "id": "rss-google-deepmind",
        "name": "Google DeepMind",
        "kind": "rss",
        "feed_url": "https://deepmind.google/blog/rss.xml",
        "tier": "T1",
        "first_party": 1,
        "enabled": 1,
    },
    {
        "id": "rss-hugging-face",
        "name": "Hugging Face Blog",
        "kind": "rss",
        "feed_url": "https://huggingface.co/blog/feed.xml",
        "tier": "T1",
        "first_party": 1,
        "enabled": 1,
    },
    {
        "id": "rss-github-ai",
        "name": "GitHub Blog · AI & ML",
        "kind": "rss",
        "feed_url": "https://github.blog/ai-and-ml/feed/",
        "tier": "T1",
        "first_party": 1,
        "enabled": 1,
    },
    {
        "id": "atom-arxiv-ai",
        "name": "arXiv cs.AI",
        "kind": "atom",
        "feed_url": "http://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=submittedDate&sortOrder=descending&max_results=8",
        "tier": "T1",
        "first_party": 1,
        "enabled": 1,
    },
    {
        "id": "atom-simon-willison",
        "name": "Simon Willison",
        "kind": "atom",
        "feed_url": "https://simonwillison.net/atom/everything/",
        "tier": "T2",
        "first_party": 0,
        "enabled": 1,
    },
    {
        "id": "json-hn-ai",
        "name": "Hacker News · AI",
        "kind": "json",
        "feed_url": "https://hn.algolia.com/api/v1/search_by_date?query=AI+LLM+Agent&tags=story&hitsPerPage=10",
        "tier": "T2",
        "first_party": 0,
        "enabled": 1,
    },
    {
        "id": "rss-google-research",
        "name": "Google Research",
        "kind": "rss",
        "feed_url": "https://research.google/blog/rss/",
        "tier": "T1",
        "first_party": 1,
        "enabled": 0,
    },
    {
        "id": "rss-latent-space",
        "name": "Latent Space",
        "kind": "rss",
        "feed_url": "https://www.latent.space/feed",
        "tier": "T2",
        "first_party": 0,
        "enabled": 0,
    },
    {
        "id": "rss-import-ai",
        "name": "Import AI",
        "kind": "rss",
        "feed_url": "https://importai.substack.com/feed",
        "tier": "T2",
        "first_party": 0,
        "enabled": 0,
    },
]


# ── Anti-AI-Slop Rules (inspired by KKKKhazix/khazix-skills `khazix-writer`) ───

CLICHE_PHRASES: Dict[str, str] = {
    "在当今AI快速发展的时代": "最近这半年",
    "在当今时代": "眼下",
    "赋能": "帮上忙",
    "抓手": "切入点",
    "闭环": "完整流程",
    "说白了": "直白讲",
    "本质上": "拆开看",
    "换句话说": "再具体点",
    "毫无疑问": "从数据看",
    "不可否认": "客观来讲",
    "首先，": "第一件事，",
    "其次，": "第二件事，",
    "综上所述": "拉回到现实决策",
    "总而言之": "最后留个判断",
    "随着科技的不断进步": "随着工具成本降下来",
}

# ── Advertising Law & Platform Prohibited Extreme Words ────────────────────────

FORBIDDEN_WORDS: Dict[str, str] = {
    "国家级": "高标准",
    "世界级": "行业领先",
    "全网第一": "业内少见",
    "史上最强": "目前表现突出",
    "绝对包过": "显著提升通过率",
    "100%稳赚": "提升确定性",
    "稳赚不赔": "降低试错风险",
    "永久免费": "目前免费开放",
    "彻底颠覆": "深刻改变",
    "全网唯一": "少见",
    "最顶级": "高水准",
    "无敌": "竞争力强",
}


# ── Four-Platform Publishing Specifications ────────────────────────────────────

PLATFORM_SPECS: Dict[str, Dict[str, object]] = {
    "wechat_mp": {
        "name": "微信公众号",
        "title_max": 64,
        "digest_max": 120,
        "cover_ratio": "2.35:1",
        "cover_size": (900, 383),
        "content_type": "article",
        "requires_inline_css": True,
    },
    "douyin": {
        "name": "抖音",
        "title_max": 55,
        "desc_max": 1000,
        "min_tags": 3,
        "max_tags": 5,
        "aspect_ratio": "9:16",
        "video_size": (720, 1280),
        "cover_size": (720, 1280),
        "content_type": "video",
    },
    "wechat_channels": {
        "name": "微信视频号",
        "short_title_min": 6,
        "short_title_max": 16,
        "desc_max": 1000,
        "aspect_ratio": "3:4",
        "video_size": (720, 960),
        "cover_size": (720, 960),
        "cover_max_mb": 2.0,
        "content_type": "video",
    },
    "bilibili": {
        "name": "B站",
        "title_max": 80,
        "desc_max": 2000,
        "min_tags": 3,
        "max_tags": 10,
        "tag_max_len": 20,
        "aspect_ratio": "16:9",
        "video_size": (1280, 720),
        "cover_size": (1280, 720),
        "content_type": "video",
        "partitions": [
            {"tid": 201, "name": "科学科普"},
            {"tid": 95, "name": "数码科技"},
            {"tid": 207, "name": "财经商业"},
            {"tid": 124, "name": "社科·法律·心理"},
            {"tid": 208, "name": "校园学习/职场成长"},
            {"tid": 160, "name": "生活日常"},
        ],
    },
}

DEFAULT_PERSONA = (
    "即将转型的技术背景实战派博主 · 拒绝空洞焦虑贩卖，用算账思维、一手 AI 情报与可落地 SOP，"
    "陪普通人把技术浪潮变成自己的内容资产与副业护城河。"
)

DEFAULT_VOICE_OPTIONS = [
    {"id": "zh-CN-YunxiNeural", "label": "云希 · 阳光叙事男声", "style": "抖音爆款 / 科技解说"},
    {"id": "zh-CN-YunjianNeural", "label": "云健 · 沉稳财经男声", "style": "视频号 / B站深度"},
    {"id": "zh-CN-XiaoxiaoNeural", "label": "晓晓 · 知性干练女声", "style": "AI日报 / 观点分析"},
    {"id": "zh-CN-XiaoyiNeural", "label": "晓伊 · 活力种草女声", "style": "快节奏资讯 / 避坑指南"},
]

OSS_RESEARCH_MATRIX = [
    {
        "category": "AI 垂直情报流 & 日报成刊",
        "repo": "KKKKhazix/AIHOT",
        "stars": "12.5k+",
        "highlight": "6步精选管线：多源分级(T1/T2)、预筛、双次独立评分、答案先行摘要、48h独立信源聚簇、日报/周报/月报成刊。",
        "adoption": "深度内置：完整实现 aihot_engine.py，预置 OpenAI/DeepMind/HF/arXiv/Simon Willison/HN 等直连信源，支持日报一键转公众号/短视频。",
    },
    {
        "category": "去 AI 味写作 & 横纵调研法",
        "repo": "KKKKhazix/khazix-skills",
        "stars": "高热开源",
        "highlight": "khazix-writer（结构化禁忌词与节奏规则）与 hv-analysis（纵向脉络 + 横向竞品对比）。",
        "adoption": "深度内置：ideation_agent.py 自动剔除“赋能/抓手/闭环”等套话，提供反共识/避坑/跨界/算账 4 视角拆解。",
    },
    {
        "category": "全网大众热榜聚合",
        "repo": "ourongxing/newsnow",
        "stars": "高热开源",
        "highlight": "实时新闻热榜无状态适配器架构。",
        "adoption": "借鉴适配器模式，封装 7 大直连热榜（抖音/B站/知乎/头条/百度/V2EX/HN）。",
    },
    {
        "category": "全网热榜 API 规范",
        "repo": "imsyy/DailyHotApi",
        "stars": "高热开源",
        "highlight": "统一热榜 JSON Schema + 热度归一化 + 缓存。",
        "adoption": "用于 trend_radar.py 标准化存储至 SQLite 并计算跨平台 0–99 热度指数。",
    },
    {
        "category": "AI 舆情分析与趋势推送",
        "repo": "sansan0/TrendRadar",
        "stars": "高热开源",
        "highlight": "多平台热搜聚类 + AI 选题简报。",
        "adoption": "融合进热点雷达对标探测与每日选题建议。",
    },
    {
        "category": "社媒数据采集（合规演进）",
        "repo": "NanmiCoder/MediaCrawler",
        "stars": "30k+（已停更）",
        "highlight": "2026年12月因合规通知下线，警示重度无头爬虫脆弱且高风险。",
        "adoption": "架构避坑：改用「公开热榜接口 + URL流解析 + 用户自授权 Cookie 会话桥接」合规模式。",
    },
    {
        "category": "抖音无水印解析",
        "repo": "Evil0ctal/Douyin_TikTok_Download_API",
        "stars": "高热开源",
        "highlight": "分享口令提取与 playwm -> play 无水印直链解析。",
        "adoption": "内置于 video_extractor.py 分享口令正则解析器。",
    },
    {
        "category": "TikTok/抖音批量采集",
        "repo": "JoeanAmier/TikTokDownloader",
        "stars": "高热开源",
        "highlight": "作品去水印下载与元数据持久化。",
        "adoption": "参考其元数据模型设计 assets 素材表与封面提取逻辑。",
    },
    {
        "category": "全平台通用视频提取",
        "repo": "yt-dlp/yt-dlp & nilaoda/BBDown",
        "stars": "100k+",
        "highlight": "1000+ 站点通用解析与 B站 playurl HTML5 流提取。",
        "adoption": "深度内置：支持 B站 BV 号/链接原生无水印 MP4 下载 + yt-dlp 兜底。",
    },
    {
        "category": "AI 一键短视频生成",
        "repo": "harry0703/MoneyPrinterTurbo",
        "stars": "70k+",
        "highlight": "主题→剧本→配音→字幕→背景音乐→高清成片自动化工作流。",
        "adoption": "核心蓝图：重构为支持混剪去水印真实 B-Roll 与 AI 视觉分镜卡的 video_composer.py。",
    },
    {
        "category": "影视解说/混剪自动化",
        "repo": "linyqh/NarratoAI & ddean2009/MoneyPrinterPlus",
        "stars": "高热开源",
        "highlight": "多镜头脚本编排、多平台画幅导出与配音节奏对齐。",
        "adoption": "用于分镜级配音实测时长对齐与三端画幅自动派生。",
    },
    {
        "category": "高质量字幕对齐与配音",
        "repo": "Huanshere/VideoLingo & rany2/edge-tts",
        "stars": "高热开源",
        "highlight": "Netflix 级字幕断句与免费神经网络中文 TTS。",
        "adoption": "深度内置：edge-tts 四主播音色 + espeak-ng 离线兜底 + Pillow 透明中文字幕图层。",
    },
    {
        "category": "微信公众号排版编辑器",
        "repo": "doocs/md",
        "stars": "高热开源",
        "highlight": "Markdown 即时编译为 100% 内联 CSS 微信兼容富文本。",
        "adoption": "深度内置：wechat_formatter.py 4 套精调社论主题 + ClipboardItem 一键富文本复制。",
    },
    {
        "category": "多平台视频自动上传",
        "repo": "dreammis/social-auto-upload",
        "stars": "13.7k+",
        "highlight": "基于 Playwright Cookie 的抖音、视频号、B站、小红书自动发布。",
        "adoption": "内置 playwright_publishers.py 适配器，并随 .zip 发布包生成本机一键上传脚本。",
    },
    {
        "category": "B站 CLI 投稿 & 文章同步",
        "repo": "biliup/biliup & wechatsync/Wechatsync",
        "stars": "高热开源",
        "highlight": "B站分区/标签/章节投稿规范与多平台图文同步。",
        "adoption": "完整沉淀入 compliance_and_publisher.py 四端格式强校验与自动修复规则。",
    },
]
