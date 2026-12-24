# OmniMedia Studio（声浪工坊）v2 开源调研与总体架构

## 一、产品定位与品牌边界

OmniMedia Studio（声浪工坊）是面向中文自媒体创作者的一站式 AI 内容工业化生产平台，覆盖 **情报采集 → 热度聚簇 → 爆款拆解复制 → 去水印精修 → 图文/切片 → 多轨视频合成 → 五端合规分发** 全链路。

- 所有内置的开源提示词、方法论与数据种子均遵循 MIT / Apache-2.0 协议并登记于 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
- 明确不使用 `AIHOT` 作为产品品牌名或 Logo；对外品牌统一为 **OmniMedia Studio（声浪工坊）**。

## 二、总体架构图

```mermaid
flowchart LR
    subgraph Ingest["情报与素材层"]
        A1["aihot_engine\n6类信源 + 27份Prompt\n双评/理解/聚簇/成刊"]
        A2["omni_crawlers\n16平台热点雷达\n公众号/网页全文抽取"]
        A3["extractors\n抖音/B站/XHS/yt-dlp\nFFmpeg去水印 + dHash"]
    end

    subgraph Replicate["爆款复制与档案层"]
        B1["viral_replicator\nASR/镜头DNA/文章骨架\n横纵选题档案/借骨换肉"]
    end

    subgraph Produce["跨模态生产层"]
        C1["editorial_studio\nHKR + agent-cast 4角色\n8套微信主题 + 角标\n3:4卡片切片 + 多端改写"]
        C2["video_engine\n8音色TTS + 呼吸字幕\nBGM混音 + Ken Burns\n多画幅转码与封面"]
    end

    subgraph Publish["五端合规与分发层"]
        D1["微信公众号\n2.35:1 + 内联CSS + API"]
        D2["小红书 / 小绿书\n<=20字 + 3:4卡片"]
        D3["抖音\n9:16 + 3-5话题"]
        D4["微信视频号\n3:4 + 6-16字短标题"]
        D5["B站\n16:9 + TID + 章节"]
    end

    A1 --> B1
    A2 --> B1
    A3 --> B1
    A3 --> C2
    B1 --> C1
    B1 --> C2
    C1 --> D1
    C1 --> D2
    C2 --> D3
    C2 --> D4
    C2 --> D5
```

## 三、分层代码结构（v2）

| 目录 | 职责说明 |
|---|---|
| `packages/core/` | 路径与常量配置（CJK 字体解析、门槛、17 实体、禁忌词、五端规范、8 音色、人设、OSS 矩阵）、17 表 SQLite WAL、统一 LLM 路由、`ffprobe`/`dHash` 媒体探测、持久化异步任务队列 |
| `packages/aihot_engine/` | Prompt 注册表热保存、6 类信源连接器、全文抽取、预筛、5 维×7 类型双评打分、防幻觉实体校验、SelectBench 阈值曲线、BM25 事件聚簇与 48h 热度、日/周/月报、模型评测价格榜、RSS/`llms.txt` |
| `packages/omni_crawlers/` | 16 平台并发热点雷达适配器与跨平台视频/图文提取去水印管线 |
| `packages/viral_replicator/` | ASR 转写（缓存优先/秒级兜底）、镜头切分关键帧、文章骨架拆解、横纵选题档案、视频/文章「借骨换肉」复刻、3/5-gram 原创度与禁忌词审计 |
| `packages/editorial_studio/` | HKR 评分、`agent-cast` 4 角色写作流水线、8 套微信内联 CSS 主题、外链转文末角标编译器、Pillow `1080×1440` 多图切片器、多端改写 |
| `packages/video_engine/` | TTS 提供商（8 音色 `edge-tts` + API + `espeak-ng`）、视觉提供商（图库/生成/信息卡/B-Roll）、≤16 字呼吸字幕 `.srt`/`.vtt`、4 套透明字幕图层、程序化 BGM 与闪避混音、Ken Burns 与画幅转码、封面工坊、多轨合成器 |
| `packages/publisher_hub/` | 五端规范校验与自动修复、Playwright Cookie 会话上传器（抖音/视频号/B站/小红书）、微信公众号官方草稿箱 API、五端 `.zip` 打包与 `cli_upload.py` |
| `industry/` | 上游真实 Prompt Markdown（27 份）、`sources.json`、`gold.example.jsonl`、`taxonomy.json`、`selection.json`、`seeds/lb-*.json`、`skills/` |
| `apps/api/` & `apps/web/` | FastAPI 模块化网关与原生 HTML5 / 分层 Vanilla CSS / ES6 Modules 工作台 |

## 四、17 张归一化 SQLite 表（WAL）

1. **情报域**：`ai_sources`, `ai_items`, `ai_clusters`, `ai_cluster_relations`, `ai_periodicals`, `ai_selectbench_runs`
2. **雷达与素材域**：`omni_trends`, `scraped_articles`, `media_assets`
3. **复制与档案域**：`topic_dossiers`, `viral_disassemblies`
4. **生产域**：`articles`, `video_projects`
5. **分发与系统域**：`publish_accounts`, `publish_jobs`, `async_tasks`, `settings`

## 五、开源项目选型与取舍矩阵

| 赛道 | 项目 | 协议 | 落地方案 |
|---|---|---|---|
| AI 情报管线 | `KKKKhazix/AIHOT` | MIT | 内置 27 份 Prompt、信源模板、规则 JSON 与评测价格榜种子（独立品牌） |
| 写作与多角色审校 | `KKKKhazix/khazix-skills` | MIT | 内置 `khazix-writer`、`hv-analysis`、`agent-cast` 方法论 |
| 全网热榜聚合 | `ourongxing/newsnow` / `imsyy/DailyHotApi` | MIT | 参考统一 Schema 与接口结构，重构为 16 源并发爬虫 |
| 监测工作流 | `sansan0/TrendRadar` | GPL-3.0 | 仅参考选题归档思路，代码独立实现 |
| 正文抽取 | `adbar/trafilatura` / `readability-lxml` | Apache-2.0 | 结合 BeautifulSoup `#js_content` 实现公众号/网页纯净 Markdown 抽取 |
| 事件聚簇 | `dorianbrown/rank_bm25` | Apache-2.0 | 14 天窗口 BM25 + 字符 n-gram 余弦相似度 |
| 去水印解析 | `Evil0ctal/Douyin_TikTok_Download_API` / `yt-dlp` | Apache-2.0 / Unlicense | 流级提取优先 + FFmpeg `delogo`/裁边/镜像/微变速与 `dHash` 审计 |
| ASR 转写 | `SYSTRAN/faster-whisper` | MIT | 本地权重优先，无权重秒级回退 CC 字幕 / 静音切分 |
| AI 配音 | `rany2/edge-tts` | GPL-3.0 | 8 组中文神经网络音色，`espeak-ng` 离线兜底 |
| 字幕与混剪 | `MoneyPrinterTurbo` / `VideoLingo` | MIT / Apache-2.0 | ≤16 字中文呼吸切分 SRT/VTT、多轨混剪与透明字幕图层 |
| 微信排版 | `doocs/md` | MIT | 8 套 100% 内联 CSS 主题与外链文末参考角标 |
| 五端发布 | `dreammis/social-auto-upload` / `biliup/biliup` | MIT | Playwright Cookie 会话复用、B站分区/章节 Schema 与独立上传脚本 |

## 六、合规与工程避坑要点

- **反爬合规**：放弃重度对抗式无头爬虫，统一采用公开 RSS/API/分享流解析 + 用户自授权 Cookie 会话。
- **中文渲染零乱码**：绕开易乱码的 `libass`，统一通过 `resolve_cjk_font()` 定位 Noto CJK 字体，由 Pillow 按像素宽度严格换行渲染卡片、封面与透明 RGBA 字幕图层。
- **零卡顿降级**：未配置 LLM API Key 或无本地 Whisper 权重时，各引擎均提供高质量领域规则/CC 字幕/静音切分与离线语音兜底，保证端到端链路可跑通。
