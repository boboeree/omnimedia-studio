# OmniMedia Studio（声浪工坊）v2

模块化、可扩展的 AI 自媒体全链路工业化工作台：**AI 情报采集与成刊 → 全网 16 源热点雷达 → 爆款拆骨换肉复制 → 视频去水印与 dHash 去重 → 多角色反 AI 味图文与 3:4 多图切片 → 多轨 AI 配音字幕视频制片 → 五端合规质检与 Playwright 发布中心**。

## 8 大核心工作台

1. **01 AI 情报与成刊站**（`packages/aihot_engine`）：内置 27 份 Prompt 模板、6 类信源连接器（RSS/Atom/网页列表/JSON API/公众号/X/Webhook）、双次独立评分与 `T1(60) / T1_5(65) / T2(76)` 分级门槛、防幻觉实体校验、14 天窗口 BM25 + 字符 n-gram 事件聚簇与 48h 热度衰减、日/周/月报成刊、AI 模型能力与官方 API 价格榜、SelectBench 阈值评测以及 RSS/`llms.txt` 分发。
2. **02 全网 16 源热点雷达**（`packages/omni_crawlers`）：并发抓取抖音、B站、微博、知乎、头条、百度、微信文章、小红书、36氪、少数派、IT之家、掘金、V2EX、GitHub Trending、Hacker News、Hugging Face Daily Papers，并支持任意公众号/网页 URL 抽取纯净 Markdown 入库。
3. **03 爆款复制实验室 · 拆骨换肉**（`packages/viral_replicator`）：本地 `faster-whisper` 优先 ASR 转写（无本地缓存自动回退 CC 字幕或 FFmpeg 静音切分）、FFmpeg 镜头切分关键帧与节奏 DNA 分析、对标文章骨架拆解、横纵选题档案构建、「借骨换肉」一键复刻视频分镜与文章草稿，以及 3-gram/5-gram 原创度与禁忌词审计。
4. **04 视频去水印与去重精修**（`packages/omni_crawlers/extractors`）：抖音/B站/小红书/`yt-dlp` 多源解析提取、B站 CC 字幕与热评抓取、安全边界钳制 FFmpeg `delogo` + `cropdetect` + `hflip` + 色彩微调 + `1.02x` 变速 + 元数据清除，并输出处理前后 **dHash 感知哈希汉明距离** 去重报告。
5. **05 热点文章与多图切片工坊**（`packages/editorial_studio`）：HKR（Happy/Knowledge/Resonance）评分、`agent-cast` 4 角色审校流水线、8 套 100% 内联 CSS 微信公众号社论主题、外链自动转文末 `参考资料 [1]` 角标、375px 真机预览、一鱼多吃 `1080×1440`（`3:4`）小红书/小绿书高清卡片切片，以及知乎/小红书/头条/微博原生改写。
6. **06 AI 视频多轨制片厂**（`packages/video_engine`）：8 组中文 `edge-tts` 神经网络音色（含 OpenAI/SiliconFlow 兼容适配器与 `espeak-ng` 离线兜底）、≤16 字中文呼吸断句 `.srt`/`.vtt` 双字幕、4 套透明 RGBA 圆角字幕图层、程序化立体声 BGM 与闪避混音、Ken Burns 动态镜头、B站 `16:9` 章节进度条与防截断像素宽度封面工坊。
7. **07 五端合规与 Playwright 发布中心**（`packages/publisher_hub`）：统一校验并自动修复 **微信公众号（2.35:1 + 内联 CSS）/ 小红书（≤20字 + 3:4 卡片）/ 抖音（9:16 + 3–5 话题）/ 微信视频号（3:4 + 6–16 字无特殊标点短标题）/ B站（16:9 + 分区 TID + 3–10 标签 + 00:00 章节）** 五端规范，内置广告法极限词净化、Playwright Cookie 会话上传器、公众号草稿箱 API，以及一键导出含全部素材与 `cli_upload.py` 的 `.zip` 发布包。
8. **08 模型路由、经历库与架构全景**：支持 OpenAI / DeepSeek / Gemini / Qwen / SiliconFlow / Ollama 兼容路由配置、创作者人设与真实经历库、密钥脱敏存储及 16 项开源选型矩阵。

## 目录结构

```text
omnimedia-studio/
├── apps/
│   ├── api/                 # FastAPI 网关与模块化路由
│   └── web/                 # 语义 HTML5 + 分层 Vanilla CSS + 原生 ES6 Modules 工作台
├── packages/
│   ├── core/                # 配置、17表 SQLite WAL、LLM路由、媒体探测/dHash、异步任务队列
│   ├── aihot_engine/        # 情报采集、双评筛选、理解翻译、聚簇热度、成刊、榜单、RSS
│   ├── omni_crawlers/       # 16 平台热点雷达 + 跨平台去水印提取器
│   ├── viral_replicator/    # ASR/镜头拆解、文章骨架拆解、选题档案、借骨换肉、原创审计
│   ├── editorial_studio/    # HKR、agent-cast 4角色写作、8主题微信排版、3:4切片、多端改写
│   ├── video_engine/        # TTS、B-Roll/分镜卡、呼吸字幕、BGM混音、转码封面、多轨合成
│   └── publisher_hub/       # 五端合规校验修复、Playwright 上传器、微信API、ZIP编排
├── industry/                # 27份 Prompt、信源、taxonomy/selection JSON、榜单种子、技能规范
├── data/                    # SQLite omnimedia_v2.db（gitignore 忽略）
├── storage/                 # assets/keyframes/cards/renders/exports/cookies/covers
└── docs/                    # 开源调研与架构文档
```

## 快速启动

```bash
# 1. 系统依赖（FFmpeg 与离线语音兜底）
sudo apt-get install -y ffmpeg espeak-ng

# 2. 安装 Python 依赖
pip install -r requirements.txt

# 3. 初始化数据库（自动导入 industry/ 种子）
python3 -c "from packages.core.database import init_db; init_db()"

# 4. 启动 v2 服务
python3 -m uvicorn apps.api.main:app --host 0.0.0.0 --port 8000
```

详见 [docs/OPEN_SOURCE_RESEARCH_AND_ARCHITECTURE.md](docs/OPEN_SOURCE_RESEARCH_AND_ARCHITECTURE.md) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
