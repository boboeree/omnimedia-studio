# OmniMedia Studio · 业务域 · 实体模型 · 实时实例与血缘本体架构规范

> **架构范式**：`业务域 (Business Domain) → 实体模型 (Entity Schema) → 实时数据实例 (Live SQLite Instance) → 绑定原子工具与血缘图谱 (Bound Tools & Lineage Graph)`

本文档定义了 OmniMedia Studio 声浪工坊的四层正式业务本体模型（Domain-Entity-Instance Ontology）。通过将底层 SQLite 数据库的 **16 张核心业务表** 抽象为具备强类型字段 Schema、生命周期状态机、ER 拓扑关系、实时血缘图谱及绑定可执行原子工具的 **16 个正式实体模型（归属 6 大业务域）**，任何 Agent Harness（Claude Agent SDK、DeepSeek Harness `dsh`、Universal OpenAI+MCP、本地确定性规划引擎）与前端交互界面均可使用统一的 `@EntityKey:InstanceID` / `@EntityKey:latest` 语法感知并操控全栈业务对象。

---

## 一、六大业务域与十六核心实体全景映射矩阵

| 业务域 Key | 业务域名称 | 序号 | 实体 Key (`EntityKey`) | 实体中文名 | 底层 SQLite 表 | 主键 (`pk`) | 注入参数 (`id_param`) | 归属工作台 (`studio_view`) |
| :--- | :--- | :---: | :--- | :--- | :--- | :---: | :---: | :---: |
| `intelligence_domain` | 情报与热点信号域 | 1 | `HotTrend` | 全网热榜信号 | `omni_trends` | `id` | `trend_id` | `radar` |
| `intelligence_domain` | 情报与热点信号域 | 2 | `AihotSignal` | AIHOT 精选情报 | `ai_items` | `id` | `item_id` | `aihot` |
| `intelligence_domain` | 情报与热点信号域 | 3 | `SignalCluster` | 事件热度聚类 | `ai_clusters` | `id` | `cluster_id` | `aihot` |
| `intelligence_domain` | 情报与热点信号域 | 4 | `CreatorSubscription` | 创作者订阅源 | `creator_subscriptions` | `id` | `subscription_id` | `extractor` |
| `asset_domain` | 多模态素材与片库域 | 5 | `MediaAsset` | 原始音视频素材 | `media_assets` | `id` | `asset_id` | `harvester` |
| `asset_domain` | 多模态素材与片库域 | 6 | `BrollClip` | B-Roll 空镜片段 | `broll_library` | `id` | `broll_id` | `harvester` |
| `campaign_research_domain` | 反同质化调研与战役立项域 | 7 | `TopicDossier` | 横纵证据档案 | `topic_dossiers` | `id` | `dossier_id` | `replicator` |
| `campaign_research_domain` | 反同质化调研与战役立项域 | 8 | `ViralDisassembly` | 爆款基因拆解单 | `viral_disassemblies` | `id` | `disassembly_id` | `replicator` |
| `campaign_research_domain` | 反同质化调研与战役立项域 | 9 | `TrinityCampaign` | 一源三端旗舰战役 | `trinity_campaigns` | `id` | `campaign_id` | `trinity` |
| `editorial_visual_domain` | 深度图文与公众号排版域 | 10 | `EditorialArticle` | 深度图文专栏稿 | `articles` | `id` | `article_id` | `editorial` |
| `editorial_visual_domain` | 深度图文与公众号排版域 | 11 | `ScrapedArticle` | 外部去噪样文 | `scraped_articles` | `id` | `scraped_id` | `extractor` |
| `nle_av_domain` | 音视频合成与非线性剪辑域 | 12 | `VideoProject` | 音视频合成工程 | `video_projects` | `id` | `video_id` | `video` |
| `nle_av_domain` | 音视频合成与非线性剪辑域 | 13 | `OmniCutTimeline` | 五轨关键帧时间轴 | `omnicut_projects` | `id` | `project_id` | `omnicut` |
| `distribution_ecosystem_domain` | 矩阵排期、分发与外部引擎域 | 14 | `CalendarCard` | 排期日历看板卡 | `content_calendar` | `id` | `entry_id` | `calendar` |
| `distribution_ecosystem_domain` | 矩阵排期、分发与外部引擎域 | 15 | `PublishJob` | 矩阵分发任务单 | `publish_jobs` | `id` | `job_id` | `publisher` |
| `distribution_ecosystem_domain` | 矩阵排期、分发与外部引擎域 | 16 | `EcosystemConnector` | 开源巨无霸连接器 | `ecosystem_connectors` | `connector_id` | `connector_id` | `connectors` |

---

## 二、全域连通 ER 与实例血缘拓扑

```mermaid
flowchart LR
    subgraph D1["1. 情报与热点信号域"]
        HotTrend["HotTrend (omni_trends)"]
        SignalCluster["SignalCluster (ai_clusters)"]
        AihotSignal["AihotSignal (ai_items)"]
        CreatorSubscription["CreatorSubscription (creator_subscriptions)"]
    end

    subgraph D2["2. 多模态素材与片库域"]
        MediaAsset["MediaAsset (media_assets)"]
        BrollClip["BrollClip (broll_library)"]
    end

    subgraph D3["3. 反同质化调研与战役立项域"]
        TopicDossier["TopicDossier (topic_dossiers)"]
        ViralDisassembly["ViralDisassembly (viral_disassemblies)"]
        TrinityCampaign["TrinityCampaign (trinity_campaigns)"]
    end

    subgraph D4["4. 深度图文与公众号排版域"]
        ScrapedArticle["ScrapedArticle (scraped_articles)"]
        EditorialArticle["EditorialArticle (articles)"]
    end

    subgraph D5["5. 音视频合成与非线性剪辑域"]
        VideoProject["VideoProject (video_projects)"]
        OmniCutTimeline["OmniCutTimeline (omnicut_projects)"]
    end

    subgraph D6["6. 矩阵排期、分发与外部引擎域"]
        CalendarCard["CalendarCard (content_calendar)"]
        PublishJob["PublishJob (publish_jobs)"]
        EcosystemConnector["EcosystemConnector (ecosystem_connectors)"]
    end

    SignalCluster -->|"1:N cluster_id"| AihotSignal
    HotTrend -->|"N:M trend_refs_json"| TopicDossier
    HotTrend -->|"1:N source_trend_title"| TrinityCampaign
    AihotSignal -->|"N:M ai_item_ids_json"| TopicDossier
    CreatorSubscription -->|"1:N source_name"| ScrapedArticle
    ScrapedArticle -->|"1:N source_ref_id"| ViralDisassembly
    ScrapedArticle -->|"N:M article_refs_json"| TopicDossier
    MediaAsset -->|"1:N media_asset_id"| BrollClip
    MediaAsset -->|"1:N source_ref_id"| ViralDisassembly
    MediaAsset -->|"1:N source_ref_id"| OmniCutTimeline
    BrollClip -->|"N:M timeline_json"| OmniCutTimeline
    ViralDisassembly -->|"1:N disassembly_id"| EditorialArticle
    ViralDisassembly -->|"1:N disassembly_id"| VideoProject
    TopicDossier -->|"1:N dossier_id"| EditorialArticle
    TopicDossier -->|"1:N dossier_id"| VideoProject
    TopicDossier -->|"1:N evidence_json"| TrinityCampaign
    TrinityCampaign -->|"1:N wechat_json.article_id"| EditorialArticle
    TrinityCampaign -->|"1:N douyin/bilibili video_project_id"| VideoProject
    TrinityCampaign -->|"1:N source_ref_id"| OmniCutTimeline
    EditorialArticle -->|"1:N article_id"| VideoProject
    EditorialArticle -->|"1:N article_id"| CalendarCard
    EditorialArticle -->|"1:N article_id"| PublishJob
    VideoProject -->|"1:N source_ref_id"| OmniCutTimeline
    VideoProject -->|"1:N video_project_id"| CalendarCard
    VideoProject -->|"1:N video_id"| PublishJob
    CalendarCard -->|"1:N article_id"| PublishJob
    PublishJob -->|"N:1 platform"| EcosystemConnector
    EcosystemConnector -->|"1:N connector_id"| MediaAsset
```

---

## 三、`@EntityKey:InstanceID` 引用协议与参数自动注入机制

### 1. 标准实例引用语法
- **精确实例引用**：`@TrinityCampaign:1`、`@EditorialArticle:10`、`@OmniCutTimeline:1`、`@EcosystemConnector:yt_dlp`（自动解析别名至 `ytdlp_sdk`）。
- **最新实时实例引用**：`@EditorialArticle:latest`、`@HotTrend:latest`、`@VideoProject:latest`（自动按 SQLite `rowid DESC` 定位最新入库记录）。
- **上下文 Markdown 编译**：`resolve_entity_mentions(prompt_text, explicit_refs, active_view)` 自动从对话文本及显式 `entity_refs` 胶囊中提取全部引用，查询实时 SQLite 快照，输出结构化 `context_markdown`，可直接注入任意 Agent Harness 系统提示词。

### 2. 实例级绑定工具直调 (`act_on_entity_instance`)
调用 `act_on_entity_instance(entity_key, instance_id, tool_name, arguments)` 时，本体引擎自动完成：
1. **实时快照拉取与密钥脱敏**：读取目标实例当前属性，自动剥离 `auth_token` 等敏感凭据字段；
2. **JSON Schema 感知参数注入**：比对目标原子工具在 `packages.agent_runtime` 中的 JSON Schema `properties`，在不覆盖调用方显式传参的前提下，按类型自动注入 `article_id`、`campaign_id`、`project_id`、`video_id`、`video_project_id`、`dossier_id`、`disassembly_id`、`asset_id`、`sub_id`、`connector_id`、`topic`、`title` 等上下文参数；
3. **原子执行与状态刷新**：以 `mode="ontology_instance_action"` 调用 `invoke_tool_direct`，并在工具执行完成后立即重查 SQLite 返回更新后的 `refreshed_instance`。

---

## 四、REST API 契约 (`/api/ontology/*`)

- `GET /api/ontology/overview` — 返回 6 大业务域、16 实体模型、实时 SQLite 实例计数、绑定工具总数及 `@xyflow/react` 兼容 ER 图 (`er_graph.nodes` / `er_graph.edges`)。
- `GET /api/ontology/domains` — 返回 6 大业务域列表及各域实时实例汇总。
- `GET /api/ontology/entities` & `GET /api/ontology/entities/{entity_key}` — 返回实体字段 Schema、生命周期状态机、对称 ER 关系与动态绑定原子工具规格。
- `GET /api/ontology/entities/{entity_key}/instances?q=&limit=30` — 全文检索或枚举指定实体的实时 SQLite 实例。
- `GET /api/ontology/instances/{entity_key}/{instance_id}` — 返回单个实例详情及上下游多跳血缘关系图 (`lineage.nodes` / `lineage.edges`)。
- `POST /api/ontology/instances/{entity_key}/{instance_id}/act` — 在指定实例上直接触发绑定原子工具并返回 `refreshed_instance`。
- `POST /api/ontology/resolve-mentions` — 解析文本与 `refs` 中的 `@EntityKey:ID` / `@EntityKey:latest` 引用并生成实时上下文快照。
