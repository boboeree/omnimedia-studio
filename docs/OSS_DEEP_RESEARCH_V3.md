# OmniMedia Studio（声浪工坊）v3 深度开源调研报告（9 大赛道 · 34 个标杆项目工程拆解）

> **品牌与合规声明**：**OmniMedia Studio（声浪工坊）** 是完全独立研发与命名的自媒体全链路创作工作台。文中涉及的所有第三方开源项目均严格遵循其许可证边界（`MIT` / `Apache-2.0` 直接兼容集成；`AGPL-3.0` / `GPL-3.0` / `CC-BY-NC-4.0` **零代码拷贝、零受限权重内置**，仅作公开协议、路由约定或交互状态机独立洁净室参考）。**本项目明确不使用 `AIHOT` 品牌名称、商标或 Logo**。完整归属声明见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。

---

## 一、调研全景：从 v2「单点工具链」到 v3「全自动多模态制片厂」

在 v2 阶段，OmniMedia Studio 打通了情报采集、热榜聚合、爆款拆解、图文排版、多轨视频合成与五端发布的基座闭环（覆盖 16 个开源参考项目）。然而，对比一线自媒体主理人与 MCN 工业化团队的真实日常工作流，仍存在 **五大关键工程断层**：

1. **剪辑精修最后一公里断层**：FFmpeg 直出 MP4 虽快，但创作者经常需要在桌面非线性编辑软件（剪映专业版 / CapCut Desktop）中微调某句字幕、替换某个 B-Roll 镜头或调整关键帧音量——压平后的 MP4 无法二次轨道级编辑。
2. **垂类高信噪比订阅与纯净阅读断层**：热榜解决「大众在看什么」，但深度创作者更依赖对标杆 B 站 UP 主、核心公众号、GitHub 仓库 Release、arXiv 顶会分类及科技媒体的**定向订阅池**，以及去广告/去导航栏的高信噪比网页正文抽取。
3. **单人口播审美疲劳与多角色播客缺失**：NotebookLM 掀起的双人对抗式深度播客（主持人拆解 + 挑剔听众追问）完播率显著高于传统单向念稿，同时知识口播视频亟需轻量化数字人/主讲人出镜角标（PiP）。
4. **深度跨源调研与数据可视化图表缺失**：传统长文生成缺乏多视角交叉质询（STORM 模式），且文章内部缺少直观的对比柱状图、能力雷达图、SOP 流程图与金句分享海报。
5. **排期日历、A/B 标题测算与定时自动化缺失**：缺少从选题待办（Backlog）到定时发布（Scheduled）的看板日历、爆款标题点击率（CTR）多维评分器以及无人值守 Cron 流水线。

为此，v3 对全球 **9 大赛道、34 个代表性开源项目** 进行了架构级与 Schema 级深度拆解。

---

## 二、9 大赛道 · 34 个开源项目全景选型矩阵

| # | 赛道 | 开源项目 | 开源协议 | 核心技术特征 | OmniMedia Studio v3 落地方案 |
|---|---|---|---|---|---|
| 1 | 赛道 1：剪映 / CapCut NLE 草稿工程 | `GuanYixuan/pyJianYingDraft` | Apache-2.0 | 纯 Python 构建剪映桌面版 `draft_content.json` 微秒级轨道、素材池与关键帧 | `packages/jianying_exporter/` 参考其 `Timerange(start, duration)` 与多轨素材映射，生成可导入剪映专业版的 `.zip` 草稿包 |
| 2 | 赛道 1：剪映 / CapCut NLE 草稿工程 | `sun-guannan/VectCutAPI` (`ashreo/CapCutAPI`) | Apache-2.0 | HTTP REST + MCP 双协议草稿生成服务，支持跨平台相对路径占位符与多版本 Profile | 参考 `##_draftpath_placeholder_##` 相对路径思想与 `draft_meta_info.json` 侧车文件校验机制 |
| 3 | 赛道 1：剪映 / CapCut NLE 草稿工程 | `harry0703/MoneyPrinterTurbo` | MIT | 自动化文案、配音、字幕、B-Roll 素材检索与多轨混剪流水线 | `packages/video_engine/` 多轨 FFmpeg 合成器与分镜卡片管线设计参考 |
| 4 | 赛道 1：剪映 / CapCut NLE 草稿工程 | `Huanshere/VideoLingo` | Apache-2.0 | NLP 语义断句与 ≤16 字中文呼吸感字幕时间戳对齐 | `packages/video_engine/subtitle_builder.py` 中文呼吸断句与毫秒级 SRT/VTT 对齐 |
| 5 | 赛道 2：定向订阅源与公众号 RSS | `cooderl/wewe-rss` | MIT | 基于微信读书接口实现微信公众号历史文章订阅，输出全文 `.atom`/`.rss`/`.json` 与 OPML | `packages/subscription_hub/templates.py` 兼容自建 WeWe-RSS Atom/JSON 订阅流与公众号观察清单 |
| 6 | 赛道 2：定向订阅源与公众号 RSS | `DIYgod/RSSHub` | AGPL-3.0 (仅路由约定) | 全球最大万物皆可 RSS 路由生态（`/bilibili/user/video/:uid`、`/github/release/...` 等） | **零代码引入**；`packages/subscription_hub/` 兼容标准 RSSHub 路由 URL 并内置原生公开 API/Atom 直连模板 |
| 7 | 赛道 2：定向订阅源与公众号 RSS | `ourongxing/newsnow` | MIT | 现代优雅的多平台实时热榜统一 Schema 与自适应缓存刷新策略 | `packages/omni_crawlers/` 16 平台并发热榜归一化 Schema 参考 |
| 8 | 赛道 2：定向订阅源与公众号 RSS | `imsyy/DailyHotApi` | MIT | 覆盖微博、知乎、抖音、B站、36氪、少数派、IT之家等热榜公开接口封装 | `packages/omni_crawlers/platforms/` 各平台公开热榜端点解析参考 |
| 9 | 赛道 2：定向订阅源与公众号 RSS | `sansan0/TrendRadar` | GPL-3.0 (仅设计参考) | 多热榜关键词过滤监控与周期性选题推送工作流 | **零代码引入**；独立实现热榜→选题档案（`topic_dossiers`）归档流 |
| 10 | 赛道 3：高信噪比网页正文与 Reader 抽取 | `unclecode/crawl4ai` | Apache-2.0 | 面向 LLM/RAG 优化的异步网页转 Markdown 引擎，内置启发式与 BM25 噪音剪枝以节省 85%+ Token | `packages/subscription_hub/reader_extractor.py` 实现启发式 DOM 降噪、章节大纲提取、导语摘要与阅读时长估算 |
| 11 | 赛道 3：高信噪比网页正文与 Reader 抽取 | `jina-ai/reader` (`r.jina.ai`) | Apache-2.0 | URL 前缀式网页转纯净 LLM Markdown 服务与 MCP 工具，擅长动态 SPA 降噪 | `reader_extractor.py` 支持可选 `r.jina.ai` 远端兜底通道与统一输出结构 |
| 12 | 赛道 3：高信噪比网页正文与 Reader 抽取 | `adbar/trafilatura` | Apache-2.0 | 高精度新闻/博客正文、作者、发布时间与结构化 Markdown 本地抽取器 | `aihot_engine` 与 `subscription_hub` 本地首选正文抽取内核 |
| 13 | 赛道 3：高信噪比网页正文与 Reader 抽取 | `buriy/python-readability` | Apache-2.0 | 基于 DOM 文本密度评分的 Readability 正文容器定位库 | 本地二级兜底抽取器，配合 BeautifulSoup `#js_content` 专攻微信公众号文章 |
| 14 | 赛道 4：双人 AI 播客与对话语音合成 | `souzatharsis/podcastfy` | Apache-2.0 | NotebookLM Audio Overview 开源 Python 替代方案：双角色交替剧本大纲 + 多引擎 TTS 拼接 | `packages/podcast_engine/` 独立实现「阿泽 × 知夏」双主播对抗式深度对谈剧本、0.28s 呼吸停顿合成与演播室波形视频渲染 |
| 15 | 赛道 4：双人 AI 播客与对话语音合成 | `FunAudioLLM/CosyVoice` | Apache-2.0 | 阿里通义开源多语种 + 18 种中文方言流式语音大模型（FSQ 语义编码 + 因果流匹配，150ms 首包延迟） | 商业友好的本地/私有化高表现力中文 TTS 升级路线，可通过 `tts_api_base_url` OpenAI 兼容网关无缝接入 |
| 16 | 赛道 4：双人 AI 播客与对话语音合成 | `2noise/ChatTTS` | AGPL-3.0 代码 + CC-BY-NC 4.0 权重 | 专为对话场景设计的 ~500M 韵律模型，支持笑声、停顿、口语化语气词控制 | **合规重点标注**：权重禁止商用，v3 **不内置任何代码或权重**，仅在架构文档中列出非商用自托管 HTTP 接入对比 |
| 17 | 赛道 4：双人 AI 播客与对话语音合成 | `rany2/edge-tts` | GPL-3.0 (库/CLI调用) | 免 GPU 零门槛调用 8 组微软中文神经网络音色（云希、晓晓、云健等） | 默认开箱即用中文双主播与视频口播引擎，离线环境自动降级 `espeak-ng -v cmn` + 合成音频兜底 |
| 18 | 赛道 4：双人 AI 播客与对话语音合成 | `SYSTRAN/faster-whisper` | MIT | CTranslate2 加速 Whisper 语音转写，高吞吐低显存占用 | `packages/viral_replicator/asr_engine.py` 本地缓存权重优先转写，无权重秒级回退 CC 字幕/静音分段 |
| 19 | 赛道 5：数字人口播与唇形同步 | `TMElyralab/MuseTalk` | MIT | 腾讯音乐开源实时高质量唇形同步模型，在 `ft-mse-vae` 潜空间对 `256×256` 面部区域做 30+ FPS 音频驱动推理 | `packages/digital_human/providers.py` 标准 HTTP 适配器协议参考，支持对接本地 MuseTalk 推理服务 |
| 20 | 赛道 5：数字人口播与唇形同步 | `OpenTalker/SadTalker` | Apache-2.0 | 单张静态人像 + 语音提取 3DMM 面部表情与头部姿态系数生成口播视频 | `packages/digital_human/` 单图驱动数字人口播适配器协议参考，无 GPU 时自动回退 `pip_compositor.py` 动态声纹光环角标 |
| 21 | 赛道 6：多智能体深度调研与情报管线 | `stanford-oval/storm` | MIT | 斯坦福多视角写前调研范式：自动发现话题视角 → 模拟不同角色与检索专家多轮问答 → 生成带引用的结构化大纲 | `packages/autopilot_engine/storm_researcher.py` 实例化「一线技术架构师 / 商业算账主理人 / 挑剔读者代表」三视角交叉质询深研 |
| 22 | 赛道 6：多智能体深度调研与情报管线 | `assafelovic/gpt-researcher` | Apache-2.0 | Planner-Executor 并行子查询拆解、多源抓取剪枝与带出处长篇调研报告合成 | `autopilot_engine` 检索-证据聚合-定量数据点提炼闭环参考 |
| 23 | 赛道 6：多智能体深度调研与情报管线 | `KKKKhazix/AIHOT` | MIT | 27 份工业级中文 AI 情报预筛、5 维×7 类双评打分、防幻觉实体校验、SelectBench 与三刊编纂资产 | `industry/` 与 `packages/aihot_engine/` 核心资产底座（严格品牌隔离，不使用 AIHOT 名称或 Logo） |
| 24 | 赛道 6：多智能体深度调研与情报管线 | `KKKKhazix/khazix-skills` | MIT | `khazix-writer` 四层去 AI 味规范、`hv-analysis` 横纵分析框架与 `agent-cast` 多角色审校流水线 | `industry/skills/`、`viral_replicator` 与 `editorial_studio` 写作质检核心方法论 |
| 25 | 赛道 6：多智能体深度调研与情报管线 | `dorianbrown/rank_bm25` | Apache-2.0 | 轻量级 Okapi BM25 词法相关性评分实现 | `aihot_engine` 14 天滑窗事件聚簇与 `subscription_hub` 相关性过滤 |
| 26 | 赛道 7：图文排版、小红书卡片与数据图表 | `doocs/md` | MIT | 微信公众号 Markdown 渲染标杆：100% 内联 CSS 样式注入、代码块 Mac 窗格与外链自动转文末角标 | `packages/editorial_studio/wechat_renderer.py` 8 套杂志级内联 CSS 主题与合规角标编译器 |
| 27 | 赛道 7：图文排版、小红书卡片与数据图表 | `aipickgold/md2card` | MIT (引擎代码) | 将长文 Markdown 切分为 `3:4` 小红书视觉知识卡片（原方案依赖浏览器 `html2canvas` 规避服务端 Puppeteer OOM） | 参考其章节分页与视觉层级，升级为服务端零浏览器依赖、零 OOM 的 Pillow + Noto CJK `packages/editorial_studio/card_slicer.py` 与 `packages/visual_charts/`（对比柱状图/雷达图/SOP流程图/金句海报） |
| 28 | 赛道 8：跨平台去水印提取与媒体指纹 | `Evil0ctal/Douyin_TikTok_Download_API` | Apache-2.0 | 抖音/TikTok 分享口令正则清洗、作品元数据提取与无水印流地址解析 | `packages/omni_crawlers/extractors/` 分享口令解析与流级无水印优先策略 |
| 29 | 赛道 8：跨平台去水印提取与媒体指纹 | `yt-dlp/yt-dlp` | Unlicense | 跨站点通用音视频流探测、字幕轨道拉取与分段下载引擎 | 通用站点兜底提取器与 CC 字幕抓取通道 |
| 30 | 赛道 9：内容日历、排期调度与矩阵分发 | `gitroomhq/postiz-app` | AGPL-3.0 (仅交互/状态参考) | 41k+ Star 开源社媒排期平台（Next.js + NestJS + Temporal），具备日历视图、多渠道队列与 Agent CLI/MCP | **零代码引入**；仅参考其内容生命周期看板状态流转与 AI 标题辅助排期交互 |
| 31 | 赛道 9：内容日历、排期调度与矩阵分发 | `inovector/mixpost` | MIT (Lite 版) | 自托管社媒内容日历、草稿队列、标签分类与定时触发调度器 | `packages/scheduler_hub/` 5 阶段看板日历（`backlog`→`published`）与纯 Python Cron 异步调度器架构参考 |
| 32 | 赛道 9：内容日历、排期调度与矩阵分发 | `dreammis/social-auto-upload` | MIT | 基于 Playwright `storage_state.json` Cookie 复用的抖音、视频号、小红书、B站创作者后台自动上传脚本 | `packages/publisher_hub/uploaders/` 会话复用与五端上传流程参考 |
| 33 | 赛道 9：内容日历、排期调度与矩阵分发 | `rehatRobot/omnipost` | MIT | 基于 `social-auto-upload` 与 `biliup` 演进的 Web 化国内多平台自媒体发布管理台，强调账号健康校验与本地安全绑定 | 参考其发布前预检（Pre-flight Check）、失败回退离线发布包与账号状态巡检机制 |
| 34 | 赛道 9：内容日历、排期调度与矩阵分发 | `biliup/biliup` & `wechatsync/Wechatsync` (`QianFan-Sync` 生态) | MIT / GPL-3.0 (仅字段参考) | `biliup` 提供 B站分区 TID/标签/章节投稿规范；`Wechatsync` / `QianFan-Sync` 提供一稿多投（公众号/知乎专栏/掘金）字段映射思路 | B站投稿 Schema 校验 + `EXTENDED_PLATFORM_SPECS`（扩展快手、知乎专栏字段兼容） |

---

## 三、五大核心新增赛道深度工程拆解与 Schema 规范

### 3.1 剪映专业版 / CapCut NLE 草稿工程拆解（`pyJianYingDraft` + `VectCutAPI`）

#### （1）为什么“导出剪映草稿”是自媒体视频工具的分水岭？
纯 FFmpeg 渲染流水线把背景画面、配音、BGM 和字幕一次性压平进像素流：一旦创作者发现第 12 秒有个错别字，或者想把第 3 个镜头换成自己实拍的产品特写，就必须改参数整片重渲。而**导出剪映草稿（`.zip`）**让 AI 负责完成 90% 繁琐的分镜排轨、时间轴对齐与粗剪，把最后 10% 的审美微调权无缝交还给创作者熟悉的剪映桌面版时间线。

#### （2）核心 JSON 协议与微秒时间基（Microsecond Timebase）
通过剖析 `GuanYixuan/pyJianYingDraft` 与 `sun-guannan/VectCutAPI`（原 `CapCutAPI`），剪映桌面版草稿目录由两大核心 JSON 与本地素材目录组成：
- **时间单位**：所有时间与时长统一采用**微秒整型（`int`，`1 秒 = 1_000_000 μs`）**。特别注意 `target_timerange` 与 `source_timerange` 的结构均为 `{"start": int, "duration": int}`（第二个字段是**持续时长 `duration`** 而非结束时刻 `end`！）。
- **版本演进与加密边界**：剪映 5.9 及更早版本默认读写明文 `draft_content.json`；剪映 6.0+ / 9.0+ 在保存已有项目时会将 `draft_info.json` 或镜像文件重写为密文，但**首次导入全新创建的明文 `draft_content.json` + `draft_meta_info.json` 草稿目录时，剪映专业版与 CapCut Desktop 均可正常识别、解析全部轨道并呈现于草稿箱**。
- **可移植路径占位符**：硬编码绝对路径会导致草稿发给剪辑师或跨 macOS/Windows 解压后“媒体离线”。采用草稿相对路径占位符 `##_draftpath_placeholder_<DRAFT_UUID>_##/materials/...` 并打包 `materials/{videos,audios,images}/`，即可在任意机器解压进 `JianyingPro Drafts` 后自动重链接。

```json
// draft_content.json 核心多轨 Schema 结构（OmniMedia Studio v3 生成规范）
{
  "id": "D8F3A120-7C4E-4B9A-9E12-001122334455",
  "version": 360000,
  "fps": 30.0,
  "duration": 42500000,
  "canvas_config": {
    "width": 1080,
    "height": 1920,
    "ratio": "9:16"
  },
  "materials": {
    "videos": [
      {
        "id": "mat_vid_01",
        "type": "video",
        "path": "##_draftpath_placeholder_D8F3A120-7C4E-4B9A-9E12-001122334455_##/materials/videos/scene_01.mp4",
        "width": 1080,
        "height": 1920,
        "duration": 6500000
      }
    ],
    "audios": [
      {
        "id": "mat_aud_vo",
        "type": "extract_music",
        "path": "##_draftpath_placeholder_D8F3A120-7C4E-4B9A-9E12-001122334455_##/materials/audios/voiceover.mp3",
        "duration": 42500000
      },
      {
        "id": "mat_aud_bgm",
        "type": "music",
        "path": "##_draftpath_placeholder_D8F3A120-7C4E-4B9A-9E12-001122334455_##/materials/audios/bgm.wav",
        "duration": 42500000
      }
    ],
    "texts": [
      {
        "id": "mat_txt_01",
        "type": "subtitle",
        "content": "{\"text\":\"90%的人用错了AI工作流\",\"styles\":[{\"fill\":{\"content\":{\"solid\":{\"color\":[1.0,1.0,1.0]}}},\"size\":8.0}]}",
        "font_size": 8.0,
        "alignment": 1
      }
    ],
    "speeds": [{"id": "spd_01", "speed": 1.0, "type": "speed"}],
    "canvases": [{"id": "cnv_01", "type": "canvas_color", "color": "#000000"}]
  },
  "tracks": [
    {
      "id": "trk_video_main",
      "type": "video",
      "attribute": 0,
      "segments": [
        {
          "id": "seg_v_01",
          "material_id": "mat_vid_01",
          "source_timerange": {"start": 0, "duration": 6500000},
          "target_timerange": {"start": 0, "duration": 6500000},
          "volume": 0.0,
          "extra_material_refs": ["spd_01", "cnv_01"]
        }
      ]
    },
    {
      "id": "trk_audio_vo",
      "type": "audio",
      "segments": [
        {
          "id": "seg_a_vo",
          "material_id": "mat_aud_vo",
          "source_timerange": {"start": 0, "duration": 42500000},
          "target_timerange": {"start": 0, "duration": 42500000},
          "volume": 1.0
        }
      ]
    },
    {
      "id": "trk_audio_bgm",
      "type": "audio",
      "segments": [
        {
          "id": "seg_a_bgm",
          "material_id": "mat_aud_bgm",
          "source_timerange": {"start": 0, "duration": 42500000},
          "target_timerange": {"start": 0, "duration": 42500000},
          "volume": 0.16
        }
      ]
    },
    {
      "id": "trk_text_subs",
      "type": "text",
      "segments": [
        {
          "id": "seg_t_01",
          "material_id": "mat_txt_01",
          "target_timerange": {"start": 0, "duration": 2200000}
        }
      ]
    }
  ]
}
```

侧车文件 `draft_meta_info.json` 则承载草稿显示名称 `draft_name`、`draft_id`、微秒级创建/修改时间戳 `tm_draft_create` / `tm_draft_modified` 以及 `draft_materials` 媒体索引；缺失该文件会导致剪映首页无法枚举出该草稿。`packages/jianying_exporter/inspector.py` 专门对轨道完整性、微秒总时长、素材引用闭环与字幕条数进行自动化静态校验。

---

### 3.2 定向创作者订阅池与高信噪比网页抽取（`wewe-rss` + `RSSHub` + `crawl4ai` + Jina Reader）

#### （1）优劣势对比与工程取舍
| 方案 | 优势 | 局限与风险 | v3 融合策略 |
|---|---|---|---|
| `cooderl/wewe-rss` (`MIT`) | 借助微信读书账号订阅公众号并输出全文 `.atom`/`.json` Feed，避开了传统微信 PC Hook 的封号高危区 | 需要用户自备微信读书扫码会话，公共实例易触发频控 | 在 `packages/subscription_hub/` 中原生支持接入用户自建 WeWe-RSS `.atom`/`.rss`/`.json` 地址，同时提供免部署的公众号关键词/单篇链接观察清单兜底 |
| `DIYgod/RSSHub` (`AGPL-3.0`) | 覆盖 B站 UP 主、知乎动态、GitHub、掘金等上千路由 | **许可证为 `AGPL-3.0`**，且公共 `rsshub.app` 实例对高反爬站点常限流 | **不引入任何 RSSHub 代码**；`templates.py` 同时支持自定义 RSSHub 实例路由与**零依赖直连官方公开源**（GitHub `releases.atom`、arXiv Atom API、HN Algolia API、36氪/IT之家/少数派原生 RSS、B站/掘金公开接口） |
| `unclecode/crawl4ai` (`Apache-2.0`) & `jina-ai/reader` (`Apache-2.0`) | 针对大模型输入做了极致的 DOM 噪音剪枝（剔除侧栏广告、页脚版权、推荐列表），大幅降低幻觉与 Token 消耗 | `crawl4ai` 默认全量拉起无头浏览器开销较重；`r.jina.ai` 依赖外部网络可达性 | `reader_extractor.py` 采用 **三级混合抽取流水线**：① 微信公众号专属 `#js_content` + `data-src` 高清图还原 → ② 本地 `trafilatura` + `readability-lxml` + `crawl4ai` 风格启发式噪音节点剪枝 → ③ 可选 `r.jina.ai` 动态 SPA 远端兜底 |

#### （2）`packages/subscription_hub` 统一 Reader 输出 Schema
```json
{
  "url": "https://mp.weixin.qq.com/s/example",
  "title": "深度拆解 Agent 工作流的成本账",
  "author": "声浪观察员",
  "site_name": "微信公众号",
  "published_at": "2026-12-25T02:00:00+00:00",
  "lead_excerpt": "核心导语摘要（前 220 字高信息密度段落）...",
  "markdown": "# 深度拆解 Agent 工作流的成本账\n\n...",
  "plain_text": "纯文本内容...",
  "headings": [{"level": 2, "text": "一、Token 消耗的三个隐形黑洞"}],
  "links": [{"text": "技术报告原文", "url": "https://arxiv.org/abs/..."}],
  "images": ["https://mmbiz.qpic.cn/..."],
  "word_count": 3420,
  "reading_time_min": 7,
  "noise_stripped_ratio": 0.68,
  "extractor": "wechat_js_content+trafilatura"
}
```

---

### 3.3 双主播对抗式 AI 播客与数字人口播（`Podcastfy` + `CosyVoice` / `ChatTTS` + `MuseTalk` / `SadTalker`）

#### （1）NotebookLM / `Podcastfy` 为什么好听？
传统 TTS 朗读长文最大的问题是**单调的书面语长句**。`souzatharsis/podcastfy` (`Apache-2.0`) 验证了两个关键机制：
1. **双角色张力建模（Two-Host Tension）**：两个主播绝不能只是轮流念同一篇稿子，而必须形成认知分工。v3 `packages/podcast_engine/` 设定：
   - **Host A（阿泽 · `zh-CN-YunxiNeural`）**：一线产业与技术深潜分析师，负责抛出实测数据、架构拆解与成本账单。
   - **Host B（知夏 · `zh-CN-XiaoxiaoNeural`）**：敏锐挑剔的听众嘴替，专门打断黑话、追问“这真不是噱头吗？普通创作者明天怎么落地？”。
2. **微停顿与多模态可视化**：轮次之间注入 `0.28s` 自然换气停顿（Breath Pause），通过 `ffprobe` 精确测量每一轮真实毫秒时长生成带说话人标签的 `.srt`/`.vtt`，并由 `waveform_visualizer.py` 用 Pillow + Noto CJK 渲染双主播头像激活光环与动态声波条 MP4 视频，让播客既能上架小宇宙/喜马拉雅（MP3），又能直接发抖音/B站/视频号（MP4）！

#### （2）开源语音与数字人模型许可证红线审计
- **语音合成选型**：
  - `FunAudioLLM/CosyVoice`（代码与模型权重均为 **`Apache-2.0`**）：支持零样本 3–10 秒音色克隆、18 种中文方言与自然语言情绪指令控制，**可安全商用私有化部署**。
  - `2noise/ChatTTS`（代码 `AGPL-3.0`，权重 **`CC-BY-NC 4.0`**）：虽然对话口语韵律极佳，但**官方开源权重严禁商业用途**。因此 OmniMedia Studio v3 **绝不打包 ChatTTS**，默认采用免 GPU 的 `edge-tts`（离线回退 `espeak-ng`），并开放通用 HTTP TTS Provider 供有合规授权的团队对接自托管 `CosyVoice` 或云端硅基流动 API。
- **数字人口播选型**：
  - `TMElyralab/MuseTalk`（**`MIT`**，视频重配音实时唇形同步）与 `OpenTalker/SadTalker`（**`Apache-2.0`**，单张照片转口播）许可证均对商业集成友好，但本地推理需 8GB–12GB NVIDIA GPU。
  - 为确保无独显服务器与轻量云主机 100% 顺畅运行，`packages/digital_human/` 设计了双层架构：配置了远端/本地 GPU 端点时走 `providers.py` 唇形同步；未配置时自动启用 `pip_compositor.py` 渲染带音量响应式脉冲光环的高清圆角主讲人画中画（PiP）角标。

---

### 3.4 多视角深研（`STORM` / `GPT-Researcher`）与服务端高清数据图表（`md2card` 演进）

1. **防 Token 爆炸与防空洞幻觉的本地优先 STORM 深研**：
   直接运行原生 `gpt-researcher` 或 `storm` 全网泛搜往往单次消耗 15 万+ Token 且容易抓到 403 拦截页。v3 `packages/autopilot_engine/storm_researcher.py` 将 `stanford-oval/storm` (`MIT`) 的**写前多视角交叉质询法**与站内已沉淀的高价值结构化库（`ai_items` 双评精选库 + `omni_trends` 16 源热榜 + `scraped_articles` / `creator_subscriptions` 订阅全文）深度耦合：
   - 先由 **技术架构师 / 商业主理人 / 挑剔读者** 三个视角针对本地证据库提出尖锐问题；
   - 提取定量对比指标（时间成本、Token 账单、准确率/留存率等），直接喂给下游图表引擎；
   - 自动写入 `topic_dossiers` 横纵选题档案，实现引用可溯源、无 API Key 时亦有详实领域规则兜底。
2. **从客户端 `html2canvas` 到服务端零 OOM Pillow CJK 矢量级图表**：
   `aipickgold/md2card` 在 README 中坦承“低配服务器跑 Puppeteer 会直接 OOM，只能在浏览器用 `html2canvas` 截图”。但自动化流水线（Cron 定时早报、一键全自动 Autopilot）必须在**无浏览器的后端静默产出全套视觉资产**。v3 `packages/visual_charts/` 完全基于 Pillow 高倍率超采样 + `resolve_cjk_font()` 像素级测量换行，毫秒级渲染 4 类高审美 PNG（内存占用 `< 40MB`）：
   - `bar_chart.py`：横/纵向双色对比柱状图（`1200×675` / `1080×1350`）
   - `radar_card.py`：5 维 / 6 维多边形能力与原创度评估雷达卡
   - `flowchart_card.py`：3–5 步编号节点 SOP 流程图卡（严格像素测宽防截断）
   - `quote_poster.py`：`1080×1440` (`3:4`) 杂志感金句分享海报

---

### 3.5 内容日历看板、A/B 标题评分与全链路定时调度（`Postiz` + `Mixpost` + `OmniPost`）

1. **为什么不直接引入 `Postiz` 的重型基础架构？**
   `gitroomhq/postiz-app` 虽功能全面，但其技术栈强绑定 `PostgreSQL + Redis + Temporal` 且采用 `AGPL-3.0` 许可证，个人创作者或中小团队仅部署运维就要耗费数小时。
2. **OmniMedia Studio v3 的轻量化高可靠设计（`packages/scheduler_hub/`）**：
   - 借鉴 `inovector/mixpost` (`MIT`) 的轻量状态机思想，基于单文件 SQLite WAL `content_calendar` 表实现 5 阶段看板流转：`backlog`（选题待办）→ `drafting`（创作中）→ `review`（待审校）→ `scheduled`（定时待发）→ `published`（已发布）。
   - 内置纯 Python 零外部守护进程依赖的 Cron 表达式解析器与 `asyncio` 后台调度循环（`cron_scheduler.py`），支持 `0 8 * * *` 每日 AI 早报自动成文成片，亦支持在 Web 界面一键“立即执行一次”。
   - 新增 **爆款标题 A/B 点击率预测评分器（`ab_title_scorer.py`）**：自动生成或评估 **悬念反常识型 / 数字账单型 / 身份痛点型 / 对比实测型** 4 类候选标题，从好奇心缺口、具体数字密度、情绪共鸣、五端字数安全区（如小红书 `≤20` 字、视频号短标题 `6–16` 字无标点）及《广告法》极限词合规性 5 个维度给出量化评分与最优推荐。

---

## 四、许可证合规审计总结（License Compliance Matrix）

1. **直接内置资产（Vendored Assets）**：仅限 `MIT` 协议的 `KKKKhazix/AIHOT`（Prompt 模板、规则 JSON、评测种子，**严守品牌隔离，绝不使用 AIHOT 品牌名或 Logo**）与 `KKKKhazix/khazix-skills`（写作与多角色方法论文档）。
2. **本地 Python 运行时依赖（Runtime Libraries）**：`FastAPI` (`MIT`)、`Uvicorn` (`BSD-3`)、`HTTPX` (`BSD-3`)、`Pillow` (`MIT-CMU`)、`BeautifulSoup4` (`MIT`)、`Trafilatura` (`Apache-2.0`)、`readability-lxml` (`Apache-2.0`)、`rank-bm25` (`Apache-2.0`)、`faster-whisper` (`MIT`)、`Playwright` (`Apache-2.0`)、`yt-dlp` (`Unlicense`)、`edge-tts` (`GPL-3.0` CLI/库标准调用)。
3. **洁净室协议/交互参考（Zero-Code Clean-Room Reference）**：对于 `DIYgod/RSSHub` (`AGPL-3.0`)、`gitroomhq/postiz-app` (`AGPL-3.0`)、`sansan0/TrendRadar` (`GPL-3.0`)、`wechatsync/Wechatsync` (`GPL-3.0`) 及 `2noise/ChatTTS` (`AGPL-3.0` / `CC-BY-NC-4.0`)，仓库内**零代码复制、零衍生修改、零受限模型权重分发**，所有相关业务模块均为 100% 独立编写的原创 Python 代码。
