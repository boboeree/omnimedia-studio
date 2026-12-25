/**
 * View: 🤖 Agent 与 Skill 编排台 (OmniSuperAgent 6-Sub-Agent Supervisor + Dual-Mode Tool & Skill Studio)
 *
 * Tab 0 (Default Hero): 👑 超级总控 Agent (6大专职子智能体协同 + 16大巨无霸接入点调度)
 * Tab 1: 💬 Agent 对话自主创作 (ReAct / Smart Intent Planner + Tool Trace Cards + Real Artifact Previews)
 * Tab 2: 🛠️ 全量基础能力 Tool 注册表 (40 Tools across 6 categories, JSON Schema Traditional Runner, OpenAI/MCP Manifest Export)
 * Tab 3: 🧩 Skill 技能库与自定义 SKILL.md (Creator Built-in + khazix-skills + User Custom SKILL.md CRUD & Dual-Mode Execution)
 */

import { api } from '../api.js';
import { getState, asList } from '../store.js';
import {
  esc,
  safeUrl,
  toast,
  fmtDate,
  copyPlainText,
  renderEmpty,
  renderLoading,
  normalizeArray,
  normalizeObj,
  renderWorkflowFooter,
  bindWorkflowFooter,
} from '../ui.js';

const TOOL_CATEGORIES = [
  ['', '全部 6 大能力域'],
  ['signal_ingestion', '信号与情报采集'],
  ['media_harvesting', '视频与B-Roll采集'],
  ['research_replication', '深研与爆款拆解'],
  ['editorial_visuals', '深度图文与数据图表'],
  ['av_nle_production', '多轨视频·播客·剪映'],
  ['scheduling_distribution', 'A/B标题·日历·五端发布'],
];

const DEFAULT_SUB_AGENTS = [
  {
    id: 'signal_scout',
    icon: '🕵️',
    short_name: '情报猎手',
    name: '情报与趋势猎手 Agent',
    role: '抓取 AIHOT 双评情报、16 源热榜、创作者订阅池与纯净网页正文',
    giants: ['RSSHub', 'WeWe-RSS', 'MediaCrawler', 'Crawl4AI'],
    tools: ['fetch_hot_trends', 'list_aihot_signals', 'extract_clean_webpage'],
  },
  {
    id: 'footage_harvester',
    icon: '🎬',
    short_name: '素材捕手',
    name: '素材与空镜捕手 Agent',
    role: '调度 yt-dlp 1755+ 站提取、15 平台无水印解析、免版权空镜检索与智能镜头切片',
    giants: ['yt-dlp SDK', 'Douyin-TikTok-API', 'ComfyUI'],
    tools: ['probe_video_url', 'search_broll_footage', 'slice_broll_shots'],
  },
  {
    id: 'viral_strategist',
    icon: '🧬',
    short_name: '反同质化总编',
    name: '爆款拆解与反同质化总编 Agent',
    role: '执行 STORM 三专家交叉提问深研、爆款钩子逆向与人设经历去 AI 味审计',
    giants: ['Stanford STORM', 'GPT-Researcher', 'khazix-skills'],
    tools: ['run_storm_deep_research', 'disassemble_viral_article', 'audit_originality'],
  },
  {
    id: 'editorial_director',
    icon: '✍️',
    short_name: '图文图表主编',
    name: '深度图文与数据图表主编 Agent',
    role: '编撰深度公众号长文、编译 100% 内联 CSS 排版、渲染高清对比图/流程图与 3:4 组图',
    giants: ['doocs/md', 'md2card', 'VisualCharts'],
    tools: ['generate_deep_article', 'render_comparison_bar_chart', 'slice_xiaohongshu_cards'],
  },
  {
    id: 'av_nle_producer',
    icon: '🎙️',
    short_name: '播客剪映制片人',
    name: '音视频·双人播客·剪映制片人 Agent',
    role: '合成多轨短视频、阿泽×知夏双人声波播客、数字人角标 PiP 与剪映专业版 .zip 草稿',
    giants: ['MoneyPrinterTurbo', 'Podcastfy', 'CosyVoice', 'MuseTalk', 'pyJianYingDraft'],
    tools: ['render_dual_host_podcast', 'compose_short_video', 'export_jianying_pro_draft'],
  },
  {
    id: 'growth_publisher',
    icon: '🚀',
    short_name: '矩阵排期运营官',
    name: '矩阵增长与排期运营官 Agent',
    role: '测算爆款 A/B 标题 CTR、编排五阶段内容日历、五端广告法合规体检与发布包导出',
    giants: ['Postiz', 'social-auto-upload', 'Dify', 'n8n'],
    tools: ['generate_ab_ctr_titles', 'schedule_content_calendar', 'validate_five_platforms'],
  },
];

const SUPER_MISSION_PRESETS = [
  {
    label: '🔥 六专员全链路一体化战役（深研+图文+图表+播客/视频+排期）',
    profile: 'full_omnimedia',
    prompt: '围绕「AI一人自媒体如何融合开源巨无霸搭建日更五端矩阵」启动六大子智能体协同：执行深研、生成数据对比图、爆款A/B标题并排入内容日历',
  },
  {
    label: '📊 深度图文 + 数据图表 + 小红书 3:4 图卡战役',
    profile: 'editorial_and_charts',
    prompt: '拆解「开源大模型降价潮下的算力成本账」，产出公众号深度长文、成本对比柱状图、SOP流程图与小红书3:4切片',
  },
  {
    label: '🎙️ 阿泽×知夏双人播客 + 剪映专业版多轨草稿战役',
    profile: 'podcast_and_jianying',
    prompt: '把今日高分AI前沿情报转化为一期「阿泽×知夏」犀利追问双人对话播客，并导出可二次精剪的剪映专业版草稿',
  },
  {
    label: '🚀 爆款标题 A/B 预测 + 五端合规体检 + 日历排期战役',
    profile: 'matrix_growth_pack',
    prompt: '为当前主力选题生成4类高点击率A/B备选标题，挑选冠军标题完成五端合规校验并登记到内容日历待审校列',
  },
];

const QUICK_AGENT_GOALS = [
  '帮我围绕AI一人自媒体工作流生成一组爆款A/B标题、一张对比柱状图并排入内容日历',
  '抓取最新AI前沿精选情报，执行STORM三视角深研并写一篇公众号深度长文与3:4图卡',
  '围绕开源大模型降价潮生成一期「阿泽×知夏」双人对话播客并导出剪映专业版草稿',
  '检索科技算力机房免版权B-Roll空镜素材并创建一个9:16多轨短视频工程',
];

let root = null;
let appCtx = null;
let activeTab = 'super'; // 'super' | 'chat' | 'tools' | 'skills'
let subAgentsRoster = [...DEFAULT_SUB_AGENTS];
let completedSubAgentIds = new Set();
let lastSuperMissionResult = null;
let toolsList = [];
let skillsList = [];
let sessionsList = [];
let activeSessionId = null;
let activeMessages = [];
let selectedTool = null;
let filterToolCat = '';
let filterToolQ = '';
let filterSkillSource = '';

function toMediaUrl(pathOrUrl) {
  const s = String(pathOrUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('/media/') || s.startsWith('http://') || s.startsWith('https://')) return s;
  const idx = s.indexOf('/storage/');
  if (idx !== -1) return `/media/${s.slice(idx + '/storage/'.length)}`;
  if (s.startsWith('storage/')) return `/media/${s.slice('storage/'.length)}`;
  return s.startsWith('/') ? s : `/${s}`;
}

export async function mount(container, ctx, payload = null) {
  root = container;
  appCtx = ctx;

  root.innerHTML = `
    <div class="view-header">
      <div class="view-header-copy">
        <div class="view-kicker">OMNI SUPER AGENT · 6 SPECIALIST SUB-AGENTS, 40 TOOLS & 16 GIANT CONNECTORS</div>
        <h1>Agent 与 Skill 编排台</h1>
        <p class="view-lead">由<strong>超级总控自媒体 Agent (Chief Media Officer)</strong> 统领 6 大专职子智能体、40 项基础能力 Tools、可组合 <code>SKILL.md</code> 与 16 大开源巨无霸接入点；支持总控协同、ReAct 对话与传统确定性单步直调。</p>
      </div>
      <div class="btn-group">
        <button id="ag-btn-go-connectors" class="btn btn-secondary" type="button">🔌 16大巨无霸接入点</button>
        <button id="ag-btn-refresh-all" class="btn btn-secondary" type="button">↻ 刷新注册表</button>
        <button id="ag-btn-export-mcp-top" class="btn btn-primary" type="button">📦 导出 OpenAI / MCP Manifest</button>
      </div>
    </div>

    <!-- Live Agent Architecture Summary KPIs -->
    <div id="ag-summary-strip" class="kpi-strip">
      <div class="kpi-cell"><div class="kpi-label">专职子智能体 / 巨无霸接入</div><div id="ag-kpi-subagents" class="kpi-value accent">6 Agents · 16 Giants</div></div>
      <div class="kpi-cell"><div class="kpi-label">已注册基础能力 Tools</div><div id="ag-kpi-tools" class="kpi-value">40</div></div>
      <div class="kpi-cell"><div class="kpi-label">可执行与行业 Skills</div><div id="ag-kpi-skills" class="kpi-value ok">9+</div></div>
      <div class="kpi-cell"><div class="kpi-label">会话 / Tool 累计调用</div><div id="ag-kpi-runs" class="kpi-value">0 / 0</div></div>
    </div>

    <!-- MCP / OpenAI Manifest Drawer -->
    <div id="ag-manifest-drawer" class="panel stack-sm mb-md hidden">
      <div class="row-between">
        <div>
          <strong style="font-size:13.5px;">OpenAI Function-Calling & Model Context Protocol (MCP) Manifest</strong>
          <span class="muted small">（可直接接入 Claude Desktop、Cursor、Dify 或外部 Agent 客户端）</span>
        </div>
        <div class="btn-group">
          <button id="ag-btn-copy-manifest" class="btn btn-xs btn-primary" type="button">复制 JSON</button>
          <button id="ag-btn-dl-manifest" class="btn btn-xs btn-secondary" type="button">下载 mcp_manifest.json</button>
          <button id="ag-btn-close-manifest" class="btn btn-xs btn-ghost" type="button">收起</button>
        </div>
      </div>
      <pre id="ag-manifest-pre" class="scraped-preview mono" style="max-height:220px;margin:0;"></pre>
    </div>

    <!-- 4 Subtabs (Hero Default = Super Agent!) -->
    <div class="subtabs" id="ag-subtabs" role="tablist">
      <button class="subtab active" data-agtab="super" type="button">👑 超级总控 Agent (6大专职子智能体协同)</button>
      <button class="subtab" data-agtab="chat" type="button">💬 Agent 对话自主创作</button>
      <button class="subtab" data-agtab="tools" type="button">🛠️ 全量基础能力 Tool 注册表 (传统直调 & MCP)</button>
      <button class="subtab" data-agtab="skills" type="button">🧩 Skill 技能库与自定义 SKILL.md</button>
    </div>

    <!-- Tab 0 (Default Hero): OmniSuperAgent Hierarchical Multi-Agent Supervisor -->
    <div id="ag-pane-super" class="stack-md">
      <!-- Super Mission Composer -->
      <div class="panel stack-sm">
        <div class="row-between">
          <div>
            <h2 class="panel-title">👑 超级总控 Agent 战役指挥台 (Chief Media Officer Supervisor)</h2>
            <p class="panel-sub">下达一个高层级自媒体战役目标，总控 Agent 将自动拆解任务并委派给下方 6 大专职子智能体与 16 大巨无霸组件协同交付。</p>
          </div>
          <span class="badge badge-accent">Hierarchical Multi-Agent</span>
        </div>

        <div class="row-wrap" style="gap:6px;">
          <span class="muted small">一键填入总控战役预设：</span>
          <div class="chip-bar" id="ag-super-presets">
            ${SUPER_MISSION_PRESETS.map(
              (p, idx) => `<button type="button" class="chip" data-super-preset="${idx}">${esc(p.label)}</button>`
            ).join('')}
          </div>
        </div>

        <form id="ag-super-form" class="stack-sm">
          <div class="autopilot-input-row">
            <input
              id="ag-super-prompt"
              class="autopilot-main-input"
              type="text"
              placeholder="输入总控自媒体战役指令（如：围绕某选题自动深研、出公众号+数据对比图+双人播客+爆款A/B标题并排入日历）..."
              value="${esc(
                getState().activeTopic
                  ? `围绕「${getState().activeTopic}」调度专职子智能体完成深研、数据对比图、爆款A/B标题并排入内容日历`
                  : SUPER_MISSION_PRESETS[0].prompt
              )}"
              required
            />
            <button id="ag-btn-run-super" class="btn btn-primary btn-lg" type="submit">👑 启动超级总控协同战役</button>
          </div>

          <div class="row-between">
            <div class="row-wrap" style="gap:10px;">
              <span class="muted small">交付规格档案</span>
              <select id="ag-super-profile" class="select select-sm" style="width:225px;">
                <option value="full_omnimedia">全链路六专员协同 (Full OmniMedia)</option>
                <option value="editorial_and_charts">深研 + 深度图文 + 图表 + 3:4卡</option>
                <option value="podcast_and_jianying">双人播客 + 短视频 + 剪映草稿</option>
                <option value="matrix_growth_pack">A/B标题 + 五端合规 + 日历排期</option>
              </select>
              <label class="check-row">
                <input id="ag-super-prefer-ext" type="checkbox" checked />
                <span>优先调度已连接巨无霸远程接入点 (Auto-Hybrid 自动原生回退)</span>
              </label>
            </div>
            <span class="muted small">目标五端：公众号 · 小红书 · 抖音 · 视频号 · B站</span>
          </div>
        </form>
      </div>

      <!-- 6 Specialist Sub-Agents Roster Grid -->
      <div id="ag-subagents-grid" class="subagent-grid"></div>

      <!-- Super Mission Delegation Trace, Connector Routings & Deliverables -->
      <div id="ag-super-result"></div>
    </div>

    <!-- Tab 1: Conversational Agent Mode -->
    <div id="ag-pane-chat" class="hidden">
      <div class="split-left-rail">
        <div class="stack-md">
          <div class="panel panel-tight stack-sm">
            <div class="row-between">
              <h2 class="panel-title">Agent 会话历史</h2>
              <button id="ag-btn-new-session" class="btn btn-xs btn-primary" type="button">+ 新建会话</button>
            </div>
            <div id="ag-sessions-box" class="prompt-list" style="max-height:240px;">${renderLoading('加载会话...')}</div>
          </div>

          <div class="panel panel-tight stack-sm">
            <div class="row-between">
              <h2 class="panel-title">最近 Tool 执行轨迹</h2>
              <button id="ag-btn-reload-logs" class="btn btn-xs btn-ghost" type="button">刷新</button>
            </div>
            <div id="ag-logs-box" style="max-height:240px;overflow-y:auto;">${renderLoading('加载日志...')}</div>
          </div>
        </div>

        <div class="panel stack-sm">
          <div class="row-wrap" style="gap:6px;">
            <span class="muted small">一键下达创作目标：</span>
            <div id="ag-goal-chips" class="chip-bar">
              ${QUICK_AGENT_GOALS.map(
                (g, i) =>
                  `<button type="button" class="chip" data-goal-idx="${i}" title="${esc(g)}"><span class="truncate" style="max-width:210px;">${esc(g)}</span></button>`
              ).join('')}
            </div>
          </div>

          <div id="ag-chat-thread" class="chat-thread"></div>

          <form id="ag-chat-form" class="stack-sm">
            <div class="row-between">
              <div class="row-wrap" style="gap:8px;">
                <span class="muted small">挂载 Skill 约束（可选）：</span>
                <select id="ag-chat-skill" class="select select-sm" style="width:240px;">
                  <option value="">🧠 自动自主规划 (Auto ReAct 40 Tools)</option>
                </select>
              </div>
              <span class="muted small mono">支持无 Key 智能确定性规划 & 在线 LLM Function-Calling</span>
            </div>
            <div class="autopilot-input-row">
              <input
                id="ag-chat-input"
                class="autopilot-main-input"
                type="text"
                placeholder="用自然语言告诉 Agent 你的目标（如：围绕某热点生成对比图表、A/B标题、公众号长文或双人播客）..."
                value="${esc(getState().activeTopic ? `请围绕「${getState().activeTopic}」生成爆款A/B标题、数据对比图并排入内容日历` : '')}"
                required
              />
              <button id="ag-btn-send" class="btn btn-primary btn-lg" type="submit">🚀 发送给 Agent 执行</button>
            </div>
          </form>
        </div>
      </div>
    </div>

    <!-- Tab 2: 40 Foundational Tools Registry & Traditional Direct Runner -->
    <div id="ag-pane-tools" class="hidden stack-md">
      <div class="panel panel-tight row-between">
        <div id="ag-tool-cat-chips" class="chip-bar">
          ${TOOL_CATEGORIES.map(
            ([k, lbl]) => `<button type="button" class="chip ${filterToolCat === k ? 'active' : ''}" data-tcat="${k}">${lbl}</button>`
          ).join('')}
        </div>
        <div class="row">
          <input id="ag-tool-search" class="input input-sm" style="width:190px;" placeholder="搜索 Tool 名称 / 描述..." />
        </div>
      </div>

      <div class="split-left-rail">
        <div class="panel panel-tight stack-sm">
          <div class="row-between">
            <h2 class="panel-title">基础能力 Tools</h2>
            <span id="ag-tools-count" class="badge badge-mono">0</span>
          </div>
          <div id="ag-tools-list" class="prompt-list" style="max-height:540px;">${renderLoading('加载全量 Tools...')}</div>
        </div>

        <div id="ag-tool-runner-panel" class="panel stack-sm">
          ${renderEmpty('点击左侧任意 Tool 检视 JSON Schema 参数并以传统确定性模式直接运行')}
        </div>
      </div>
    </div>

    <!-- Tab 3: Composable Skills Library & Custom SKILL.md Builder -->
    <div id="ag-pane-skills" class="hidden stack-md">
      <div class="panel panel-tight row-between">
        <div class="chip-bar" id="ag-skill-source-chips">
          <button type="button" class="chip active" data-ssrc="">全部 Skills</button>
          <button type="button" class="chip" data-ssrc="creator_builtin">内置可执行多工具流水线</button>
          <button type="button" class="chip" data-ssrc="khazix_industry">行业方法论 Skills</button>
          <button type="button" class="chip" data-ssrc="user_custom">自定义 SKILL.md</button>
        </div>
        <button id="ag-btn-toggle-new-skill" class="btn btn-sm btn-primary" type="button">+ 新建自定义 SKILL.md 技能</button>
      </div>

      <!-- Create Custom SKILL.md Form -->
      <div id="ag-new-skill-box" class="panel stack-sm hidden">
        <div class="panel-head panel-head-plain">
          <div>
            <h2 class="panel-title">注册自定义可组合技能 (SKILL.md + 绑定基础 Tools)</h2>
            <p class="panel-sub">勾选要串联的基础能力 Tools 并编写 SOP 指令，保存后既可「传统确定性流水线运行」也可「交由 Agent 智能运行」。</p>
          </div>
        </div>
        <form id="ag-custom-skill-form" class="stack-sm">
          <div class="grid-3">
            <div class="field">
              <label class="field-label">技能英文标识 (slug)</label>
              <input id="sk-slug" class="input input-sm mono" placeholder="如 tech_cost_breakdown" required />
            </div>
            <div class="field">
              <label class="field-label">技能中文名称</label>
              <input id="sk-display" class="input input-sm" placeholder="如 硬核成本拆解图文+日历流" required />
            </div>
            <div class="field">
              <label class="field-label">所属分类</label>
              <input id="sk-category" class="input input-sm" value="editorial_visuals" placeholder="分类" />
            </div>
          </div>
          <div class="field">
            <label class="field-label">一句话功能描述</label>
            <input id="sk-desc" class="input input-sm" placeholder="说明该技能解决什么创作场景..." required />
          </div>
          <div class="field">
            <label class="field-label">勾选绑定的基础能力 Tools（按勾选顺序构成确定性流水线）</label>
            <div id="sk-tools-checkboxes" class="tool-check-grid"></div>
          </div>
          <div class="field">
            <label class="field-label">SKILL.md 标准作业指令 (Markdown SOP)</label>
            <textarea id="sk-md" class="textarea textarea-mono" style="min-height:110px;"># 技能执行规范
1. 先收集一手事实与定量对比数据，拒绝空洞套话。
2. 生成结构化视觉图表或高点击 A/B 标题。
3. 输出可直接发布的成稿并登记排期。</textarea>
          </div>
          <div class="row-end">
            <button type="button" id="sk-btn-cancel" class="btn btn-sm btn-ghost">取消</button>
            <button type="submit" class="btn btn-sm btn-ok">💾 保存并注册 SKILL.md</button>
          </div>
        </form>
      </div>

      <div id="ag-skills-grid">${renderLoading('正在加载 Skill 技能库...')}</div>
    </div>

    <div id="ag-workflow-footer"></div>
  `;

  bindEvents();
  renderSubAgentsGrid();
  renderSuperResult();
  renderFooter();
  renderChatThread();

  await refreshAllRegistry();
  if (payload) applyPayload(payload);
}

export async function onActivate(ctx, payload = null) {
  await Promise.all([loadSummary(), loadSuperRoster(), loadSessions(), loadLogs()]);
  if (payload) applyPayload(payload);
}

function applyPayload(payload) {
  if (payload.tab) switchTab(payload.tab);
  if (payload.topic) {
    const superInp = root.querySelector('#ag-super-prompt');
    if (superInp) superInp.value = `围绕「${payload.topic}」调度专职子智能体完成深研、数据对比图、爆款A/B标题并排入内容日历`;
    const chatInp = root.querySelector('#ag-chat-input');
    if (chatInp && !chatInp.value.trim()) {
      chatInp.value = `请围绕「${payload.topic}」生成爆款A/B标题、数据对比图并排入内容日历`;
    }
  }
  if (payload.skill_name) {
    switchTab('chat');
    const sel = root.querySelector('#ag-chat-skill');
    if (sel) sel.value = payload.skill_name;
  }
}

function renderFooter() {
  const wfActions = [
    { label: '🔌 配置 16 大巨无霸组件接入点', view: 'connectors' },
    { label: '⚡ 切回传统一键全自动创作台', view: 'autopilot' },
    { label: '📅 查看内容日历排期成果 →', view: 'calendar', primary: true },
  ];
  const host = root.querySelector('#ag-workflow-footer');
  host.innerHTML = renderWorkflowFooter({
    step: 'SUPER AGENT & DUAL-MODE',
    copy: '超级总控 Agent 与 6 大子智能体产出的所有文章、图表、播客、视频、剪映草稿及日历卡片均同步写入统一数据库，随时可在顶部切换「🎛️ 传统工作台」精修。',
    actions: wfActions,
  });
  bindWorkflowFooter(host, appCtx, wfActions);
}

function switchTab(tab) {
  activeTab = ['super', 'chat', 'tools', 'skills'].includes(tab) ? tab : 'super';
  root.querySelectorAll('#ag-subtabs .subtab').forEach((b) => {
    b.classList.toggle('active', b.dataset.agtab === activeTab);
  });
  root.querySelector('#ag-pane-super').classList.toggle('hidden', activeTab !== 'super');
  root.querySelector('#ag-pane-chat').classList.toggle('hidden', activeTab !== 'chat');
  root.querySelector('#ag-pane-tools').classList.toggle('hidden', activeTab !== 'tools');
  root.querySelector('#ag-pane-skills').classList.toggle('hidden', activeTab !== 'skills');
}

function bindEvents() {
  root.querySelectorAll('#ag-subtabs .subtab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.agtab));
  });

  root.querySelector('#ag-btn-go-connectors').addEventListener('click', () => appCtx.goToView('connectors'));
  root.querySelector('#ag-btn-refresh-all').addEventListener('click', refreshAllRegistry);
  root.querySelector('#ag-btn-export-mcp-top').addEventListener('click', handleOpenMcpManifest);
  root.querySelector('#ag-btn-close-manifest').addEventListener('click', () => {
    root.querySelector('#ag-manifest-drawer').classList.add('hidden');
  });

  // Tab 0: Super Agent events
  root.querySelectorAll('[data-super-preset]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const p = SUPER_MISSION_PRESETS[Number(chip.dataset.superPreset)];
      if (!p) return;
      root.querySelector('#ag-super-prompt').value = p.prompt;
      root.querySelector('#ag-super-profile').value = p.profile;
    });
  });
  root.querySelector('#ag-super-form').addEventListener('submit', handleRunSuperMission);

  // Tab 1: Chat events
  root.querySelector('#ag-btn-new-session').addEventListener('click', handleCreateNewSession);
  root.querySelector('#ag-btn-reload-logs').addEventListener('click', loadLogs);
  root.querySelector('#ag-chat-form').addEventListener('submit', handleSendChat);
  root.querySelectorAll('[data-goal-idx]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const g = QUICK_AGENT_GOALS[Number(chip.dataset.goalIdx)];
      if (g) {
        root.querySelector('#ag-chat-input').value = g;
        root.querySelector('#ag-chat-input').focus();
      }
    });
  });

  // Tab 2: Tools filter events
  root.querySelectorAll('#ag-tool-cat-chips [data-tcat]').forEach((c) => {
    c.addEventListener('click', () => {
      filterToolCat = c.dataset.tcat;
      root.querySelectorAll('#ag-tool-cat-chips [data-tcat]').forEach((x) => x.classList.toggle('active', x === c));
      renderToolsList();
    });
  });
  root.querySelector('#ag-tool-search').addEventListener('input', (e) => {
    filterToolQ = e.target.value.trim().toLowerCase();
    renderToolsList();
  });

  // Tab 3: Skills filter & custom skill form
  root.querySelectorAll('#ag-skill-source-chips [data-ssrc]').forEach((c) => {
    c.addEventListener('click', () => {
      filterSkillSource = c.dataset.ssrc;
      root.querySelectorAll('#ag-skill-source-chips [data-ssrc]').forEach((x) => x.classList.toggle('active', x === c));
      renderSkillsGrid();
    });
  });
  root.querySelector('#ag-btn-toggle-new-skill').addEventListener('click', () => {
    root.querySelector('#ag-new-skill-box').classList.toggle('hidden');
  });
  root.querySelector('#sk-btn-cancel').addEventListener('click', () => {
    root.querySelector('#ag-new-skill-box').classList.add('hidden');
  });
  root.querySelector('#ag-custom-skill-form').addEventListener('submit', handleSaveCustomSkill);
}

async function refreshAllRegistry() {
  await Promise.all([loadSummary(), loadSuperRoster(), loadTools(), loadSkills(), loadSessions(), loadLogs()]);
}

/* ---------------- Tab 0: OmniSuperAgent & 6 Specialist Sub-Agents ---------------- */
async function loadSuperRoster() {
  try {
    const res = await api.agent.superRoster();
    const list = asList(res, ['sub_agents', 'specialists', 'agents', 'roster', 'items']);
    if (list.length) {
      subAgentsRoster = list.map((sa, idx) => {
        const def = DEFAULT_SUB_AGENTS.find((d) => d.id === (sa.id || sa.agent_id || sa.name)) || DEFAULT_SUB_AGENTS[idx] || {};
        return {
          id: sa.id || sa.agent_id || sa.name || def.id,
          icon: sa.icon || def.icon || '🤖',
          short_name: sa.short_name || sa.display_name || def.short_name || sa.name,
          name: sa.display_name || sa.title || sa.name || def.name,
          role: sa.description || sa.responsibility || sa.role || def.role || '',
          giants: normalizeArray(sa.giant_connectors || sa.connectors || sa.giants || def.giants),
          tools: normalizeArray(sa.bound_tools || sa.tools || def.tools),
        };
      });
      const giantsTotal = res.connectors_count ?? res.total_connectors ?? 16;
      const kpiEl = root.querySelector('#ag-kpi-subagents');
      if (kpiEl) kpiEl.textContent = `${subAgentsRoster.length} Agents · ${giantsTotal} Giants`;
    }
  } catch {
    // keep rich default 6 sub-agents
  }
  renderSubAgentsGrid();
}

function renderSubAgentsGrid(runningAll = false) {
  const box = root.querySelector('#ag-subagents-grid');
  if (!box) return;
  box.innerHTML = subAgentsRoster
    .map((sa) => {
      const isDone = completedSubAgentIds.has(sa.id);
      const cls = runningAll ? 'is-active' : isDone ? 'is-done' : '';
      return `
        <article class="subagent-card ${cls}">
          <div class="row-between">
            <span class="badge ${isDone ? 'badge-ok' : runningAll ? 'badge-accent' : 'badge-dark'}">${esc(sa.icon)} ${esc(
        sa.short_name || sa.id
      )}</span>
            <span class="muted small mono">${isDone ? '✓ 已完成委派' : runningAll ? '● 协同调度中' : esc(sa.id)}</span>
          </div>
          <strong style="font-size:13.5px;font-family:var(--font-serif);">${esc(sa.name)}</strong>
          <div class="muted small" style="line-height:1.45;">${esc(sa.role)}</div>

          <div class="row-wrap" style="gap:4px;margin-top:auto;padding-top:4px;">
            ${sa.giants
              .slice(0, 4)
              .map((g) => `<span class="badge badge-accent" style="font-size:10px;">🔌 ${esc(g)}</span>`)
              .join('')}
          </div>
          <div class="row-wrap" style="gap:4px;">
            ${sa.tools
              .slice(0, 3)
              .map((t) => `<span class="badge badge-mono" style="font-size:10px;">🛠️ ${esc(t)}</span>`)
              .join('')}
          </div>
        </article>
      `;
    })
    .join('');
}

async function handleRunSuperMission(e) {
  e.preventDefault();
  const prompt = root.querySelector('#ag-super-prompt').value.trim();
  if (!prompt) return;
  const deliverables_profile = root.querySelector('#ag-super-profile').value;
  const prefer_external_connectors = root.querySelector('#ag-super-prefer-ext').checked;
  const btn = root.querySelector('#ag-btn-run-super');

  btn.disabled = true;
  btn.textContent = '👑 总控 Agent 正在指挥 6 大子智能体协同执行...';
  completedSubAgentIds = new Set();
  renderSubAgentsGrid(true);

  try {
    const res = await api.agent.superMission({
      prompt,
      deliverables_profile,
      target_platforms: ['wechat_mp', 'xiaohongshu', 'douyin', 'wechat_channels', 'bilibili'],
      prefer_external_connectors,
      session_id: activeSessionId || undefined,
    });
    lastSuperMissionResult = res;
    if (res.session_id) activeSessionId = res.session_id;

    const activeIds = normalizeArray(res.active_sub_agents);
    const delegations = normalizeArray(res.sub_agent_delegations);
    completedSubAgentIds = new Set([
      ...activeIds,
      ...delegations.map((d) => d.sub_agent_id || d.agent_id || d.sub_agent || d.id).filter(Boolean),
    ]);
    renderSubAgentsGrid(false);
    renderSuperResult();
    toast('超级总控 Agent 已完成多子智能体协同交付！', 'ok');
    await Promise.all([appCtx.refreshOverview(), loadSummary(), loadSessions(), loadLogs()]);
  } catch (err) {
    renderSubAgentsGrid(false);
    toast(`总控战役执行失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '👑 启动超级总控协同战役';
  }
}

function renderSuperResult() {
  const box = root.querySelector('#ag-super-result');
  if (!box) return;
  if (!lastSuperMissionResult) {
    box.innerHTML = renderEmpty(
      '超级总控自媒体 Agent 待命中',
      '点击上方战役预设芯片或输入你的目标，点击「👑 启动超级总控协同战役」即可实时观测 6 大专职子智能体委派轨迹、16 大巨无霸组件混合路由状态与全套真实产出。'
    );
    return;
  }

  const r = lastSuperMissionResult;
  const delegations = normalizeArray(r.sub_agent_delegations);
  const routings = normalizeArray(r.connector_routings);
  const deliverables = normalizeArray(r.deliverables);
  const review = r.chief_editor_review;
  const reviewText =
    typeof review === 'string'
      ? review
      : review && typeof review === 'object'
      ? review.summary || review.verdict || review.comment || JSON.stringify(review)
      : '';

  box.innerHTML = `
    <div class="panel stack-md">
      <div class="row-between">
        <div>
          <span class="badge badge-ok">👑 总控协同交付完成</span>
          <h3 class="panel-title mt-sm">${esc(r.mission_title || '超级总控多智能体战役报告')}</h3>
        </div>
        <span class="badge badge-mono">激活 ${completedSubAgentIds.size || delegations.length} 位专职子智能体</span>
      </div>

      ${
        reviewText
          ? `
        <div class="agent-log-item role-polisher">
          <strong>📋 总编终审签发意见 (Chief Media Officer Review)</strong>
          <div class="small mt-sm">${esc(reviewText)}</div>
        </div>
      `
          : ''
      }

      ${
        routings.length
          ? `
        <div class="inner-tint stack-sm">
          <div class="row-between">
            <strong class="small">🔌 巨无霸组件混合路由轨迹 (Ecosystem Connector Routings)</strong>
            <button type="button" id="ag-super-jump-conn" class="btn btn-xs btn-ghost">管理接入点 →</button>
          </div>
          <div class="row-wrap" style="gap:6px;">
            ${routings
              .map(
                (rt) => `
              <span class="badge ${rt.routed_via === 'remote_endpoint' ? 'badge-accent' : 'badge-ok'} badge-mono">
                ${esc(rt.connector_id || rt.name)} · ${rt.routed_via === 'remote_endpoint' ? '⚡远程实例' : '🟢内置原生'}
              </span>
            `
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }

      ${
        delegations.length
          ? `
        <div class="stack-sm">
          <strong class="small">🤝 六大专职子智能体委派执行流水：</strong>
          ${delegations
            .map((d) => {
              const saId = d.sub_agent_id || d.agent_id || d.sub_agent || '';
              const meta = subAgentsRoster.find((x) => x.id === saId) || {};
              return `
                <div class="trace-step">
                  <div class="row-between">
                    <span><strong>${esc(meta.icon || '🤖')} ${esc(d.display_name || meta.name || saId)}</strong> ${
                d.tool_name ? `<code class="mono small">${esc(d.tool_name)}</code>` : ''
              }</span>
                    <span class="badge badge-ok badge-mono">${d.duration_ms !== undefined ? `${d.duration_ms}ms` : '✓ 完成'}</span>
                  </div>
                  <div class="small muted">${esc(d.summary || d.task || d.output_summary || '')}</div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
          : ''
      }

      ${r.reply_markdown ? `<div style="white-space:pre-wrap;font-size:13px;line-height:1.65;">${esc(r.reply_markdown)}</div>` : ''}

      ${deliverables.length ? renderDeliverablePills(deliverables) : ''}
    </div>
  `;

  box.querySelector('#ag-super-jump-conn')?.addEventListener('click', () => appCtx.goToView('connectors'));
  bindDeliverableJumps(box);
}

/* ---------------- Summary & MCP Manifest ---------------- */
async function loadSummary() {
  try {
    const s = await api.agent.summary();
    if (!s || typeof s !== 'object') return;
    const tCount = s.tools_count ?? s.total_tools ?? toolsList.length;
    const skCount = s.skills_count ?? s.total_skills ?? skillsList.length;
    const sessCount = s.sessions_count ?? s.total_sessions ?? sessionsList.length;
    const runCount = s.tool_runs_count ?? s.total_tool_runs ?? 0;
    if (tCount) root.querySelector('#ag-kpi-tools').textContent = String(tCount);
    if (skCount) root.querySelector('#ag-kpi-skills').textContent = String(skCount);
    root.querySelector('#ag-kpi-runs').textContent = `${sessCount} / ${runCount}`;
  } catch {
    // fallback updated when tools/skills load
  }
}

async function handleOpenMcpManifest() {
  const drawer = root.querySelector('#ag-manifest-drawer');
  const pre = root.querySelector('#ag-manifest-pre');
  drawer.classList.remove('hidden');
  pre.textContent = '正在生成 OpenAI Function-Calling 与 MCP Manifest...';
  try {
    const manifest = await api.agent.mcpManifest();
    const jsonText = JSON.stringify(manifest, null, 2);
    pre.textContent = jsonText;

    root.querySelector('#ag-btn-copy-manifest').onclick = async () => {
      const ok = await copyPlainText(jsonText);
      toast(ok ? '已复制完整 MCP / OpenAI Manifest JSON' : '复制失败', ok ? 'ok' : 'error');
    };
    root.querySelector('#ag-btn-dl-manifest').onclick = () => {
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'omnimedia_mcp_tools_manifest.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    };
  } catch (err) {
    pre.textContent = `加载 Manifest 失败: ${err.message}`;
  }
}

/* ---------------- Tab 1: Sessions, Logs & Conversational ReAct Agent ---------------- */
async function loadSessions() {
  const box = root.querySelector('#ag-sessions-box');
  try {
    const res = await api.agent.sessions(25);
    sessionsList = asList(res, ['sessions', 'items', 'data']);
    if (!sessionsList.length) {
      box.innerHTML = `<div class="muted small" style="padding:14px;">尚无历史会话，直接在右侧发送目标将自动建立会话。</div>`;
      return;
    }
    if (!activeSessionId) {
      activeSessionId = sessionsList[0].id || sessionsList[0].session_id;
      await selectSession(activeSessionId, false);
    }
    renderSessionsList();
  } catch {
    box.innerHTML = `<div class="muted small" style="padding:14px;">发送首条消息自动开启新会话</div>`;
  }
}

function renderSessionsList() {
  const box = root.querySelector('#ag-sessions-box');
  if (!box || !sessionsList.length) return;
  box.innerHTML = sessionsList
    .map((s) => {
      const sid = s.id || s.session_id;
      return `
        <button type="button" class="prompt-item ${String(activeSessionId) === String(sid) ? 'active' : ''}" data-sess-id="${esc(sid)}">
          <div class="truncate" style="font-size:12.5px;font-weight:600;">${esc(s.title || `会话 #${sid}`)}</div>
          <div class="muted small mono">${fmtDate(s.updated_at || s.created_at)}</div>
        </button>
      `;
    })
    .join('');

  box.querySelectorAll('[data-sess-id]').forEach((btn) => {
    btn.addEventListener('click', () => selectSession(btn.dataset.sessId, true));
  });
}

async function selectSession(sessionId, rerenderList = true) {
  activeSessionId = sessionId;
  if (rerenderList) renderSessionsList();
  try {
    const res = await api.agent.getSession(sessionId);
    const sess = res.session || res;
    activeMessages = asList(sess.messages || res.messages, ['messages', 'items']);
    renderChatThread();
  } catch {
    // keep current thread
  }
}

async function handleCreateNewSession() {
  try {
    const res = await api.agent.createSession({ title: getState().activeTopic || '新 Agent 创作会话' });
    const sess = res.session || res;
    activeSessionId = sess.id || sess.session_id || null;
    activeMessages = [];
    renderChatThread();
    await loadSessions();
    toast('已开启新 Agent 会话', 'ok', 1800);
  } catch {
    activeSessionId = null;
    activeMessages = [];
    renderChatThread();
  }
}

async function loadLogs() {
  const box = root.querySelector('#ag-logs-box');
  if (!box) return;
  try {
    const res = await api.agent.logs(15);
    const logs = asList(res, ['logs', 'runs', 'items', 'data']);
    if (!logs.length) {
      box.innerHTML = `<div class="muted small" style="padding:10px;">暂无 Tool 调用记录</div>`;
      return;
    }
    box.innerHTML = logs
      .map(
        (l) => `
      <div class="inner-section small" style="padding:7px 4px;">
        <div class="row-between">
          <strong class="mono">${esc(l.tool_name)}</strong>
          <span class="badge ${l.status === 'failed' || l.status === 'error' ? 'badge-danger' : 'badge-ok'} badge-mono">${
          l.duration_ms ? `${l.duration_ms}ms` : esc(l.mode || 'ok')
        }</span>
        </div>
        <div class="muted truncate">${esc(l.mode || 'agent')} · ${fmtDate(l.created_at)}</div>
      </div>
    `
      )
      .join('');
  } catch {
    box.innerHTML = `<div class="muted small" style="padding:10px;">等待首次 Tool 调用</div>`;
  }
}

function renderChatThread() {
  const box = root.querySelector('#ag-chat-thread');
  if (!box) return;
  if (!activeMessages.length) {
    box.innerHTML = `
      <div class="empty-state" style="margin:auto 0;">
        <strong>🤖 OmniMedia ReAct Agent 已就绪（可调度全站 40 项生产工具与 16 大巨无霸组件）</strong>
        <div>点击上方任意「一键创作目标」芯片或输入你的需求，Agent 将自动拆解步骤、调用真实引擎并在下方直接呈现生成的图表、文章、视频、剪映草稿或日历卡片。</div>
      </div>
    `;
    return;
  }

  box.innerHTML = activeMessages
    .map((m) => {
      const role = m.role || 'assistant';
      if (role === 'user') {
        return `
          <div class="chat-turn role-user">
            <div class="row-between">
              <span class="badge badge-dark">创作者指令</span>
              <span class="muted small mono">${fmtDate(m.created_at)}</span>
            </div>
            <div style="font-size:13.5px;font-weight:600;">${esc(m.content || m.prompt || '')}</div>
          </div>
        `;
      }

      const meta = normalizeObj(m.metadata || m.metadata_json || m);
      const plan = normalizeArray(m.plan || meta.plan);
      const traces = normalizeArray(m.tool_traces || meta.tool_traces || m.tool_calls);
      const deliverables = normalizeArray(m.deliverables || meta.deliverables);
      const engineBadge = m.engine_mode || meta.engine_mode || 'Smart ReAct Planner';
      const replyText = m.reply_markdown || m.content || '';

      return `
        <div class="chat-turn role-assistant">
          <div class="row-between">
            <div class="row-wrap" style="gap:6px;">
              <span class="badge badge-accent">🤖 Agent 执行报告</span>
              <span class="badge badge-mono">${esc(engineBadge)}</span>
              ${traces.length ? `<span class="badge badge-ok badge-mono">调用 ${traces.length} 个 Tool</span>` : ''}
            </div>
            <span class="muted small mono">${fmtDate(m.created_at)}</span>
          </div>

          ${
            plan.length
              ? `
            <div class="row-wrap" style="gap:5px;">
              <span class="muted small">🧠 规划链路:</span>
              ${plan
                .map(
                  (p, idx) =>
                    `<span class="badge badge-mono">${idx + 1}. ${esc(typeof p === 'string' ? p : p.tool_name || p.tool || p.step || '')}</span>`
                )
                .join(' → ')}
            </div>
          `
              : ''
          }

          ${
            traces.length
              ? `
            <div class="trace-list">
              ${traces
                .map((tr) => {
                  const ok = tr.status !== 'error' && tr.status !== 'failed' && tr.ok !== false;
                  const argsStr = typeof tr.arguments === 'string' ? tr.arguments : JSON.stringify(tr.arguments || tr.args || {});
                  const summaryStr =
                    tr.summary ||
                    tr.result_preview ||
                    (typeof tr.result === 'string' ? tr.result : JSON.stringify(tr.result || '').slice(0, 220));
                  return `
                    <div class="trace-step">
                      <div class="row-between">
                        <span class="mono"><strong>🛠️ ${esc(tr.tool_name || tr.tool)}</strong></span>
                        <span class="badge ${ok ? 'badge-ok' : 'badge-danger'} badge-mono">${
                    tr.duration_ms !== undefined ? `${tr.duration_ms}ms` : ok ? '✓ 成功' : '× 异常'
                  }</span>
                      </div>
                      <div class="muted small mono truncate" title="${esc(argsStr)}">参数: ${esc(argsStr.slice(0, 140))}</div>
                      ${summaryStr ? `<div class="small" style="color:var(--ink-secondary);">结果: ${esc(String(summaryStr).slice(0, 220))}</div>` : ''}
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
              : ''
          }

          ${replyText ? `<div style="white-space:pre-wrap;font-size:13px;line-height:1.65;color:var(--ink-primary);">${esc(replyText)}</div>` : ''}

          ${deliverables.length ? renderDeliverablePills(deliverables) : ''}
        </div>
      `;
    })
    .join('');

  box.scrollTop = box.scrollHeight;
  bindDeliverableJumps(box);
}

function renderDeliverablePills(deliverables) {
  return `
    <div class="inner-tint stack-sm">
      <strong class="small">🎁 本轮生成真实产物直达：</strong>
      <div class="row-wrap" style="gap:8px;">
        ${deliverables
          .map((d) => {
            const url = toMediaUrl(d.url || d.media_url || d.image_url || d.zip_url || d.path || '');
            const label = d.title || d.label || d.kind || d.type || '产物';
            const isImg = /\.(png|jpg|jpeg|webp)$/i.test(url);
            const isZipOrMedia = /\.(zip|mp4|mp3)$/i.test(url);
            if (d.article_id) {
              return `<button type="button" class="btn btn-xs btn-primary" data-ag-jump="editorial" data-ag-id="${d.article_id}">✍️ 查看图文 #${d.article_id} →</button>`;
            }
            if (d.video_project_id || d.project_id) {
              const pid = d.video_project_id || d.project_id;
              return `<button type="button" class="btn btn-xs btn-primary" data-ag-jump="video" data-ag-id="${pid}">🎬 查看视频工程 #${pid} →</button>`;
            }
            if (d.calendar_id || d.kind === 'calendar') {
              return `<button type="button" class="btn btn-xs btn-ok" data-ag-jump="calendar">📅 打开内容日历查看 →</button>`;
            }
            if (isImg && url) {
              return `<a href="${safeUrl(url)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:6px;" class="btn btn-xs btn-secondary">🖼️ ${esc(
                label
              )}</a>`;
            }
            if (isZipOrMedia && url) {
              return `<a href="${safeUrl(url)}" download class="btn btn-xs btn-ok">⬇️ 下载 ${esc(label)}</a>`;
            }
            return url
              ? `<a href="${safeUrl(url)}" target="_blank" rel="noopener" class="btn btn-xs btn-secondary">${esc(label)}</a>`
              : `<span class="badge badge-ok">${esc(label)}</span>`;
          })
          .join('')}
      </div>
      ${deliverables
        .filter((d) => /\.(png|jpg|jpeg|webp)$/i.test(toMediaUrl(d.url || d.image_url || d.path || '')))
        .slice(0, 2)
        .map((d) => {
          const u = toMediaUrl(d.url || d.image_url || d.path);
          return `<img src="${safeUrl(u)}" alt="${esc(d.title || '生成图表')}" style="max-height:190px;border-radius:6px;border:1px solid var(--line-subtle);object-fit:contain;background:#fff;" />`;
        })
        .join('')}
    </div>
  `;
}

function bindDeliverableJumps(container) {
  container.querySelectorAll('[data-ag-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.agJump;
      const id = Number(btn.dataset.agId || 0);
      if (v === 'editorial') appCtx.goToView('editorial', id ? { article_id: id } : null);
      else if (v === 'video') appCtx.goToView('video', id ? { project_id: id } : null);
      else appCtx.goToView(v);
    });
  });
}

async function handleSendChat(e) {
  e.preventDefault();
  const inp = root.querySelector('#ag-chat-input');
  const prompt = inp.value.trim();
  if (!prompt) return;

  const skill_name = root.querySelector('#ag-chat-skill').value || undefined;
  const btn = root.querySelector('#ag-btn-send');

  activeMessages.push({ role: 'user', content: prompt, created_at: new Date().toISOString() });
  renderChatThread();
  inp.value = '';
  btn.disabled = true;
  btn.textContent = '🤖 Agent 正在规划并调用工具...';

  try {
    const res = await api.agent.chat({
      prompt,
      session_id: activeSessionId || undefined,
      skill_name,
      max_steps: 6,
    });
    if (res.session_id) activeSessionId = res.session_id;

    activeMessages.push({
      role: 'assistant',
      engine_mode: res.engine_mode,
      plan: res.plan,
      tool_traces: res.tool_traces,
      deliverables: res.deliverables,
      reply_markdown: res.reply_markdown || res.reply || res.content || '已完成工具调用。',
      created_at: new Date().toISOString(),
    });
    renderChatThread();
    toast('Agent 已完成多工具规划与执行！', 'ok');
    await Promise.all([appCtx.refreshOverview(), loadSummary(), loadSessions(), loadLogs()]);
  } catch (err) {
    activeMessages.push({
      role: 'assistant',
      engine_mode: 'error',
      reply_markdown: `执行遇到问题: ${err.message}`,
      created_at: new Date().toISOString(),
    });
    renderChatThread();
    toast(`Agent 执行失败: ${err.message}`, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 发送给 Agent 执行';
  }
}

/* ---------------- Tab 2: Foundational Tools Registry & Traditional Direct Runner ---------------- */
async function loadTools() {
  try {
    const res = await api.agent.tools();
    toolsList = asList(res, ['tools', 'items', 'data']);
    root.querySelector('#ag-tools-count').textContent = `${toolsList.length} 个`;
    if (toolsList.length) {
      root.querySelector('#ag-kpi-tools').textContent = String(toolsList.length);
      if (!selectedTool) selectedTool = toolsList[0];
    }
    renderToolsList();
    renderToolCheckboxesForSkillForm();
    if (selectedTool) renderToolRunner(selectedTool);
  } catch (err) {
    root.querySelector('#ag-tools-list').innerHTML = renderEmpty('加载 Tool 注册表失败', err.message);
  }
}

function renderToolsList() {
  const box = root.querySelector('#ag-tools-list');
  if (!box) return;
  const filtered = toolsList.filter((t) => {
    if (filterToolCat && t.category !== filterToolCat) return false;
    if (filterToolQ) {
      const hay = `${t.name} ${t.display_name} ${t.description} ${t.package_name}`.toLowerCase();
      if (!hay.includes(filterToolQ)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    box.innerHTML = renderEmpty('无匹配的 Tool');
    return;
  }

  box.innerHTML = filtered
    .map(
      (t) => `
    <button type="button" class="prompt-item ${selectedTool?.name === t.name ? 'active' : ''}" data-tool-name="${esc(t.name)}">
      <div class="row-between">
        <span class="prompt-item-name">${esc(t.display_name || t.name)}</span>
        <span class="badge" style="font-size:10px;">${esc(t.category || 'core')}</span>
      </div>
      <div class="muted small mono truncate">${esc(t.name)}</div>
    </button>
  `
    )
    .join('');

  box.querySelectorAll('[data-tool-name]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = toolsList.find((x) => x.name === btn.dataset.toolName);
      if (found) {
        selectedTool = found;
        renderToolsList();
        renderToolRunner(found);
      }
    });
  });
}

function buildDefaultArgsFromSchema(schema) {
  const props = normalizeObj(schema?.properties);
  const out = {};
  Object.entries(props).forEach(([k, spec]) => {
    if (spec.default !== undefined) {
      out[k] = spec.default;
    } else if (k.includes('topic') || k.includes('query') || k.includes('title')) {
      out[k] = getState().activeTopic || 'AI 一人自媒体高信噪比工作流';
    } else if (spec.type === 'integer' || spec.type === 'number') {
      out[k] = k.includes('limit') ? 5 : 1;
    } else if (spec.type === 'boolean') {
      out[k] = true;
    } else if (spec.type === 'array') {
      out[k] = [];
    } else {
      out[k] = '';
    }
  });
  return out;
}

function renderToolRunner(tool) {
  const panel = root.querySelector('#ag-tool-runner-panel');
  if (!panel || !tool) return;
  const schema = normalizeObj(tool.parameters_schema || tool.schema);
  const props = normalizeObj(schema.properties);
  const defaultArgs = buildDefaultArgsFromSchema(schema);
  const tradView = tool.traditional_view || 'autopilot';

  panel.innerHTML = `
    <div class="row-between">
      <div>
        <div class="row-wrap" style="gap:6px;">
          <span class="badge badge-accent badge-mono">${esc(tool.category || 'tool')}</span>
          ${tool.package_name ? `<span class="badge badge-mono">${esc(tool.package_name)}</span>` : ''}
          ${tool.traditional_api ? `<span class="badge badge-mono">${esc(tool.traditional_api)}</span>` : ''}
        </div>
        <h2 class="panel-title mt-sm">${esc(tool.display_name || tool.name)} <code class="mono">${esc(tool.name)}</code></h2>
        <p class="panel-sub">${esc(tool.description || '')}</p>
      </div>
      <button id="ag-btn-jump-trad" class="btn btn-sm btn-secondary" type="button">🎛️ 跳转对应传统视图 →</button>
    </div>

    ${
      Object.keys(props).length
        ? `
      <div class="inner-tint stack-sm">
        <strong class="small">Schema 参数快捷填写（自动同步下方 JSON）：</strong>
        <div class="grid-2">
          ${Object.entries(props)
            .slice(0, 6)
            .map(
              ([k, spec]) => `
            <div class="field">
              <label class="field-label">
                <span class="mono">${esc(k)}</span>
                <span class="field-hint">${esc(spec.type || 'string')}</span>
              </label>
              <input
                class="input input-sm"
                data-schema-key="${esc(k)}"
                data-schema-type="${esc(spec.type || 'string')}"
                value="${esc(typeof defaultArgs[k] === 'object' ? JSON.stringify(defaultArgs[k]) : String(defaultArgs[k] ?? ''))}"
                placeholder="${esc(spec.description || k)}"
              />
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `
        : ''
    }

    <div class="field">
      <label class="field-label">
        <span>调用参数 JSON (Arguments)</span>
        <span class="field-hint">mode = "traditional" 确定性直调</span>
      </label>
      <textarea id="ag-tool-args-area" class="textarea textarea-mono" style="min-height:105px;">${esc(
        JSON.stringify(defaultArgs, null, 2)
      )}</textarea>
    </div>

    <div class="row-between">
      <button id="ag-btn-run-tool" class="btn btn-primary" type="button">▶️ 传统模式直接运行 (Run Tool)</button>
      <span id="ag-tool-run-meta" class="muted small mono"></span>
    </div>

    <div id="ag-tool-result-box" class="hidden"></div>
  `;

  panel.querySelector('#ag-btn-jump-trad').addEventListener('click', () => {
    const viewKey = String(tradView).replace(/^#?view-/, '').replace(/^#?nav-/, '');
    appCtx.goToView(viewKey || 'autopilot');
  });

  panel.querySelectorAll('[data-schema-key]').forEach((inp) => {
    inp.addEventListener('input', () => {
      try {
        const cur = JSON.parse(panel.querySelector('#ag-tool-args-area').value || '{}');
        const k = inp.dataset.schemaKey;
        const t = inp.dataset.schemaType;
        if (t === 'integer' || t === 'number') cur[k] = Number(inp.value || 0);
        else if (t === 'boolean') cur[k] = inp.value === 'true' || inp.value === '1';
        else if (t === 'array' || t === 'object') cur[k] = JSON.parse(inp.value);
        else cur[k] = inp.value;
        panel.querySelector('#ag-tool-args-area').value = JSON.stringify(cur, null, 2);
      } catch {
        // ignore intermediate parse errors
      }
    });
  });

  panel.querySelector('#ag-btn-run-tool').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    let parsedArgs = {};
    try {
      parsedArgs = JSON.parse(panel.querySelector('#ag-tool-args-area').value || '{}');
    } catch (err) {
      toast(`JSON 参数格式错误: ${err.message}`, 'error');
      return;
    }

    btn.disabled = true;
    btn.textContent = '执行中...';
    const metaEl = panel.querySelector('#ag-tool-run-meta');
    const resBox = panel.querySelector('#ag-tool-result-box');
    try {
      const out = await api.agent.invokeTool(tool.name, {
        arguments: parsedArgs,
        mode: 'traditional',
      });
      const dur = out.duration_ms !== undefined ? `${out.duration_ms} ms` : '完成';
      metaEl.textContent = `✓ 执行成功 · 耗时 ${dur}`;
      const resultPayload = out.result !== undefined ? out.result : out;
      const mediaPreviewUrl = toMediaUrl(
        resultPayload?.url || resultPayload?.image_url || resultPayload?.media_url || resultPayload?.video_url || ''
      );

      resBox.classList.remove('hidden');
      resBox.innerHTML = `
        <div class="stack-sm">
          ${
            /\.(png|jpg|jpeg|webp)$/i.test(mediaPreviewUrl)
              ? `<img src="${safeUrl(mediaPreviewUrl)}" alt="Tool 产出预览" style="max-height:220px;object-fit:contain;border-radius:6px;border:1px solid var(--line-subtle);background:#fff;" />`
              : ''
          }
          <pre class="scraped-preview mono" style="max-height:260px;margin:0;">${esc(JSON.stringify(resultPayload, null, 2))}</pre>
        </div>
      `;
      toast(`Tool ${tool.name} 执行完成`, 'ok');
      await Promise.all([appCtx.refreshOverview(), loadLogs(), loadSummary()]);
    } catch (err) {
      metaEl.textContent = `× 执行失败`;
      toast(`调用失败: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '▶️ 传统模式直接运行 (Run Tool)';
    }
  });
}

/* ---------------- Tab 3: Composable Skills & Custom SKILL.md ---------------- */
async function loadSkills() {
  try {
    const res = await api.agent.skills();
    skillsList = asList(res, ['skills', 'items', 'data']);
    if (skillsList.length) {
      root.querySelector('#ag-kpi-skills').textContent = String(skillsList.length);
    }

    const sel = root.querySelector('#ag-chat-skill');
    if (sel) {
      sel.innerHTML =
        `<option value="">🧠 自动自主规划 (Auto ReAct 40 Tools)</option>` +
        skillsList
          .map((s) => `<option value="${esc(s.name)}">🧩 ${esc(s.display_name || s.name)} (${esc(s.source_type || 'skill')})</option>`)
          .join('');
    }
    renderSkillsGrid();
  } catch (err) {
    root.querySelector('#ag-skills-grid').innerHTML = renderEmpty('加载 Skill 技能库失败', err.message);
  }
}

function renderToolCheckboxesForSkillForm() {
  const box = root.querySelector('#sk-tools-checkboxes');
  if (!box) return;
  box.innerHTML = toolsList
    .map(
      (t) => `
    <label class="check-row" title="${esc(t.description || '')}">
      <input type="checkbox" name="sk_bound_tool" value="${esc(t.name)}" />
      <span class="truncate small">${esc(t.display_name || t.name)}</span>
    </label>
  `
    )
    .join('');
}

function renderSkillsGrid() {
  const box = root.querySelector('#ag-skills-grid');
  if (!box) return;
  const visible = filterSkillSource ? skillsList.filter((s) => s.source_type === filterSkillSource) : skillsList;
  if (!visible.length) {
    box.innerHTML = renderEmpty('当前筛选下暂无 Skill', '可点击右上角「+ 新建自定义 SKILL.md 技能」动态注册。');
    return;
  }

  box.innerHTML = `
    <div class="skill-grid">
      ${visible
        .map((sk) => {
          const bound = normalizeArray(sk.bound_tools || sk.tools);
          const srcLabel =
            sk.source_type === 'creator_builtin'
              ? '内置可执行流水线'
              : sk.source_type === 'user_custom'
              ? '自定义 SKILL.md'
              : 'Khazix 行业方法论';
          const badgeCls =
            sk.source_type === 'creator_builtin' ? 'badge-accent' : sk.source_type === 'user_custom' ? 'badge-ok' : 'badge-info';

          return `
            <article class="panel stack-sm" data-skill-card="${esc(sk.name)}">
              <div class="row-between">
                <span class="badge ${badgeCls}">${esc(srcLabel)}</span>
                <div class="row" style="gap:4px;">
                  <code class="small mono">${esc(sk.name)}</code>
                  ${
                    sk.source_type === 'user_custom'
                      ? `<button type="button" class="btn btn-xs btn-danger" data-del-skill="${esc(sk.name)}">删</button>`
                      : ''
                  }
                </div>
              </div>

              <h3 class="panel-title">${esc(sk.display_name || sk.name)}</h3>
              <div class="muted small">${esc(sk.description || '多工具可组合自媒体技能包')}</div>

              ${
                bound.length
                  ? `<div class="row-wrap" style="gap:4px;">${bound
                      .slice(0, 6)
                      .map((t) => `<span class="badge badge-mono" style="font-size:10px;">🛠️ ${esc(t)}</span>`)
                      .join('')}</div>`
                  : ''
              }

              <input
                class="input input-sm"
                data-sk-topic="${esc(sk.name)}"
                placeholder="输入本次执行的选题或目标..."
                value="${esc(getState().activeTopic || '')}"
              />

              <div class="row-between" style="margin-top:auto;padding-top:4px;">
                <button type="button" class="btn btn-xs btn-secondary" data-exec-skill="${esc(sk.name)}" data-exec-mode="traditional">🎛️ 传统确定性流水线运行</button>
                <button type="button" class="btn btn-xs btn-primary" data-exec-skill="${esc(sk.name)}" data-exec-mode="agent">🤖 交由 Agent 智能运行</button>
              </div>

              <div class="hidden scraped-preview mono small" data-sk-out="${esc(sk.name)}" style="max-height:160px;"></div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  box.querySelectorAll('[data-exec-skill]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = btn.dataset.execSkill;
      const mode = btn.dataset.execMode;
      const card = btn.closest('[data-skill-card]');
      const topicVal = card.querySelector(`[data-sk-topic="${CSS.escape(name)}"]`)?.value.trim() || 'AI 一人自媒体高效创作流';
      const outEl = card.querySelector(`[data-sk-out="${CSS.escape(name)}"]`);

      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = '运行中...';
      try {
        const res = await api.agent.executeSkill(name, {
          mode,
          inputs: { topic: topicVal, query: topicVal, prompt: topicVal },
        });
        outEl.classList.remove('hidden');
        outEl.textContent = res.reply_markdown || JSON.stringify(res.steps || res.result || res, null, 2);
        toast(`Skill [${name}] (${mode === 'agent' ? 'Agent智能' : '传统流水线'}) 执行完成！`, 'ok');
        await Promise.all([appCtx.refreshOverview(), loadLogs(), loadSummary()]);
      } catch (err) {
        toast(`执行 Skill 失败: ${err.message}`, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = orig;
      }
    });
  });

  box.querySelectorAll('[data-del-skill]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.agent.deleteSkill(btn.dataset.delSkill);
        toast(`已删除自定义技能 ${btn.dataset.delSkill}`, 'ok');
        await loadSkills();
      } catch (err) {
        toast(`删除失败: ${err.message}`, 'error');
      }
    });
  });
}

async function handleSaveCustomSkill(e) {
  e.preventDefault();
  const name = root.querySelector('#sk-slug').value.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const display_name = root.querySelector('#sk-display').value.trim();
  const category = root.querySelector('#sk-category').value.trim() || 'custom';
  const description = root.querySelector('#sk-desc').value.trim();
  const instructions_md = root.querySelector('#sk-md').value.trim();
  const bound_tools = [...root.querySelectorAll('input[name="sk_bound_tool"]:checked')].map((c) => c.value);

  if (!name || !display_name) return;
  try {
    await api.agent.saveSkill({
      name,
      display_name,
      category,
      description,
      bound_tools,
      pipeline_steps: bound_tools.map((t) => ({ tool: t })),
      instructions_md,
    });
    toast(`已注册自定义技能: ${display_name} (${name})`, 'ok');
    root.querySelector('#ag-new-skill-box').classList.add('hidden');
    e.target.reset();
    await Promise.all([loadSkills(), loadSummary()]);
  } catch (err) {
    toast(`保存自定义技能失败: ${err.message}`, 'error');
  }
}
