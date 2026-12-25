# OmniMedia Studio（声浪工坊）v6.5

面向中国自媒体创作者与内容团队的 **全栈 TypeScript（React 18 + Vite 6 + `@radix-ui/themes` + `@xyflow/react` + Electron 33）Web / 桌面一体化 AI 自媒体创作与矩阵运营工作台**：

- **符合国人直觉的「工作台」与 15 项白话中文菜单**：围绕自媒体日常动线划分为 **`开始（工作台）` → `找选题与素材（全网热榜 / AI 资讯 / 爆款复制 / 视频下载 / 视频去水印）` → `写文章与剪视频（公众号写作 / 视频剪辑 / 一键成片）` → `发布与工具（一键发布 / 发布日历 / AI 智能体 / 批量生成 / 插件中心 / 设置）`**。
- **源码级对标 `KKKKhazix/AIHOT`（12.5k★）的「AI 资讯」引擎与阅读台**：后端实时同步 `aihot.news` 公开只读流与 18+ 分级一手/媒体信源；前端 1:1 呈现暖白纸张色系（`#FAF9F6`）、当前热点 Top 5、圆角分类筛选、北京时间 `HH:mm` 竖轨青绿圆点、`AI 评分` 与 `推荐理由` 卡片、**报纸报头/报眼版式「AI 每日精编日报」**及动态 `<canvas>` **信源河**。
- **融合全球最高 Star 方案的四大平台「爆款复制」工作站（`packages/viral_replicator/omni_cloner.py` · `ReplicatorPage.tsx`）**：
  - **小红书 `3:4` 套图**：采集协议对齐 `XHS-Downloader`（13.7k★），自研纯净 MIT **`1080×1440` (`3:4`) 高清杂志/瑞士网格渲染器**（奶油杂志风 / 极简对比风 / 清醒备忘录 / 黑金高级风）+ `P1–P6` 分页大纲精修与自然语言局部重绘 + `≤20 字`标题与 `#话题标签`。
  - **微信公众号长文**：深度融合 `khazix-skills`（24.6k★）+ `human-writing`（5.1k★）去 AI 套话活人感改写与一手经历注入 + `STORM`（32k★）多视角证据 + `doocs/md`（13.6k★）/ `@wenyan-md/core` 14 套微信内联主题 `375px` 真机预览。
  - **抖音黄金口播**：融合 `MoneyPrinterTurbo`（150.7k★）+ `NarratoAI`（12.2k★）+ `Douyin_TikTok_Download_API`（22.1k★），提供黄金前 3 秒钩子三版实时切换、秒级「屏幕花字 × 口播台词 × 自动匹配空镜词」分镜表，一键送入 OpenCut 剪辑台或导剪映草稿。
  - **B站分章节长片**：融合 `yt-dlp`（218k★）+ `bilibili-API-collect`（20k★）+ `VideoLingo`（19.8k★）+ `BibiGPT`（6.3k★），生成 `16:9` 封面大字方案、`00:00` 空降章节简介、高能弹幕峰值指数埋点与语义自然断句长片逐字稿。
- **源码级复刻 `OpenCut`（101k★）的六轨关键帧「视频剪辑」工作台**：默认浅色四圆角悬浮面板 + 一键 `.oc-dark` 深色模式 + 本土 **`导剪映草稿 (.zip)`** + **`抖音安全区`** + 底层 C++ **`MLT / melt 7.22 + 91 个 frei0r 插件 + MoviePy + pyJianYingDraft + PySceneDetect + OpenTimelineIO + FFmpeg 6.1`**。
- **通用 Agent Harness 四驱动底座 + 6 域 16 实体 SQLite 本体 + 右侧 `AI 助手`（`⌘J`）**：统一桥接 `claude-agent-sdk`、`DeepSeek Harness (Cordis dsh)`、`OpenAI / Qwen / Kimi / Ollama + MCP` 与本地离线确定性引擎，67 项原生工具 100% 1:1 互通，单文件 SQLite WAL（33+ 张表）免外部数据库开箱即用。

---

## 快速启动与桌面打包

### 1. 安装依赖
```bash
sudo apt-get update && sudo apt-get install -y ffmpeg melt frei0r-plugins espeak-ng fonts-noto-cjk
pip install -r requirements.txt
npm install
```

### 2. 构建并启动 Web 工作台（默认端口 `8000`）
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
