# OmniMedia Studio（声浪工坊）v6.0

面向中国自媒体创作者与内容团队的 **全栈 TypeScript（React 18 + Vite 6 + `@radix-ui/themes` + `@xyflow/react` + Electron 33）Web / 桌面一体化 AI 自媒体创作工作台**：

- **符合国人直觉的「工作台」与三段式白话菜单**：围绕自媒体日常动线划分为 **`开始（工作台）` → `找选题与素材（全网热榜 / AI 资讯 / 视频下载 / 视频去水印 / 爆款拆解）` → `写文章与剪视频（公众号写作 / 视频剪辑 / 一键成片）` → `发布与工具（一键发布 / 发布日历 / AI 智能体 / 批量生成 / 插件中心 / 设置）`**。
- **OpenCut 同源四圆角悬浮面板「视频剪辑」工作台**：前端源码级对齐 **`OpenCut-app/OpenCut`** 的现代浅色默认四圆角悬浮窗格设计（`40px` 纯图标工具竖轨 + 双列素材库 + 纯黑画布缩放旋转控制柄 + 天蓝时间码 + 关键帧属性面板 + 纯图标时间轴工具栏 + 帧刻度尺与精细声波六轨时间轴 + `☀ / ☾` 明暗双主题一键切换），并深度融合本土 **`导剪映草稿 (.zip)`**、**`抖音安全区参考线`** 与底层 **`MLT / melt C++ 7.22 + 91 个 frei0r 插件 + MoviePy + pyJianYingDraft + PySceneDetect + OpenTimelineIO + FFmpeg 6.1`** 合成内核。
- **14 套文颜 `@wenyan-md/core` + `doocs/md` 微信公众号排版台**：支持 AI 深度长文撰写、A/B 点击率标题评分、官方双尺寸封面、375px 手机真机预览与一键带内联样式复制到公众号后台。
- **通用 Agent Harness 四驱动底座 + 6 域 16 实体 SQLite 本体 + 右侧 `AI 助手`（`⌘J`）**：统一桥接 **`claude-agent-sdk`**、**`DeepSeek Harness (Cordis dsh)`**、**`OpenAI / Qwen / GLM / Kimi / Ollama + MCP`** 与**本地离线确定性引擎**，将全平台 **15 个模块 · 67 项原生原子工具** 100% 1:1 暴露给右侧常驻 `AI 助手` 与标准 `POST /api/harness/mcp` 端点，单文件 **SQLite WAL**（`data/omnimedia_v2.db` · 33 张表）零外部数据库依赖开箱即用。

---

## 核心功能模块（v6.0）

### 1. 创作者「工作台」（`apps/web/src/pages/TrinityPage.tsx`）
- **一句话快速开干**：输入选题关键词或粘贴对标文章/视频链接，一键直达 **「写公众号」**、**「一键做视频」** 或 **「交给 AI 助手」**。
- **四大高频创作入口与最近草稿墙**：聚合公众号文章、OpenCut 多轨视频剪辑草稿、短视频/B站长视频成片与双主播播客卡片，同屏联动今日热点风向标与近期发布排期。

### 2. OpenCut 架构六轨关键帧「视频剪辑」（`packages/omnicut_nle` · `OmniCutPage.tsx`）
- **OpenCut 四圆角悬浮窗格 UI + 明暗双主题**：纯白 `#FFFFFF` 底框承载 `10px` 圆角 `#F8FAFC` 四悬浮面板（支持右上角一键切换 `.oc-dark` 深色剪辑主题），提供 `9:16 竖屏 / 16:9 横屏` 等比无裁切实时 `<canvas>` 合成监视器、四角变换控制柄、入点/时长/缩放/不透明度/位移/旋转/倍速与关键帧贝塞尔曲线面板。
- **本土剪映生态与 C++ 开源渲染底座**：支持一键 **`导剪映草稿 (.zip)`**（`pyJianYingDraft 0.3` 微秒级多轨互导）与 **`导出视频`**（720P / 1080P / 4K · MP4 H.264 / WebM VP9 · `MLT / melt 7.22 + frei0r` / `FFmpeg 6.1` / `OpenTimelineIO 0.18`）。

### 3. 「公众号写作」与五端「一键发布」（`packages/editorial_studio` · `packages/publisher_hub`）
- 内置 **14 套 `@wenyan-md/core`（文颜橙心/青金石/少数派/猫薄荷/麦黄/彩虹）+ `doocs/md` 内联 CSS 主题**、Pygments 代码高亮、Rust `css-inline` 内联编译、3:4 小红书图文卡片切片，以及微信公众号、抖音、视频号、B站、小红书五端广告法与格式规范自动体检及一键发布包导出。

### 4. 通用 Agent Harness 底座 + 6 域 16 实体本体 + 全局 `AI 助手`（`packages/agent_harness` · `packages/domain_ontology`）
- **4 大可插拔 Harness 驱动**：`claude_agent_sdk`（进程内 `mcp__omnimedia__*`）、`deepseek_harness`（`cordis.patch.yml` + `reasoning_content` 思考链自修复）、`universal_openai_mcp`、`local_deterministic`（零 API Key 100% 离线可用）。
- **6 大业务域 · 16 核心实体 (`@Entity:ID`)**：完整覆盖 `HotTrend`、`AihotSignal`、`SignalCluster`、`CreatorSubscription`、`MediaAsset`、`BrollClip`、`TopicDossier`、`ViralDisassembly`、`TrinityCampaign`、`EditorialArticle`、`ScrapedArticle`、`VideoProject`、`OmniCutTimeline`、`CalendarCard`、`PublishJob`、`EcosystemConnector`。

### 5. 全网热榜、AI 资讯、视频无水印下载与 16 大开源插件中心
- 原生集成 16 平台实时热榜、AIHOT 双评情报流、`yt-dlp`（1,760+ 站点）与国内五端无水印视频解析下载、FFmpeg 去水印与智能切镜，以及 `Dify`、`n8n`、`MCP`、`Ollama`、`MoneyPrinterTurbo`、`ComfyUI`、`CosyVoice`、`MuseTalk`、`Crawl4AI`、`RSSHub / WeWe-RSS` 等 16 大开源接入点。

---

## Monorepo 目录拓扑

```text
omnimedia-studio/
├── apps/
│   ├── api/                        # FastAPI 网关（19 个模块化路由、标准 MCP JSON-RPC 端点、HTTP 206 Range 媒体流）
│   ├── web/                        # React 18.3 + TypeScript 5.7 + Vite 6 工作台（15 中文模块 + OpenCut 剪辑台 + ⌘J AI 助手）
│   └── desktop/                    # Electron 33 TypeScript 主进程、Preload IPC、BackendSupervisor、JianYingInstaller、CookieVault
├── packages/
│   ├── core/                       # 配置、单文件 SQLite WAL (33 张表 + 自动迁移)、EventBus SSE、结构化 Trace 日志
│   ├── agent_harness/              # 通用 Agent Harness 底座（Claude SDK / DeepSeek Harness / OpenAI+MCP / Local 四驱动）
│   ├── domain_ontology/            # 6 大业务域 · 16 核心实体 · SQLite 实时实例 (@Entity:ID) · ER 血缘与工具直调引擎
│   ├── agent_runtime/              # 67 项原子 Tool 注册表（15 模块 100% 1:1 覆盖）、SKILL.md 技能引擎、1+6 多智能体总控
│   ├── omnicut_nle/                # 六轨关键帧非线性剪辑引擎（MLT/melt + frei0r、FFmpeg、MoviePy、PySceneDetect、OTIO）
│   ├── jianying_exporter/          # 剪映专业版 / CapCut 微秒级多轨可编辑草稿 .zip 打包器与结构校验器
│   ├── editorial_studio/           # 文颜 @wenyan-md/core + doocs/md 14 套微信内联主题、HKR 评分、3:4 图文切片
│   ├── flagship_trinity/           # 热点对标拆解、公众号深文、抖音 9:16 短视频与 B站 16:9 多章节长片成片流水线
│   ├── media_harvester/            # 原生 yt-dlp Python SDK (1,760+ 站点) + 国内五端无水印下载 + 免版权 B-Roll + 智能切镜
│   ├── omni_crawlers/              # 16 平台实时热榜并发抓取与安全边界 FFmpeg 视频去水印/去重精修
│   ├── aihot_engine/               # AI 资讯流双评情报筛选、BM25 事件聚簇、日/周/月三刊编译、RSS/llms.txt
│   ├── viral_replicator/           # faster-whisper ASR、爆款镜头节奏拆解、借骨换肉改写与原创度检测
│   ├── video_engine/               # 8 音色神经配音、呼吸断句 SRT/VTT、立体声 BGM 闪避混音与多画幅合成
│   ├── publisher_hub/              # 五平台广告法与格式规范检查、自动修复、Playwright 上传器与一键发布包 .zip
│   ├── scheduler_hub/              # 五阶段发布日历看板、Cron 定时调度器与五维爆款标题 A/B 点击率预测
│   ├── ecosystem_connectors/       # 16 大开源插件中心 Auto-Hybrid 接入点与 n8n / Dify / MCP 蓝图导出器
│   └── desktop-bridge/             # TypeScript 同构运行时协议与 window.OmniRuntime 浏览器 SDK
├── tests/                          # 11 套全链路自动化测试套件（test_01 .. test_11 · 31 项 E2E 用例）
└── docs/                           # 架构规范、OpenCut / MLT 剪辑对标、通用 Harness 协议与 6 域 16 实体本体文档
```

---

## 快速启动与桌面打包

### 1. 安装依赖
```bash
# 系统音视频与 MLT 剪辑内核依赖（Ubuntu / Debian）
sudo apt-get update && sudo apt-get install -y ffmpeg melt frei0r-plugins espeak-ng fonts-noto-cjk

# Python 依赖与前端/桌面端 Monorepo 依赖
pip install -r requirements.txt
npm install
```

### 2. 启动 Web 工作台（默认端口 `8000`）
```bash
npm --workspace @omnimedia/web run build
python3 -m uvicorn apps.api.main:app --host 0.0.0.0 --port 8000
```

### 3. 启动或打包 Electron 桌面端
```bash
npm run dev:desktop     # 开发模式启动桌面端（自动拉起托管 Python 后端）
npm run pack:desktop    # 构建免安装桌面包
npm run dist:desktop    # 构建跨平台安装包（macOS .dmg / Windows .exe / Linux .AppImage）
```

### 4. 运行自动化测试套件
```bash
python3 -m pytest tests/ -q
npm run test:desktop
```
