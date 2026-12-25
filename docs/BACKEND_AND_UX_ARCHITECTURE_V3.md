# OmniMedia Studio（声浪工坊）v3 后端分层架构与零摩擦创作者 UX 设计蓝图

## 一、架构演进目标

OmniMedia Studio v3 在保持 **100% 向后兼容 v2 全部数据表、接口与模块导出** 的前提下，完成了从“多工具集合”向**“可观测、事件驱动、一键全自动编排的工业级内容操作系统”**的升级：

1. **后端工程化（Observable Layered Backend）**：引入幂等版本化数据库迁移（`schema_migrations`）、通用参数化仓储基类（`BaseRepository`）、双通道异步领域事件总线（`EventBus` → SQLite `domain_events` + 内存 `asyncio.Queue` SSE 推送）、`contextvars` 全链路追踪日志与 API 延迟环形监控中间件。
2. **全自动多模态编排（5-Stage DAG Autopilot）**：通过 `packages/autopilot_engine/` 将 STORM 多视角深研、公众号深度长文、服务端数据图表、小红书 3:4 卡片组、单人口播/双人对抗式播客视频、数字人画中画角标、剪映专业版可编辑草稿（`.zip`）与五端合规发布包串联为单次点击即可跑通的有向无环图（DAG）流水线。
3. **零摩擦单人创作者体验（Frictionless Creator UX）**：重塑信息架构为「快速起号 / 找题与素材 / 精修制片厂 / 分发与架构」四大认知分组，默认首页直达 **⚡ 一键全自动创作台**，配备 `Ctrl+K` / `⌘K` 全局命令面板、5 列看板日历与上下文“下一步引导栏”。

---

## 二、v3 后端总体分层架构图

```mermaid
flowchart TB
    subgraph Client["前端交互层 · Editorial Broadcast Studio (apps/web/)"]
        UI1["⚡ 一键全自动创作台\n4大场景预设 + 5阶实时进度 + 全交付物预览"]
        UI2["📅 内容日历与定时自动化\n5列看板 + Cron规则引擎"]
        UI3["📡 找题与素材矩阵\n情报三刊 · 16源热榜 · 订阅池Reader · 爆款拆解 · 去水印"]
        UI4["🎬 精修制片与五端分发\n公众号/小红书/数据图表 · 视频/双人播客/数字人/剪映草稿 · A/B标题评分"]
    end

    subgraph Gateway["API 网关与可观测层 (apps/api/)"]
        MW["ObservabilityMiddleware\nX-Request-ID · X-Process-Time-Ms · 内存指标与500安全兜底"]
        RT["模块化 FastAPI Routers + SSE 实时流 (/api/system/tasks/{id}/stream)"]
    end

    subgraph Orchestration["编排与自动化调度层"]
        AP["autopilot_engine\nSTORM多视角深研 + 5阶段弹性DAG编排器"]
        SH["scheduler_hub\n5态内容日历看板 · A/B标题CTR评分器 · 纯Python Cron调度循环"]
    end

    subgraph Domain["十二大领域能力包 (packages/*)"]
        direction LR
        D_IN["情报与订阅采集域\n• aihot_engine (双评/聚簇/三刊)\n• omni_crawlers (16源热榜/去水印)\n• subscription_hub (订阅模板/纯净Reader)"]
        D_REP["研究与图文视觉域\n• viral_replicator (ASR/镜头DNA/档案)\n• editorial_studio (HKR/4角色/微信/切片)\n• visual_charts (柱状图/雷达图/SOP图/海报)"]
        D_AV["音视频·播客·NLE草稿域\n• video_engine (TTS/呼吸字幕/混音/封面)\n• podcast_engine (阿泽×知夏双主播对谈)\n• digital_human (唇形同步/动态声纹PiP)\n• jianying_exporter (微秒级剪映草稿.zip)"]
        D_PUB["合规与多端交付域\n• publisher_hub (五端规范修复/Cookie上传/ZIP包)"]
    end

    subgraph Infra["核心基础设施层 (packages/core/)"]
        CFG["config.py\n路径常量 · Noto CJK字体解析 · 平台规范 · 28项OSS矩阵"]
        DB["database.py + migrations.py + repository.py\nSQLite WAL · 版本化迁移 (17+5表) · 参数化分页仓储"]
        EVT["events.py + task_queue.py + logging_config.py\n双通道EventBus (SQLite + asyncio.Queue) · TraceID环形日志"]
        LLM["llm_router.py + media_probe.py\n多云/本地OpenAI兼容路由(无Key优雅降级) · ffprobe/dHash指纹"]
    end

    Client <-->|"REST JSON + EventSource (SSE)"| MW
    MW --> RT
    RT --> AP
    RT --> SH
    RT --> Domain
    AP --> D_IN
    AP --> D_REP
    AP --> D_AV
    AP --> D_PUB
    AP --> SH
    SH --> AP
    Domain --> Infra
    AP --> Infra
    SH --> Infra
```

---

## 三、核心后端机制深度设计

### 3.1 版本化平滑迁移与归一化存储架构（SQLite WAL 22+1 表）

为保证已有 v2 数据库 `data/omnimedia_v2.db` 升级零数据丢失，同时消除并行模块启动时的建表竞态，v3 采用 **集中式版本迁移 + 模块级幂等防御（Defensive DDL）** 双保险：

1. **迁移账本表 `schema_migrations`**：记录 `(version PRIMARY KEY, name, applied_at)`，`init_db()` 末尾自动调用 `run_migrations(conn)` 按版本号顺序幂等执行增量迁移。
2. **原有 17 张核心业务表（100% 保持兼容）**：
   - 情报域（6）：`ai_sources`, `ai_items`, `ai_clusters`, `ai_cluster_relations`, `ai_periodicals`, `ai_selectbench_runs`
   - 雷达与素材域（3）：`omni_trends`, `scraped_articles`, `media_assets`
   - 复制与档案域（2）：`topic_dossiers`, `viral_disassemblies`
   - 生产域（2）：`articles`, `video_projects`
   - 分发与系统域（4）：`publish_accounts`, `publish_jobs`, `async_tasks`, `settings`
3. **v3 新增 5 张核心表**：
   - `creator_subscriptions`：定向创作者订阅源配置、同步周期、最新抓取计数与 `items_preview_json` 快照。
   - `content_calendar`：5 阶段看板卡片（`backlog` / `drafting` / `review` / `scheduled` / `published`），关联图文、视频与 Autopilot 运行记录及 `ab_titles_json`。
   - `automation_rules`：Cron 定时任务规则（如 `0 8 * * *` 每日早报全自动生产）、运行状态与触发计数。
   - `autopilot_runs`：全自动流水线执行实例，追踪当前阶段、百分比进度、全套产物 ID/路径（档案、文章、视频、双人播客、剪映 `.zip`、五端发布包 `.zip`）及各阶段毫秒级耗时日志 `stages_log_json`。
   - `domain_events`：结构化领域事件审计流（`event_type`, `source_module`, `entity_id`, `payload_json`, `created_at`）。

### 3.2 双通道 `EventBus` 与 SSE（Server-Sent Events）实时流

长耗时多模态任务（如全自动生成文章 + 图表 + 语音合成 + FFmpeg 视频编码 + 剪映草稿打包）如果仅靠前端低频黑盒等待，极易让用户误以为卡死。v3 设计了线程安全与协程友好的 `EventBus`：

- **持久化审计汇（Persistent Sink）**：每次发布事件（如 `autopilot.stage_started`、`subscription.synced`、`video.rendered`）同步落盘至 `domain_events` 表，供 `/api/system/architecture` 监控面板回溯最近系统活动。
- **低延迟内存广播汇（In-Memory SSE Fan-out）**：按 `task_id` 维护订阅者 `asyncio.Queue` 集合。前端可通过标准 `EventSource("/api/system/tasks/{task_id}/stream")` 毫秒级接收阶段推进消息，同时完全兼容 `/api/system/tasks/{task_id}` 轮询回退，兼顾现代流式体验与反向代理兼容性。

### 3.3 五阶段弹性 DAG Autopilot 编排器（`packages/autopilot_engine/`）

```mermaid
sequenceDiagram
    actor Creator as 创作者 / Cron 调度器
    participant API as FastAPI / Autopilot Facade
    participant DAG as dag_runner.run_autopilot
    participant S1 as Stage 1: STORM 多视角深研
    participant S2 as Stage 2: 深度图文 + 数据图表 + 3:4卡片
    participant S3 as Stage 3: 多轨视频 / 双主播播客
    participant S4 as Stage 4: 剪映专业版草稿 (.zip)
    participant S5 as Stage 5: 五端合规修复 & 日历归档

    Creator->>API: 输入选题 / 爆款链接 / 选择一键预设
    API->>DAG: 创建 async_task & autopilot_runs 记录 (0%)
    DAG->>S1: 三专家视角交叉质询本地情报+网页全文
    S1-->>DAG: 产出 topic_dossiers + 定量对比指标 (15%)
    DAG->>S2: 4角色写作 + 自动生成柱状/SOP图表 + 微信HTML + 小红书卡片
    S2-->>DAG: 产出 articles + chart PNGs + 3:4 card PNGs (35%)
    alt 单人口播多轨模式 (video_mode = "single")
        DAG->>S3: video_engine 分镜 + 8音色TTS + 呼吸字幕 + BGM闪避合成
    else 双人对话播客模式 (video_mode = "podcast")
        DAG->>S3: podcast_engine 阿泽×知夏多轮对谈 + 演播室动态声波MP4
    end
    S3-->>DAG: 产出 H.264/AAC 成片 MP4 + SRT/VTT (65%)
    DAG->>S4: jianying_exporter 构建微秒级多轨 draft_content.json 并打包
    S4-->>DAG: 产出可移植剪映草稿 .zip (82%)
    DAG->>S5: publisher_hub 五端合规自动修复打包 + scheduler_hub 写入日历
    S5-->>DAG: 产出五端发布包 .zip + 日历排期卡片 (100% Completed)
    DAG-->>Creator: 一屏展示微信预览 / 图表卡片 / 视频播放器 / 双ZIP下载
```

**容错与零阻塞降级原则（Resilience by Design）**：
- **无 LLM Key 可跑通**：`call_llm()` 未配置密钥或远端超时时，`storm_researcher`、`dialogue_writer`、`editorial_studio` 均具备基于真实本地证据与领域模板的高质量结构化生成兜底，绝不抛出未捕获异常或输出 `TODO` 占位符。
- **无 GPU / 离线语音可跑通**：`edge-tts` 网络不可达时平滑降级至 `espeak-ng -v cmn` + 合成波形；数字人未配置远端 GPU 时平滑降级至 FFmpeg 动态声纹光环角标。
- **阶段级隔离与耗时可观测**：DAG 每个阶段记录独立起止时间戳（`duration_ms`）与产物摘要；非核心可选子步骤（如日历自动入库）失败时记录告警而不中断主交付物产出。

---

## 四、零摩擦单人创作者 UX 设计准则（Frictionless Creator UX）

### 4.1 从“功能模块堆砌”转向“创作者心智流”
早期自媒体工具常把 10 个底层引擎平铺在侧边栏，新用户打开不知先点哪里。v3 将导航整合为符合直觉的 **4 大工作流分组**：

| 分组 | 视图入口 | 解决的核心创作者问题 |
|---|---|---|
| **1. 快速起号 (Quick Start)** | `⚡ 一键全自动创作台`（默认首页）<br>`📅 内容日历与定时自动化` | “我只有 3 分钟和一个念头/一条链接，帮我直接把公众号长文、数据图、小红书卡、视频/播客、剪映草稿和五端包一次备齐，并排进本周发布计划。” |
| **2. 找题与素材 (Discover & Assets)** | `AIHOT 情报与三刊`<br>`全网热榜与订阅源`（含订阅池与纯净 Reader）<br>`爆款拆解实验室`<br>`去水印与去重精修` | “今天全网和我的定向关注池（B站 UP 主、核心公众号、GitHub、arXiv）有什么值得追的高分选题？爆款钩子怎么拆？素材怎么去水印防重？” |
| **3. 精修制片厂 (Creative Studios)** | `公众号与小红书切片`（集成一键插入数据图表/金句海报）<br>`多轨视频·播客·剪映`（集成双人播客、数字人角标、剪映导出） | “我想精细打磨文章主题样式、插入一张专业对比柱状图，或者切换双主播对谈模式并导出剪映工程文件上桌面微调。” |
| **4. 分发与架构 (Publish & System)** | `五端合规与发布中心`（集成 A/B 标题 CTR 评分器）<br>`模型路由与架构全景`（集成实时架构健康监控与 28 项开源矩阵） | “哪个标题点击率更高且不踩《广告法》红线？五端字数画幅是否全部绿灯？系统 API 延迟、定时任务与模型路由状态如何？” |

### 4.2 四大交互减负机制
1. **3 步零门槛首页向导**：顶部直接给出 4 张高频场景卡片（🔥 追今日热榜一键出全套 / 🤖 今日情报早报成文成片 / 🧬 粘贴爆款链接拆骨换肉 / 🎙️ 一句话生成双人对话播客），点击自动填好最佳参数组合，单次点击即可启动并原地预览全部成果。
2. **`Ctrl+K` / `⌘K` 全局命令面板**：无需在侧边栏来回寻找，键盘一键呼出命令框即可秒级跳转任意工坊或直接触发“刷新热榜 / 同步订阅源 / 新建排期”等高频动作。
3. **上下文连续引导栏（Contextual Next-Step Bar）**：每个子模块完成当前动作后，底部清晰浮现逻辑下一步（例如：纯净 Reader 抽取完网页正文 → 一键送入爆款拆解或一键启动 Autopilot 成文成片），消除跨页面复制粘贴。
4. **Editorial Broadcast Studio 视觉秩序护栏**：
   - 采用温暖纸感底色 `#FAF8F5`、纯净白工作台面 `#FFFFFF`、精细分割线 `#E5DFD5`、深炭墨正文 `#1B2028`、朱砂广播主信号色 `#E34D1C` 与翡翠合规绿 `#1D8559`（暗色监视器区 `#15181E`）。
   - **严禁廉价 AI 模板套路**：禁用蓝紫霓虹渐变、禁用发光彩色描边、禁用多层套娃卡片（嵌套不超过 2 层），并在所有 Flex/Grid 容器强制执行 `min-width: 0` 与表格短列 `white-space: nowrap`，确保 `1280×720`、`1024×768` 与移动端均零横向溢出（`scrollWidth <= innerWidth`）。
