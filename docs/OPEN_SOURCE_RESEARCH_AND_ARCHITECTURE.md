# 开源项目深度调研与 OmniMedia Studio 架构设计

> 本文档完整沉淀了构建 **OmniMedia Studio（声浪工坊）** 前对中文/全球自媒体自动化领域 6 大赛道 18+ 开源项目的深度调研、取舍逻辑与工程架构设计。

## 一、核心设计理念：「一手情报 + 反同质化 + 一鱼多吃 + 合规分发」

大多数 AI 自媒体工具最大的问题是「同质化垃圾制造」——大家抓同一条热搜、用同一个 Prompt、发同一段配音，很快被平台判重限流。OmniMedia Studio 围绕 **个人博主冷启动起号** 设计了四重护城河：

1. **一手信源先人一步（AIHOT 引擎）**：参考数字生命卡兹克开源的 `KKKKhazix/AIHOT`，直连 OpenAI / DeepMind / Hugging Face / GitHub AI / arXiv / Simon Willison / HN 等高质量信源，双次独立评分 + 事件聚簇，抢在中文二道贩子前锁定选题。
2. **反同质化破局（4 视角 + 去 AI 味）**：结合 `KKKKhazix/khazix-skills`（`hv-analysis` 横纵分析法 + `khazix-writer` 禁忌词规则），先警告大众跟风雷区，再强制从「反共识逆向」「实战避坑 SOP」「跨界降维类比」「微观算账叙事」切入。
3. **跨模态工业化生产**：采集去水印真实视频 B-Roll + AI 视觉分镜卡 + 逐镜实测时长对齐的神经网络配音（`edge-tts`）与透明中文字幕图层 + FFmpeg 自动混剪 + 微信公众号 100% 内联 CSS 排版。
4. **四端原生格式合规分发**：一套素材自动派生为 **微信公众号（2.35:1 首图 + 内联富文本）**、**抖音（9:16）**、**微信视频号（3:4 + 6–16 字短标题硬性规范）**、**B站（16:9 横屏 + 分区标签 + 章节时间轴）**，并内置广告法极限违禁词自动净化。

## 二、6 大赛道开源项目深度调研对比

| 赛道 | 代表开源项目 | 核心能力亮点 | 架构取舍与本平台落地方式 |
|---|---|---|---|
| **1. AI 垂直情报流 & 日报成刊** | `KKKKhazix/AIHOT` | 6步管线：RSS/Atom/JSON采集 → 行业预筛 → 双次独立评分(`T1:60 / T1_5:65 / T2:76`) → 答案先行中文摘要与实体防幻觉打标 → 48h独立信源事件聚簇 → 日报/周报/月报成刊 | **深度内置**：在 `backend/services/aihot_engine.py` 完整复现该六步法，并支持日报一键转公众号早报与 60 秒 AI 早报短视频。 |
| **1. 写作规则 & 深度调研** | `KKKKhazix/khazix-skills` | `khazix-writer` 禁忌词结构化规则（拒写赋能/抓手/闭环/废话开场白）、`hv-analysis` 横纵分析法 | **深度内置**：`ideation_agent.py` 集成原创度/去 AI 味评分器与套话一键净化。 |
| **2. 全网大众热榜聚合** | `ourongxing/newsnow`, `imsyy/DailyHotApi`, `sansan0/TrendRadar` | 多平台实时热搜无状态适配器、统一 JSON Schema 与归一化热度分 | 封装 `trend_radar.py` 直连抖音、B站、知乎、头条、百度、V2EX、HN 七大实时接口。 |
| **2. 社媒爬虫合规演进** | `NanmiCoder/MediaCrawler` | 曾是中文社媒爬虫事实标准（30k+ Star），2026年12月因合规通知停更 | **关键避坑**：放弃重度无头对抗爬虫，改用公开接口 + URL流解析 + 用户自授权 Cookie 会话桥接。 |
| **3. 视频去水印采集** | `Evil0ctal/Douyin_TikTok_Download_API`, `JoeanAmier/TikTokDownloader`, `yt-dlp`, `nilaoda/BBDown` | 分享口令正则提取、`playwm -> play` 无水印直链、B站 HTML5 MP4 流解析 | 双层去水印架构：流级原生无水印下载（B站 `playurl` + 抖音解析 + `yt-dlp`）+ FFmpeg `delogo`/裁边/镜像/微变速画面级去重。 |
| **4. AI 配音与自动剪辑** | `harry0703/MoneyPrinterTurbo`, `linyqh/NarratoAI`, `ddean2009/MoneyPrinterPlus`, `VideoLingo`, `rany2/edge-tts` | 主题到剧本/配音/字幕/BGM/成片的全自动流水线 | `tts_service.py` 逐镜实测时长零漂移 SRT + `espeak-ng` 离线兜底；`visual_generator.py` Pillow 透明中文字幕图层规避 `libass` 乱码；`video_composer.py` FFmpeg 混剪真实 B-Roll 与 AI 分镜卡。 |
| **5. 微信公众号排版** | `doocs/md` | Markdown 实时编译为 100% 内联 CSS 微信富文本，免排版烦恼 | `wechat_formatter.py` 4 套社论级内联主题 + 前端 `ClipboardItem("text/html")` 一键直贴公众号后台。 |
| **6. 多平台自动发布** | `dreammis/social-auto-upload`, `biliup/biliup`, `wechatsync/Wechatsync` | Playwright Cookie 上传抖音/视频号/B站、B站分区标签规范、图文同步 | `compliance_and_publisher.py` 四端规范强校验与自动修复 + `playwright_publishers.py` 本机自动上传脚本 + 全套 `.zip` 发布包。 |

## 三、系统总体架构

```mermaid
flowchart LR
    subgraph Ingest["情报与素材采集层"]
        A1["AIHOT 引擎\nOpenAI/DeepMind/HF/arXiv/HN"]
        A2["全网热点雷达\n抖音/B站/知乎/头条/百度/V2EX"]
        A3["视频采集与双层去水印\nB站/抖音解析 + FFmpeg delogo"]
    end

    subgraph Brain["反同质化多 Agent 创作层"]
        B1["横纵拆解 & 4视角破局"]
        B2["khazix-writer 去AI味写作"]
        B3["分镜剧本编排器"]
    end

    subgraph Studio["跨模态生产工坊"]
        C1["微信公众号排版\n4套100%内联CSS主题 + 2.35:1首图"]
        C2["AI 配音 & 字幕\nedge-tts + 逐镜时长SRT"]
        C3["FFmpeg 自动混剪\nB-Roll + 分镜卡 + 字幕图层 + BGM"]
    end

    subgraph Dist["四端合规质检与分发层"]
        D1["微信公众号 (文章+首图+草稿箱API)"]
        D2["抖音 (9:16 H.264/AAC)"]
        D3["视频号 (3:4 + 6-16字短标题)"]
        D4["B站 (16:9 + 分区TID + 章节简介)"]
    end

    A1 --> B1
    A2 --> B1
    A3 --> C3
    B1 --> B2 --> C1 --> D1
    B1 --> B3 --> C2 --> C3
    C3 --> D2
    C3 --> D3
    C3 --> D4
```
