# OmniMedia Studio（声浪工坊）v5.0

面向独立创作者与现代新媒体团队的 **全栈 TypeScript（React 18 + Vite 6 + `@radix-ui/themes` + `@xyflow/react` + Electron 33）同构一体化 AI 自媒体制片与矩阵运营平台**：界面全面对标 **Manus AI × Claude Desktop Artifacts × Dify Studio 1.0 × Linear 2026**（`#F3F4F6` 石灰底盘 + 内嵌悬浮圆角画布 + 一体式胶囊 Composer 与纵向时间线工具流），以第一性原理「**一源三端·创作主航道**」为核心，原生集成 **通用 Agent Harness 底座层（同时支持 Anthropic `claude-agent-sdk`、`DeepSeek Harness (dsh)`、`OpenAI / Ollama + MCP` 与本地确定性引擎热切换）**、**6 大业务域 · 16 核心实体 SQLite 实时本体模型 (`@Entity:ID`)**、**右侧常驻 `OmniAgent`（`⌘J` · 15 工坊 67 项原子工具 100% 1:1 对齐）**、**文颜 `@wenyan-md/core` + `doocs/md` 14 套微信公众号内联主题**，以及 **内置五轨关键帧剪辑台（底层融合 Kdenlive/Shotcut 同源 C++ `MLT / melt + frei0r`、`MoviePy`、`pyJianYingDraft`、`PySceneDetect`、`OpenTimelineIO` 与 `FFmpeg 6.1`）**。

---

## 核心架构亮点（v5.0）

### 0. 通用 Agent Harness 底座 + 6 域 16 实体 SQLite 本体 + 右侧 `OmniAgent` 助手（`packages/agent_harness` + `packages/domain_ontology`）
- **通用智能体底座（`Universal Agent Harness SPI`）**：融合 DeepSeek Harness 的 `Model + Harness = Agent / Everything is a Plugin` 架构与 Claude Agent SDK 的进程内 MCP 协议，内置 **4 大可热切换驱动**（`claude_agent_sdk`、`deepseek_harness`、`universal_openai_mcp`、`local_deterministic`），通过 `UnifiedToolBridge` 一次注册 **67 项原子工具**即可自动导出 Claude SDK 进程内 MCP (`mcp__omnimedia__*`)、DeepSeek `cordis.patch.yml` + `reasoning_content` 参数自修复循环、OpenAI Function Schema 与标准 **`POST /api/harness/mcp`（MCP 2024-11-05 JSON-RPC）** 端点，统一支持 `/plan`、`/goal`、`/compact` 与 `PreToolUse` 读写权限门禁（缺省云端 Key 时自动平滑降级本地确定性引擎）。
- **6 大业务域 · 16 核心实体 · SQLite 实时实例本体（`Domain → Entity → Instance → Bound Tools`）**：直接映射单文件 SQLite WAL（`data/omnimedia_v2.db` · 33 张表），完整定义 `HotTrend`、`AihotSignal`、`SignalCluster`、`CreatorSubscription`、`MediaAsset`、`BrollClip`、`TopicDossier`、`ViralDisassembly`、`TrinityCampaign`、`EditorialArticle`、`ScrapedArticle`、`VideoProject`、`OmniCutTimeline`、`CalendarCard`、`PublishJob`、`EcosystemConnector` 的字段 Schema、状态机、React Flow ER 血缘图谱与绑定工具。
- **右侧常驻 `OmniAgent` 智能体（`⌘J` · `AiCopilotDrawer.tsx`）**：对标 Manus / Claude Desktop，支持 `390px ↔ 520px` 宽屏双栏一键切换、无框流式排版渲染、纵向连接线执行时间轴、Claude Artifact 产物卡与底部一体式悬浮 Composer 胶囊输入框，人工在 15 个工坊能操作的一切能力均可在助手内一句话直调并实时同步左侧画布。

### 1. 第一性原理「一源三端·创作主航道」（`packages/flagship_trinity` · `TrinityPage.tsx`）
围绕三大主力平台的注意力物理规律与渐进式披露，从单次热点对标立项一键产出三端旗舰成片：
- **Step 1 热点对标与差异化立项**：实时聚合 16 源热榜与 AIHOT 双评情报，逆向拆解对标爆款基因（钩子公式 / 情绪锚点 / 竞品盲区），提供 4 种反同质化切角与五维量化事实弹药库。
- **Step 2 微信公众号深度好文**：3 组 A/B 点击率预测备选标题、`2,600–4,300+` 字零 AI 套话四章深度长文、官方双尺寸高清封面（`900×383` 头条首图 + `383×383` 分享方图）、内嵌数据图表、**14 套 `@wenyan-md/core`（文颜橙心/青金石/少数派/物理猫薄荷等）+ `doocs/md` 内联 CSS 主题**与 375px 真机预览一键复制。
- **Step 3 精良抖音 `9:16` 短视频**：`720×1280` H.264/AAC 快节奏分镜（`0–2.8s` 黄金视觉爆点卡 + 动态空镜/数据卡切镜），严格遵循 **抖音 UI 安全区几何约束**（支持交互式 UI 安全区参考线遮罩开关），配套 `1080×1440` 封面与 `9:16` 剪映多轨草稿 `.zip`。
- **Step 4 B站 `16:9` 分章节深度中长视频**：`1280×720` 宽屏多章节长片（`阿泽 × 知夏` 双主播叙事），顶部常驻 **分段章节高亮进度导航条**，轮转左图右讲 UP 主画中画分屏与片尾三连卡，自动生成 **`00:00` B站自动分段章节简介**、原生 `.bcc` 字幕、`1146×717` 封面及 `16:9` 剪映草稿 `.zip`。

### 2. 内置剪映 / AE 级五轨时间轴与关键帧剪辑台（`packages/omnicut_nle` · `OmniCutPage.tsx`）
- **底层可插拔开源剪辑组件矩阵**：**`MLT / melt 7.22 + 91 个 frei0r 滤镜插件`（Kdenlive / Shotcut 同源 C++ 内核）**、`FFmpeg 6.1` Filtergraph、`MoviePy 2.2`、`PySceneDetect 0.7`、`pyJianYingDraft 0.3` 双向草稿互导、`OpenTimelineIO 0.18`（导出 `.zip` / `.otio` / `.fcpxml` / `.mlt` / `.llc` / `.opencut.json` 六格式）。
- **Radix Dark 广播级四窗格工作台**：60fps `<canvas>` 实时合成监视器、AE 三次贝塞尔曲线检视器、5 轨声波时间轴、播放头分割与 20 步撤销重做。

### 3. 16 大顶流开源巨无霸组件与 Auto-Hybrid 接入点（`packages/ecosystem_connectors` · `ConnectorsPage.tsx`）
- 标准化集成 `Dify`、`n8n`、`MCP`、`Ollama`、`MoneyPrinterTurbo`、`ComfyUI`、`CosyVoice`、`MuseTalk`、`yt-dlp`（1,760+ 站点提取器）、`Douyin_TikTok_Download_API`、`MediaCrawler`、`RSSHub / WeWe-RSS`、`Crawl4AI`、`STORM`、`pyJianYingDraft`、`Postiz / social-auto-upload`，配套 [`docker-compose.giants.yml`](docker-compose.giants.yml)。

### 4. 全栈 Strict TypeScript Web + Electron 33 同构桌面端（`apps/web/src` + `apps/desktop/src` + `packages/desktop-bridge/src`）
- 前端采用 **React 18.3 + TypeScript 5.7 + Vite 6 + `@radix-ui/themes` + `@xyflow/react` + `@dnd-kit` + `cmdk` + `sonner` + `lucide-react` + `zustand`**；Electron 桌面端内置 `BackendSupervisor`、`JianYingInstaller` 与双格式 `CookieVault`。

---

## Monorepo 目录拓扑

```text
omnimedia-studio/
├── apps/
│   ├── api/                        # FastAPI v4.2 网关（19 个模块化路由、ASGI 可观测中间件、标准 MCP 端点、HTTP 206 Range）
│   ├── web/                        # React 18 + TypeScript 5.7 + Vite 6 + Radix UI + React Flow 工作台（15 工坊 + ⌘J 全局 AI 助手）
│   └── desktop/                    # Electron 33 TypeScript 主进程、Preload IPC、BackendSupervisor、JianYingInstaller、CookieVault
├── packages/
│   ├── core/                       # 配置、单文件 SQLite WAL (33 张表 + 版本化迁移)、EventBus SSE、结构化 Trace 日志
│   ├── agent_harness/              # 通用 Agent Harness 底座层（Claude Agent SDK / DeepSeek Harness / OpenAI+MCP / Local 四驱动 + UnifiedToolBridge）
│   ├── domain_ontology/            # 6 大业务域 · 16 核心实体 · SQLite 实时实例 (@Entity:ID) · ER 血缘与绑定工具直调引擎
│   ├── agent_runtime/              # 67 项原子 Tool 注册表（15 工坊 100% 1:1 覆盖）、SKILL.md 技能引擎、OmniSuperAgent (1+6 子智能体)
│   ├── flagship_trinity/           # 第一性原理「一源三端」旗舰引擎（对标立项 → 公众号深文 + 抖音 9:16 + B站 16:9 多章节长片）
│   ├── omnicut_nle/                # 内置五轨关键帧非线性剪辑引擎（MLT/melt + frei0r、FFmpeg、MoviePy、PySceneDetect、OTIO 6格式互导）
│   ├── editorial_studio/           # 文颜 @wenyan-md/core + doocs/md 14 套微信内联主题、HKR 评分、3:4 图文切片与多端改写
│   ├── ecosystem_connectors/       # 16 大顶流开源巨无霸 Auto-Hybrid 接入点与 n8n / Dify / MCP 蓝图导出器
│   ├── media_harvester/            # 原生 yt-dlp Python SDK (1,760+ 站点) + 国内五端无水印解析 + 免版权 B-Roll + 智能切镜头
│   ├── autopilot_engine/           # STORM 三视角深研 + 五阶段全自动制片 DAG 引擎
│   ├── visual_charts/              # 高清 CJK 数据对比柱状图、六维雷达卡、SOP 流程图与 3:4 金句海报渲染器
│   ├── podcast_engine/             # 「阿泽 × 知夏」双主播交锋对谈脚本、呼吸停顿语音与动态声波视频播客合成
│   ├── jianying_exporter/          # 剪映专业版 / CapCut 微秒级四轨可编辑草稿 .zip 打包器与结构校验器
│   ├── digital_human/              # 数字人口播 Provider 网关与离线音频响应式动态角标画中画 (PiP) 合成器
│   ├── subscription_hub/           # WeWe-RSS / RSSHub 创作者订阅池并发同步与 Crawl4AI 级网页纯净阅读抽取
│   ├── scheduler_hub/              # 五阶段内容日历看板、纯 Python Cron 定时调度器与五维爆款标题 A/B CTR 预测器
│   ├── aihot_engine/               # 27 份 Prompt 双评情报筛选、BM25 事件聚簇、日/周/月三刊编译、SelectBench、RSS/llms.txt
│   ├── omni_crawlers/              # 16 平台实时热榜并发抓取与安全边界 FFmpeg 去水印/去重精修
│   ├── viral_replicator/           # faster-whisper ASR、镜头节奏 DNA 拆解、借骨换肉复刻与原创度审计
│   ├── video_engine/               # 8 音色神经配音、呼吸断句 SRT/VTT、程序化立体声 BGM 闪避混音与多画幅合成
│   ├── publisher_hub/              # 五端广告法与格式合规体检、自动修复、Playwright 上传器与全量发布包 .zip
│   └── desktop-bridge/             # TypeScript 同构运行时协议与 window.OmniRuntime 浏览器 SDK
├── industry/                       # 27 份行业 Prompt、创作者可执行 SKILL.md 技能集、信源与模型评测价格榜种子
├── tests/                          # 11 套全链路自动化测试套件（test_01 .. test_11 · 31 项 E2E 用例）
├── docs/                           # 8 份架构设计、通用 Harness 协议、6域16实体本体模型与全球开源对标报告
└── docker-compose.giants.yml       # 可选外部巨无霸伴生服务一键编排栈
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
