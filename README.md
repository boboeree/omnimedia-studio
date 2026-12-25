# OmniMedia Studio（声浪工坊）v3.5

面向独立创作者与现代新媒体团队的 **同构 Web + Electron 桌面端一体化 AI 自媒体制片与矩阵运营平台**：以第一性原理「**一源三端·创作主航道**」为核心，原生集成 **剪映/AE 级五轨时间轴关键帧剪辑台（底层融合 Kdenlive/Shotcut 同源 C++ `MLT / melt + frei0r`、`MoviePy`、`pyJianYingDraft`、`PySceneDetect`、`OpenTimelineIO` 与 `FFmpeg 6.1`）**、**16 大顶流开源巨无霸 Auto-Hybrid 接入点**，以及 **48-Tool / `SKILL.md` 双模引擎与 `OmniSuperAgent`（1 总控 + 6 专职子智能体）**。

---

## 核心架构亮点（v3.5）

### 1. 第一性原理「🎯 一源三端·创作主航道」（`packages/flagship_trinity` · `#nav-trinity`）
围绕三大主力平台的注意力物理规律与渐进式披露（`✨ 极简起号模式 [6项]` ↔ `🔧 专业全量模式 [15大工坊]`），从单次热点对标立项一键产出三端旗舰成片：
- **Step ① 热点对标与差异化立项**：实时聚合 16 源热榜与 AIHOT 双评情报，逆向拆解对标爆款基因（钩子公式 / 情绪锚点 / 竞品盲区），提供 4 种反同质化切角（`真实算账实测` / `反共识深扒` / `一线踩坑SOP` / `降维全景科普`）与五维量化事实弹药库。
- **Step ② 微信公众号深度好文**：3 组 A/B 点击率预测备选标题、`2,600–4,300+` 字零 AI 套话四章深度长文、官方双尺寸高清封面（`900×383` `2.35:1` 头条首图 + `383×383` `1:1` 分享方图）、自动内嵌量化对比柱状图与 SOP 流程图、3 套可实时切换的 `#js_content` 100% 内联 CSS 主题（`极客深潜` / `商业内参` / `温润人文`）与 375px 真机预览一键复制。
- **Step ③ 精良抖音 `9:16` 竖屏短视频**：`720×1280` H.264/AAC 快节奏分镜（`0–2.8s` 黄金视觉爆点卡 + `whoosh` 转场音效 + 动态空镜/数据卡切镜），严格遵循 **抖音 UI 安全区几何约束**（避开右侧 `14%` 点赞评论栏与底部 `20%` 文案区，`y=66%` `≤11` 字描边 + `#FFB800`/`#FF5A2C` 关键词高亮字幕），配套 `1080×1440`（`3:4`）封面、置顶互动神评及 `9:16` 剪映专业版多轨草稿 `.zip`。
- **Step ④ B站 `16:9` 分章节深度中长视频**：`1280×720` 宽屏多章节长片（`阿泽 × 知夏` 双主播声线叙事），全片顶部常驻 **分段章节高亮进度导航条**，轮转 4 种宽屏版式（全屏动态 B-Roll、左 `58%` 数据图表 + 右 `42%` 核心结论与 UP主数字人角标 PiP 分屏、金句弹幕互动卡、B站专属「点赞·投币·收藏 一键三连」片尾卡），自动生成精确到秒的 **`00:00` B站播放器自动分段章节时间轴简介**、原生 `.bcc` JSON 字幕 + `.srt`、`1146×717` 高点击封面及 `16:9` 剪映多轨草稿 `.zip`。

### 2. 内置剪映 / AE 级五轨时间轴与关键帧剪辑台（`packages/omnicut_nle` · `#nav-omnicut`）
采用「**成熟高 Star 开源工业内核组件化集成 + Web/Electron 广播级时间轴交互对齐**」架构：
- **底层可插拔开源剪辑组件矩阵**：
  - **`MLT / melt 7.22 + 91 个 frei0r 滤镜插件`**：直接集成 **Kdenlive / Shotcut 同源 C++ 多轨非线性剪辑与合成内核**（`<mlt>` 多轨 `<tractor>`/`<playlist>`/`qtblend` 帧级关键帧渲染）。
  - **`FFmpeg 6.1` 关键帧滤镜图编译器**：支持 `xfade` 多转场、时间表达式关键帧推拉、5 套电影级调色预设（原色 / 电影青橙 / 硬核纪录 / 暖调人文 / 科技冷调）与 `sidechaincompress` 自动闪避混音。
  - **`MoviePy`（15k+★ MIT）**：Python 可编程多轨复合剪辑引擎。
  - **`PySceneDetect`（5.9k+★ BSD-3）**：基于 `ContentDetector` 的帧级智能镜头自动切分（`auto_scene_cut`）。
  - **`pyJianYingDraft`（5.4k+★ Apache-2.0）**：支持原生属性关键帧导出的剪映专业版 `.zip` 生成与 **双向草稿回导解析**。
  - **`OpenTimelineIO`（Pixar/Netflix/ASWF 工业标准）**：一键导出 **6 大专业剪辑工程格式**（剪映 `.zip`、Premiere/AE/达芬奇 `.otio`、Final Cut/达芬奇 `.fcpxml` v1.9、Kdenlive/Shotcut `.mlt`、LosslessCut `.llc`、OpenCut `.opencut.json`）。
- **前端 4 窗格广播级交互工作台**：60fps HTML5 `<canvas>` 实时多轨与三次贝塞尔/弹簧回弹（`cubic_bezier` / `spring_overshoot`）关键帧合成监视器、画布直接拖拽缩放框、SVG 缓动曲线检视器、5 轨磁性吸附时间轴（`V1 主视频` / `V2 画中画图表` / `FX AE动态铭牌` / `T1 智能字幕` / `A1+A2 真实声波音轨`）、播放头分割（Split）、边缘修剪（Trim）与 20 步 `Ctrl+Z` 撤销重做。

### 3. 16 大顶流开源巨无霸组件与 Auto-Hybrid 接入点（`packages/ecosystem_connectors` · `#nav-connectors`）
将自媒体全链路 16 个顶流开源生态项目封装为标准化热插拔组件——**配置外部地址即走远程集群，未配置时 100% 自动无感回退内置原生引擎开箱即用**：
- **Agent 与工作流巨无霸**：`langgenius/dify`（含 OpenAPI 3.1 工具包导出）、`n8n-io/n8n`（Webhook 触发 + 五端工作流 JSON 导出）、`Model Context Protocol (MCP)`、`ollama/ollama` & `vLLM`。
- **音视频与数字人巨无霸**：`harry0703/MoneyPrinterTurbo`、`comfyanonymous/ComfyUI`、`FunAudioLLM/CosyVoice` & `GPT-SoVITS`、`TMElyralab/MuseTalk` & `SadTalker`。
- **爬虫与素材巨无霸**：`yt-dlp/yt-dlp`（内嵌原生 Python SDK，直连 **1,755+ 站点提取器**）、`Douyin_TikTok_Download_API`、`MediaCrawler` 数据集桥接、`DIYgod/RSSHub` & `WeWe-RSS`、`unclecode/crawl4ai` & `Jina Reader`。
- **深研排版与矩阵巨无霸**：`stanford-oval/storm` & `GPT-Researcher`、`pyJianYingDraft` & `VectCutAPI`、`dreammis/social-auto-upload` + `gitroomhq/postiz-app` + `doocs/md`。
- 配套 [`docker-compose.giants.yml`](docker-compose.giants.yml) 支持一键拉起可选外部伴生服务栈。

### 4. 双模 48-Tool / `SKILL.md` 注册表与 `OmniSuperAgent`（`packages/agent_runtime` · `#nav-agent`）
- **48 项原子化基础能力 Tools**：覆盖信号采集、视频与免版权 B-Roll 嗅探切片、深研拆解、深度图文与零内存溢出 CJK 数据图表、多轨视频/双人播客/剪映/OmniCut NLE、A/B 标题点击率预测与五端排期发布，支持导出标准 **OpenAI Function-Calling & MCP (`2024-11-05`) Manifest**。
- **可组合 `SKILL.md` 技能流水线**：内置创作者多工具技能包与 `khazix-skills` 行业写作审校规范，支持动态增删改查自定义 `SKILL.md`，并可在「传统确定性流水线」与「Agent 自主规划」双模式间随时切换。
- **`OmniSuperAgent`（超级总控自媒体总编 + 6 大专职子智能体）**：由总控 Agent 统领 `🕵️ 情报猎手`、`🎬 素材捕手`、`🧬 反同质化总编`、`✍️ 图文图表主编`、`🎙️ 播客剪映制片人`、`🚀 矩阵排期运营官` 协同拆解高层级自媒体战役并完成总编终审签发。

### 5. Web + Electron 33 同构桌面端 Monorepo（`apps/web` + `apps/desktop` + `packages/desktop-bridge`）
一套原生 ES6 前端代码同时运行于 Web 浏览器与 Electron 33 跨平台桌面端（支持构建 `.dmg` / `.exe` NSIS / `.AppImage` / `.deb`）：
- **`BackendSupervisor`**：自动探测空闲端口拉起内置 Python FastAPI 后端、健康探针守护与退出零孤儿进程清理。
- **`JianYingInstaller`**：一键将剪映草稿 `.zip` 自动解压并改写占位符直装入 macOS / Windows / Linux 本地剪映专业版 / CapCut 草稿目录，打开剪映立即可见完整多轨工程。
- **`CookieVault`**：桌面端内置持久化登录窗口扫码后，同步导出 Playwright `storage_state.json`（用于五端自动上传）与 Netscape `cookies.txt`（供 `yt-dlp` 高清鉴权拉流）。

---

## Monorepo 目录拓扑

```text
omnimedia-studio/
├── apps/
│   ├── api/                        # FastAPI v3.5 网关（17 个模块化路由、159+ REST 路径、ASGI 可观测中间件、SSE 流、HTTP 206 Range）
│   ├── web/                        # 零构建原生 ES6 Modules + 分层 CSS 工作台（15 大专业视图 + 极简/专业渐进式导航 + Ctrl+K）
│   └── desktop/                    # Electron 33 主进程、Preload IPC、BackendSupervisor、JianYingInstaller、CookieVault
├── packages/
│   ├── core/                       # 配置、33 表 SQLite WAL + 版本化迁移、EventBus SSE、结构化 Trace 日志、dHash/ffprobe
│   ├── flagship_trinity/           # 第一性原理「一源三端」旗舰引擎（对标立项 → 公众号深文 + 抖音 9:16 + B站 16:9 多章节长片）
│   ├── omnicut_nle/                # 内置五轨关键帧非线性剪辑引擎（MLT/melt + frei0r、FFmpeg、MoviePy、PySceneDetect、OTIO 6格式互导）
│   ├── agent_runtime/              # 双模 48-Tool 注册表、SKILL.md 技能引擎、ReAct 规划器、OmniSuperAgent (1+6 子智能体)
│   ├── ecosystem_connectors/       # 16 大顶流开源巨无霸 Auto-Hybrid 接入点与 n8n / Dify / MCP 蓝图导出器
│   ├── media_harvester/            # 原生 yt-dlp Python SDK (1,755+ 站点) + 14 平台口令无水印解析 + 免版权 B-Roll + 智能切镜头
│   ├── autopilot_engine/           # STORM 三视角深研 + 五阶段全自动制片 DAG 引擎
│   ├── visual_charts/              # 高清 CJK 数据对比柱状图、六维雷达卡、SOP 流程图与 3:4 金句海报渲染器
│   ├── podcast_engine/             # 「阿泽 × 知夏」双主播交锋对谈脚本、0.28s 呼吸停顿语音与动态声波视频播客合成
│   ├── jianying_exporter/          # 剪映专业版 / CapCut 微秒级四轨可编辑草稿 .zip 打包器与结构校验器
│   ├── digital_human/              # 数字人口播 Provider 网关与离线音频响应式动态角标画中画 (PiP) 合成器
│   ├── subscription_hub/           # WeWe-RSS / RSSHub 创作者订阅池并发同步与 Crawl4AI 级网页纯净阅读抽取
│   ├── scheduler_hub/              # 五阶段内容日历看板、纯 Python Cron 定时调度器与五维爆款标题 A/B CTR 预测器
│   ├── aihot_engine/               # 27 份 Prompt 双评情报筛选、BM25 事件聚簇、日/周/月三刊编译、SelectBench、RSS/llms.txt
│   ├── omni_crawlers/              # 16 平台实时热榜并发抓取与安全边界 FFmpeg 去水印/去重精修
│   ├── viral_replicator/           # faster-whisper ASR、镜头节奏 DNA 拆解、借骨换肉复刻与原创度审计
│   ├── editorial_studio/           # HKR 评分、agent-cast 四角色审校、8 套微信内联主题、小红书 3:4 切片与四端改写
│   ├── video_engine/               # 8 音色神经配音、呼吸断句 SRT/VTT、程序化立体声 BGM 闪避混音与多画幅合成
│   ├── publisher_hub/              # 五端广告法与格式合规体检、自动修复、Playwright 上传器与全量发布包 .zip
│   └── desktop-bridge/             # Web 与 Electron 同构运行时协议与 window.OmniRuntime 浏览器 SDK
├── industry/                       # 27 份行业 Prompt、创作者可执行 SKILL.md 技能集、信源与模型评测价格榜种子
├── tests/                          # 8 套全链路真实媒体端到端测试套件（test_01 .. test_08）
├── docs/                           # 6 份架构设计、第一性原理产品规范与全球开源对标调研报告
└── docker-compose.giants.yml       # 可选外部巨无霸伴生服务一键编排栈（Dify / n8n / RSSHub / Crawl4AI / ComfyUI 等）
```

---

## 快速启动与打包指南

### 1. 环境准备
```bash
# 系统多媒体与 Kdenlive/Shotcut 同源 MLT 剪辑组件依赖（Ubuntu / Debian）
sudo apt-get update && sudo apt-get install -y ffmpeg melt frei0r-plugins espeak-ng fonts-noto-cjk

# 安装 Python 依赖
pip install -r requirements.txt

# 安装 Monorepo 桌面端工作区依赖（仅运行/打包 Electron 桌面端需要）
npm install
```

### 2. 启动 Web 工作台（默认端口 `8000`）
```bash
npm run dev:web
# 或直接通过 Uvicorn 启动：
python3 -m uvicorn apps.api.main:app --host 0.0.0.0 --port 8000
```
浏览器打开 `http://127.0.0.1:8000` 即可进入工作台（未配置任何外部 LLM API Key 时亦可通过内置混合确定性引擎 100% 离线跑通全链路图文、图表、播客、短视频、B站长视频与剪映草稿生成）。

### 3. 启动与打包 Electron 跨平台桌面端
```bash
# 开发模式启动 Electron 桌面端（自动拉起并托管 Python FastAPI 后端）
npm run dev:desktop

# 构建当前系统免安装桌面运行包（输出至 release/）
npm run pack:desktop

# 构建跨平台安装包（macOS .dmg/.zip · Windows .exe NSIS · Linux .AppImage/.deb）
npm run dist:desktop
```

### 4. 运行端到端自动化测试套件
```bash
# 运行全部 8 套 Python 全栈与真实音视频/剪映/MLT 端到端测试
python3 -m pytest tests/ -v

# 运行全部 5 套 Electron 桌面端进程监管、剪映直装与 CookieVault 测试
npm run test:desktop
```

---

## 深度架构与行业调研文档

- [第一性原理产品设计规范：一源三端注意力物理与渐进式交互](docs/PRODUCT_FIRST_PRINCIPLES_SPEC.md)
- [开源非线性剪辑（JianYing / CapCut / AE / MLT / OpenCut）深度对标与 OmniCut 架构](docs/OPEN_SOURCE_NLE_AND_AE_BENCHMARK.md)
- [2025–2026 全球与中国自媒体开源生态全景对标矩阵（38 标杆项目实测）](docs/INDUSTRY_BENCHMARK_MATRIX.md)
- [v3 后端分层架构、双模 Agent/Skill 运行时与同构桌面端规范](docs/BACKEND_AND_UX_ARCHITECTURE_V3.md)
- [28 项核心开源技术选型与许可证合规边界深研](docs/OSS_DEEP_RESEARCH_V3.md)
- [早期基础架构与信源分级设计记录](docs/OPEN_SOURCE_RESEARCH_AND_ARCHITECTURE.md)
- [第三方开源软件致谢与许可证声明](THIRD_PARTY_NOTICES.md)
