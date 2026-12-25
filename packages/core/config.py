"""Core configuration, paths, constants, fonts, and OSS matrix for OmniMedia Studio v2."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

# Project root and key directories
BASE_DIR = Path("/home/antigravity/boboeree/omnimedia-studio")
INDUSTRY_DIR = BASE_DIR / "industry"
PROMPTS_DIR = INDUSTRY_DIR / "prompts"
SKILLS_DIR = INDUSTRY_DIR / "skills"
SEEDS_DIR = INDUSTRY_DIR / "seeds"

DATA_DIR = BASE_DIR / "data"
STORAGE_DIR = BASE_DIR / "storage"
ASSETS_DIR = STORAGE_DIR / "assets"
KEYFRAMES_DIR = STORAGE_DIR / "keyframes"
CARDS_DIR = STORAGE_DIR / "cards"
RENDERS_DIR = STORAGE_DIR / "renders"
EXPORTS_DIR = STORAGE_DIR / "exports"
COOKIES_DIR = STORAGE_DIR / "cookies"
COVERS_DIR = STORAGE_DIR / "covers"
JIANYING_DIR = STORAGE_DIR / "jianying"
CHARTS_DIR = STORAGE_DIR / "charts"
PODCASTS_DIR = STORAGE_DIR / "podcasts"

WEB_DIR = BASE_DIR / "apps" / "web"
DB_PATH = DATA_DIR / "omnimedia_v2.db"

for _directory in (
    DATA_DIR,
    STORAGE_DIR,
    ASSETS_DIR,
    KEYFRAMES_DIR,
    CARDS_DIR,
    RENDERS_DIR,
    EXPORTS_DIR,
    COOKIES_DIR,
    COVERS_DIR,
    JIANYING_DIR,
    CHARTS_DIR,
    PODCASTS_DIR,
):
    _directory.mkdir(parents=True, exist_ok=True)


def _load_json_safe(path: Path, default: Any) -> Any:
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        pass
    return default


# CJK font resolver for Pillow cards, covers, and RGBA subtitle overlays
_SANS_FONT_CANDIDATES = (
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    "/usr/share/fonts/opentype/unifont/unifont_jp.otf",
)

_SERIF_FONT_CANDIDATES = (
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc",
    *_SANS_FONT_CANDIDATES,
)

_FONT_CACHE: dict[bool, str] = {}


def resolve_cjk_font(prefer_serif: bool = False) -> str:
    """Return an available CJK-capable font path on the host system."""
    if prefer_serif in _FONT_CACHE:
        return _FONT_CACHE[prefer_serif]

    candidates = _SERIF_FONT_CANDIDATES if prefer_serif else _SANS_FONT_CANDIDATES
    for candidate in candidates:
        if Path(candidate).is_file():
            _FONT_CACHE[prefer_serif] = candidate
            return candidate

    try:
        out = subprocess.check_output(
            ["fc-list", ":lang=zh", "file"],
            text=True,
            timeout=3,
            stderr=subprocess.DEVNULL,
        )
        for line in out.splitlines():
            font_path = line.split(":", 1)[0].strip()
            if font_path and Path(font_path).is_file():
                _FONT_CACHE[prefer_serif] = font_path
                return font_path
    except (OSError, subprocess.SubprocessError):
        pass

    fallback = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    _FONT_CACHE[prefer_serif] = fallback
    return fallback


# Selection thresholds and taxonomy constants aligned with industry JSON configs
_SELECTION_CFG = _load_json_safe(INDUSTRY_DIR / "selection.json", {})
_TAXONOMY_CFG = _load_json_safe(INDUSTRY_DIR / "taxonomy.json", {})

AIHOT_THRESHOLDS: dict[str, int] = {
    "T1": int(_SELECTION_CFG.get("thresholds", {}).get("T1", 60)),
    "T1_5": int(_SELECTION_CFG.get("thresholds", {}).get("T1_5", 65)),
    "T2": int(_SELECTION_CFG.get("thresholds", {}).get("T2", 76)),
}
AIHOT_UNDERSTAND_FLOOR: int = int(_SELECTION_CFG.get("understandFloor", 50))

AIHOT_CATEGORIES: dict[str, dict[str, str]] = {
    "ai-models": {
        "key": "ai-models",
        "label": "模型",
        "section": "模型发布/更新",
        "guide": "新模型、模型版本、权重开放、模型能力与价格变化的发布与评测结果",
    },
    "ai-products": {
        "key": "ai-products",
        "label": "产品",
        "section": "产品发布/更新",
        "guide": "AI 产品、功能、应用、工具、API 与平台的发布和更新",
    },
    "paper": {
        "key": "paper",
        "label": "论文",
        "section": "论文研究",
        "guide": "研究论文、技术报告、基准与数据集",
    },
    "industry": {
        "key": "industry",
        "label": "行业",
        "section": "行业动态",
        "guide": "公司经营、融资并购、人事、合作、诉讼、监管与政策、市场与基础设施",
    },
    "tip": {
        "key": "tip",
        "label": "教程",
        "section": "技巧与观点",
        "guide": "教程、实践经验、使用技巧、提示词与工具用法、深度技术讲解",
    },
    "opinion": {
        "key": "opinion",
        "label": "观点",
        "section": "技巧与观点",
        "guide": "人物观点、评论、分析、访谈、现象与趋势讨论",
    },
}

if isinstance(_TAXONOMY_CFG.get("categories"), list):
    for _cat in _TAXONOMY_CFG["categories"]:
        _key = _cat.get("key")
        if _key in AIHOT_CATEGORIES:
            AIHOT_CATEGORIES[_key].update({
                "label": _cat.get("label", AIHOT_CATEGORIES[_key]["label"]),
                "section": _cat.get("section", AIHOT_CATEGORIES[_key]["section"]),
                "guide": _cat.get("guide", AIHOT_CATEGORIES[_key]["guide"]),
            })

# 17 canonical AI entities with aliases for normalization and anti-hallucination checks
AIHOT_ENTITIES: dict[str, dict[str, Any]] = {
    "openai": {"name": "OpenAI", "displayTag": "OpenAI", "aliases": ["OpenAI", "ChatGPT", "Sora", "Codex", "GPT"]},
    "anthropic": {"name": "Anthropic", "displayTag": "Anthropic", "aliases": ["Anthropic", "Claude"]},
    "google": {"name": "Google", "displayTag": "Google", "aliases": ["Google", "DeepMind", "Gemini", "谷歌"]},
    "deepseek": {"name": "DeepSeek", "displayTag": "DeepSeek", "aliases": ["DeepSeek", "深度求索"]},
    "qwen": {"name": "千问 Qwen", "displayTag": "Qwen", "aliases": ["Qwen", "通义", "阿里", "千问"]},
    "kimi": {"name": "Kimi / 月之暗面", "displayTag": "Kimi", "aliases": ["Kimi", "月之暗面", "Moonshot"]},
    "minimax": {"name": "MiniMax", "displayTag": "MiniMax", "aliases": ["MiniMax", "海螺"]},
    "zhipu": {"name": "智谱 GLM", "displayTag": "智谱", "aliases": ["智谱", "GLM", "Z.ai"]},
    "xai": {"name": "xAI", "displayTag": "xAI", "aliases": ["xAI", "Grok"]},
    "meta": {"name": "Meta", "displayTag": "Meta", "aliases": ["Meta", "Llama"]},
    "microsoft": {"name": "Microsoft", "displayTag": "Microsoft", "aliases": ["Microsoft", "微软", "Copilot"]},
    "nvidia": {"name": "NVIDIA", "displayTag": "NVIDIA", "aliases": ["NVIDIA", "英伟达"]},
    "hugging-face": {"name": "Hugging Face", "displayTag": "Hugging Face", "aliases": ["Hugging Face", "HF"]},
    "cursor": {"name": "Cursor", "displayTag": "Cursor", "aliases": ["Cursor", "Anysphere"]},
    "openrouter": {"name": "OpenRouter", "displayTag": "OpenRouter", "aliases": ["OpenRouter"]},
    "doubao": {"name": "字节豆包", "displayTag": "豆包", "aliases": ["豆包", "Doubao", "字节跳动", "ByteDance"]},
    "hunyuan": {"name": "腾讯混元", "displayTag": "混元", "aliases": ["混元", "Hunyuan", "腾讯"]},
}

# Anti-AI-flavor cliché phrases adapted from khazix-writer quality-check.md
CLICHE_PHRASES: list[str] = [
    "说白了",
    "意味着什么",
    "这意味着",
    "本质上",
    "换句话说",
    "不可否认",
    "综上所述",
    "总的来说",
    "总而言之",
    "值得注意的是",
    "不难发现",
    "让我们来看看",
    "接下来让我们",
    "随着AI的发展",
    "在当今时代",
    "在这个快速变化的时代",
    "赋能",
    "抓手",
    "闭环",
    "组合拳",
    "心智",
    "生态位",
    "底层逻辑",
    "颗粒度",
    "拉通",
    "对齐",
    "重构",
    "降本增效",
    "颠覆性",
    "划时代",
    "里程碑",
    "无独有偶",
    "由此可见",
    "毋庸置疑",
    "众所周知",
    "首先其次最后",
]

# China Advertising Law & platform compliance forbidden extreme words
FORBIDDEN_WORDS: list[str] = [
    "国家级",
    "世界级",
    "全球第一",
    "全网第一",
    "行业第一",
    "史上最强",
    "最强",
    "最好",
    "最佳",
    "最优",
    "最大",
    "唯一",
    "顶级",
    "极致",
    "绝对",
    "永久",
    "万能",
    "100%有效",
    "百分百",
    "稳赚不赔",
    "躺赚",
    "暴富",
    "必火",
    "零风险",
    "包教包会",
    "包过",
    "秒杀全网",
    "全网最低",
    "独家秘方",
    "治愈",
    "根治",
    "药到病除",
    "国家级认证",
]

# 5-platform publishing compliance specs
PLATFORM_SPECS: dict[str, dict[str, Any]] = {
    "wechat_mp": {
        "key": "wechat_mp",
        "name": "微信公众号",
        "content_type": "article",
        "title_min": 4,
        "title_max": 64,
        "cover_size": [900, 383],
        "cover_ratio": "2.35:1",
        "aspect_ratio": "2.35:1",
        "inline_css_required": True,
        "no_script": True,
        "link_footnotes": True,
        "summary_max": 120,
        "max_tags": 0,
        "creator_url": "https://mp.weixin.qq.com/",
        "notes": "100% 内联 CSS、禁 <script>、推荐 900×383 首图、支持文末参考角标",
    },
    "xiaohongshu": {
        "key": "xiaohongshu",
        "name": "小红书 / 小绿书",
        "content_type": "cards_or_video",
        "title_min": 2,
        "title_max": 20,
        "card_size": [1080, 1440],
        "cover_size": [1080, 1440],
        "aspect_ratio": "3:4",
        "min_cards": 1,
        "max_cards": 18,
        "description_max": 1000,
        "hashtags_min": 2,
        "hashtags_max": 10,
        "creator_url": "https://creator.xiaohongshu.com/publish/publish",
        "notes": "标题严格 ≤20 字，推荐 3:4 (1080×1440) 图文卡片切片或竖屏视频",
    },
    "douyin": {
        "key": "douyin",
        "name": "抖音",
        "content_type": "video",
        "title_min": 4,
        "title_max": 30,
        "video_size": [720, 1280],
        "cover_size": [720, 1280],
        "aspect_ratio": "9:16",
        "max_duration_sec": 900,
        "hashtags_min": 3,
        "hashtags_max": 5,
        "description_max": 1000,
        "creator_url": "https://creator.douyin.com/creator-micro/content/upload",
        "notes": "9:16 竖屏 H.264/AAC，3–5 个话题标签，黄金 3 秒钩子",
    },
    "wechat_channels": {
        "key": "wechat_channels",
        "name": "微信视频号",
        "content_type": "video",
        "title_min": 4,
        "title_max": 60,
        "short_title_min": 6,
        "short_title_max": 16,
        "short_title_forbidden_chars": "!?！？。，,;；:：\"'“”‘’()（）[]【】<>《》/\\|@#$%^&*~`",
        "video_size": [720, 960],
        "cover_size": [720, 960],
        "aspect_ratio": "3:4",
        "hashtags_min": 1,
        "hashtags_max": 6,
        "description_max": 1000,
        "creator_url": "https://channels.weixin.qq.com/platform/post/create",
        "notes": "短标题严格 6–16 字且禁特殊标点，推荐 3:4 或 9:16 画幅",
    },
    "bilibili": {
        "key": "bilibili",
        "name": "哔哩哔哩 B站",
        "content_type": "video",
        "title_min": 4,
        "title_max": 80,
        "video_size": [1280, 720],
        "cover_size": [1280, 720],
        "aspect_ratio": "16:9",
        "default_tid": 231,
        "tags_min": 3,
        "tags_max": 10,
        "require_chapters": True,
        "description_max": 2000,
        "creator_url": "https://member.bilibili.com/platform/upload/video/frame",
        "notes": "16:9 横屏 + 分区 TID（默认 231 计算机技术）+ 3–10 标签 + 00:00 章节简介",
    },
}

# Extended multi-platform specs (5 core platforms + kuaishou & zhihu_column for v3 title A/B & calendar)
EXTENDED_PLATFORM_SPECS: dict[str, dict[str, Any]] = {
    **PLATFORM_SPECS,
    "kuaishou": {
        "key": "kuaishou",
        "name": "快手",
        "content_type": "video",
        "title_min": 4,
        "title_max": 30,
        "video_size": [720, 1280],
        "cover_size": [720, 1280],
        "aspect_ratio": "9:16",
        "max_duration_sec": 900,
        "hashtags_min": 2,
        "hashtags_max": 5,
        "description_max": 500,
        "creator_url": "https://cp.kuaishou.com/article/publish/video",
        "notes": "9:16 竖屏强接地气开场，前 2 秒直给账单数字或真实痛点，2–5 个话题标签",
    },
    "zhihu_column": {
        "key": "zhihu_column",
        "name": "知乎专栏",
        "content_type": "article",
        "title_min": 6,
        "title_max": 50,
        "cover_size": [1200, 675],
        "cover_ratio": "16:9",
        "aspect_ratio": "16:9",
        "summary_max": 200,
        "tags_min": 1,
        "tags_max": 5,
        "creator_url": "https://zhuanlan.zhihu.com/write",
        "notes": "问题导向与深度实测长文，支持 Markdown 与数据对比图，1–5 个话题绑定",
    },
}

# 8 Chinese neural edge-tts voices
VOICE_CATALOG: list[dict[str, str]] = [
    {"id": "zh-CN-YunxiNeural", "name": "云希 (男声·阳光科普)", "gender": "male", "style": "tech_explainer"},
    {"id": "zh-CN-YunjianNeural", "name": "云健 (男声·影视解说)", "gender": "male", "style": "cinematic_narration"},
    {"id": "zh-CN-XiaoxiaoNeural", "name": "晓晓 (女声·温暖知性)", "gender": "female", "style": "editorial_warm"},
    {"id": "zh-CN-XiaoyiNeural", "name": "晓伊 (女声·灵动种草)", "gender": "female", "style": "energetic_social"},
    {"id": "zh-CN-YunyangNeural", "name": "云扬 (男声·新闻播报)", "gender": "male", "style": "news_anchor"},
    {"id": "zh-CN-YunxiaNeural", "name": "云夏 (男声·轻快故事)", "gender": "male", "style": "casual_story"},
    {"id": "zh-CN-liaoning-XiaobeiNeural", "name": "晓北 (女声·东北幽默)", "gender": "female", "style": "dialect_lively"},
    {"id": "zh-CN-shaanxi-XiaoniNeural", "name": "晓妮 (女声·陕西特色)", "gender": "female", "style": "dialect_warm"},
]

DEFAULT_PERSONA: dict[str, Any] = {
    "name": "声浪观察员",
    "handle": "@OmniMediaStudio",
    "positioning": "专注 AI 工程化落地、自媒体效率工具与反共识商业拆解的实战派创作者",
    "tone": "像和懂行的朋友聊天，直给判断和具体数字，拒绝黑话、官腔和空泛升维",
    "experience_bank": (
        "- 实测过 20+ 主流大模型 API 的吞吐、价格和幻觉率\n"
        "- 长期维护多平台内容流水线（公众号 / 小红书 / 抖音 / 视频号 / B站）\n"
        "- 关注成本账、上线稳定性与真实工作流避坑，不追虚热"
    ),
    "signature_cta": "如果你也在搭自己的 AI 工作流，欢迎把卡点扔在评论区，我们一条条拆。",
    "forbidden_topics": "未经验证的融资传闻、夸大医疗功效、保本收益承诺",
}

OSS_RESEARCH_MATRIX: list[dict[str, str]] = [
    {
        "track": "AI 情报引擎 & 成刊管线",
        "project": "KKKKhazix/AIHOT",
        "license": "MIT",
        "url": "https://github.com/KKKKhazix/AIHOT",
        "adoption": "深度内置 27 份 Prompt、taxonomy/selection 规则、信源模板与模型评测价格榜种子（不使用 AIHOT 品牌名/Logo）",
    },
    {
        "track": "写作方法论 & 多角色审校",
        "project": "KKKKhazix/khazix-skills",
        "license": "MIT",
        "url": "https://github.com/KKKKhazix/khazix-skills",
        "adoption": "内置 khazix-writer 四层去 AI 味规则、hv-analysis 横纵分析法与 agent-cast 多角色流水线",
    },
    {
        "track": "全网热点雷达",
        "project": "ourongxing/newsnow",
        "license": "MIT",
        "url": "https://github.com/ourongxing/newsnow",
        "adoption": "参考多平台热榜统一 Schema 与缓存策略，重构为 16 源并发适配器",
    },
    {
        "track": "大众热榜接口",
        "project": "imsyy/DailyHotApi",
        "license": "MIT",
        "url": "https://github.com/imsyy/DailyHotApi",
        "adoption": "参考抖音、微博、知乎、头条、百度、少数派、IT之家等公开热榜接口结构",
    },
    {
        "track": "热点监测工作流",
        "project": "sansan0/TrendRadar",
        "license": "GPL-3.0 (仅设计参考)",
        "url": "https://github.com/sansan0/TrendRadar",
        "adoption": "仅参考关键词聚合与选题归档思路，代码完全独立实现",
    },
    {
        "track": "正文抽取",
        "project": "adbar/trafilatura",
        "license": "Apache-2.0",
        "url": "https://github.com/adbar/trafilatura",
        "adoption": "作为 AI 情报与公众号/网页正文 Markdown 抽取主引擎",
    },
    {
        "track": "正文兜底抽取",
        "project": "buriy/python-readability",
        "license": "Apache-2.0",
        "url": "https://github.com/buriy/python-readability",
        "adoption": "结合 BeautifulSoup #js_content 处理微信公众号等定制 DOM",
    },
    {
        "track": "事件聚簇检索",
        "project": "dorianbrown/rank_bm25",
        "license": "Apache-2.0",
        "url": "https://github.com/dorianbrown/rank_bm25",
        "adoption": "14 天窗口 BM25 + 字符 n-gram 余弦相似度事件归并",
    },
    {
        "track": "视频去水印解析",
        "project": "Evil0ctal/Douyin_TikTok_Download_API",
        "license": "Apache-2.0",
        "url": "https://github.com/Evil0ctal/Douyin_TikTok_Download_API",
        "adoption": "参考抖音分享口令正则解析与无水印流提取流程",
    },
    {
        "track": "通用流下载",
        "project": "yt-dlp/yt-dlp",
        "license": "Unlicense",
        "url": "https://github.com/yt-dlp/yt-dlp",
        "adoption": "多站点音视频兜底拉流与元数据探测",
    },
    {
        "track": "语音转写 ASR",
        "project": "SYSTRAN/faster-whisper",
        "license": "MIT",
        "url": "https://github.com/SYSTRAN/faster-whisper",
        "adoption": "本地缓存模型优先转写，无权重时秒级回退 CC 字幕/静音切分",
    },
    {
        "track": "AI 配音",
        "project": "rany2/edge-tts",
        "license": "GPL-3.0 (CLI/API调用)",
        "url": "https://github.com/rany2/edge-tts",
        "adoption": "8 组中文神经网络音色配音，离线环境回退 espeak-ng",
    },
    {
        "track": "字幕呼吸切分与视频混剪",
        "project": "harry0703/MoneyPrinterTurbo & Huanshere/VideoLingo",
        "license": "MIT / Apache-2.0",
        "url": "https://github.com/harry0703/MoneyPrinterTurbo",
        "adoption": "参考多轨混剪、≤16 字中文呼吸断句与 SRT/VTT 毫秒对齐思路",
    },
    {
        "track": "微信公众号排版",
        "project": "doocs/md",
        "license": "MIT",
        "url": "https://github.com/doocs/md",
        "adoption": "参考 100% 内联 CSS 渲染与外链自动转文末参考角标规范",
    },
    {
        "track": "五端自动化发布",
        "project": "dreammis/social-auto-upload",
        "license": "MIT",
        "url": "https://github.com/dreammis/social-auto-upload",
        "adoption": "参考 Playwright Cookie 会话复用及抖音/视频号/小红书/B站上传流程",
    },
    {
        "track": "B站投稿规范",
        "project": "biliup/biliup",
        "license": "MIT",
        "url": "https://github.com/biliup/biliup",
        "adoption": "参考 B站分区 TID、标签数与 00:00 章节简介数据结构",
    },
    {
        "track": "剪映专业版草稿协议",
        "project": "GuanYixuan/pyJianYingDraft",
        "license": "MIT",
        "url": "https://github.com/GuanYixuan/pyJianYingDraft",
        "adoption": "参考剪映 Pro draft_content.json 微秒时间轴、多轨素材与字幕轨道打包协议",
    },
    {
        "track": "剪映/CapCut 自动化编排",
        "project": "sun-guannan/CapCutAPI",
        "license": "GPL-3.0 (仅接口规范参考)",
        "url": "https://github.com/sun-guannan/CapCutAPI",
        "adoption": "仅参考跨平台相对素材目录映射与草稿元数据 draft_meta_info.json 规范，独立实现导出器",
    },
    {
        "track": "微信公众号订阅池",
        "project": "cooderl/wewe-rss",
        "license": "MIT",
        "url": "https://github.com/cooderl/wewe-rss",
        "adoption": "参考公众号创作者订阅源状态追踪、增量拉取与预览列表缓存结构",
    },
    {
        "track": "万物皆可 RSS 路由生态",
        "project": "DIYgod/RSSHub",
        "license": "AGPL-3.0 (仅路由规范参考)",
        "url": "https://github.com/DIYgod/RSSHub",
        "adoption": "仅兼容 RSSHub 路由协议约定接入 B站 UP主、小红书、知乎专栏与垂直社区创作者订阅源",
    },
    {
        "track": "LLM 友好纯净网页抽取",
        "project": "unclecode/crawl4ai",
        "license": "Apache-2.0",
        "url": "https://github.com/unclecode/crawl4ai",
        "adoption": "参考去噪 DOM 清洗、结构化 Markdown 阅读视图与代码块/引用块保留策略",
    },
    {
        "track": "双人对话播客生成引擎",
        "project": "souzatharsis/podcastfy",
        "license": "Apache-2.0",
        "url": "https://github.com/souzatharsis/podcastfy",
        "adoption": "参考 NotebookLM 式双主播观点交锋脚本编排（阿泽×知夏）与自然呼吸停顿合成流",
    },
    {
        "track": "对话式自然韵律 TTS",
        "project": "2noise/ChatTTS",
        "license": "AGPL-3.0 / CC-BY-NC-4.0 (仅可选远程HTTP接入)",
        "url": "https://github.com/2noise/ChatTTS",
        "adoption": "不内置非商用权重，仅通过可插拔 HTTP TTS Provider 协议支持用户自建口语化韵律服务",
    },
    {
        "track": "多语种零样本克隆语音",
        "project": "FunAudioLLM/CosyVoice",
        "license": "Apache-2.0",
        "url": "https://github.com/FunAudioLLM/CosyVoice",
        "adoption": "支持 SiliconFlow / 本地 CosyVoice OpenAI-compatible 语音端点无缝切换创作者专属声线",
    },
    {
        "track": "实时口型同步数字人",
        "project": "TMElyralab/MuseTalk",
        "license": "MIT",
        "url": "https://github.com/TMElyralab/MuseTalk",
        "adoption": "提供数字人 Provider 统一网关，离线环境自动降级为音频驱动发光波纹画中画主播角标",
    },
    {
        "track": "多智能体自主深度调研",
        "project": "assafelovic/gpt-researcher",
        "license": "Apache-2.0",
        "url": "https://github.com/assafelovic/gpt-researcher",
        "adoption": "参考子问题拆解、交叉信源证据归集与量化对比指标提取管线",
    },
    {
        "track": "多视角专家交叉访谈成稿",
        "project": "stanford-oval/storm",
        "license": "MIT",
        "url": "https://github.com/stanford-oval/storm",
        "adoption": "内置技术架构师/商业算账主理人/挑剔读者三视角交叉质询构建高信息密度选题档案",
    },
    {
        "track": "内容日历排期与多端定时",
        "project": "gitroomhq/postiz-app",
        "license": "AGPL-3.0 (仅看板交互设计参考)",
        "url": "https://github.com/gitroomhq/postiz-app",
        "adoption": "仅参考五阶段内容排期看板与 Cron 定时流水线编排理念（结合 mixpost 日历视图），纯 Python 原生实现",
    },
]
