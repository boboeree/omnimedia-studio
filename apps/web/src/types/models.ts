/**
 * OmniMedia Studio (声浪工坊) — Domain Models & Strictly-Typed API Contracts
 */

export type StudioKey =
  | 'trinity'
  | 'omnicut'
  | 'autopilot'
  | 'agent'
  | 'calendar'
  | 'radar'
  | 'aihot'
  | 'harvester'
  | 'replicator'
  | 'extractor'
  | 'editorial'
  | 'video'
  | 'publisher'
  | 'connectors'
  | 'settings';

export type NavDensity = 'compact' | 'full';
export type ExecutionMode = 'traditional' | 'agent';

export type TopicSource = 'aihot' | 'trend' | 'scraped' | 'subscription' | 'custom';

export interface TopicMeta {
  source?: TopicSource;
  id?: string | number;
  url?: string;
  title?: string;
  platform?: string;
}

export interface ViewNavigationPayload {
  topic?: string;
  tab?: string;
  step?: number;
  mode?: string;
  trend_id?: string | number;
  aihot_item_id?: string | number;
  benchmark_url?: string;
  campaign_id?: string | number;
  project_id?: string | number;
  article_id?: string | number;
  asset_id?: string | number;
  dossier_id?: string | number;
  run_id?: string | number;
  [key: string]: unknown;
}

export interface OverviewStats {
  ai_selected: number;
  ai_total: number;
  trends: number;
  dossiers: number;
  assets: number;
  articles: number;
  videos: number;
  jobs: number;
  autopilot_runs: number;
  calendar_items: number;
  subscriptions: number;
}

export interface SystemHealth {
  status?: string;
  ok?: boolean;
  llm_configured?: boolean;
  ffmpeg_available?: boolean;
  version?: string;
  uptime_sec?: number;
  [key: string]: unknown;
}

export interface SystemArchitecture {
  version?: string;
  routers_count?: number;
  endpoints_count?: number;
  tools_count?: number;
  skills_count?: number;
  connectors_count?: number;
  database?: Record<string, unknown>;
  latency_ms?: Record<string, number>;
  [key: string]: unknown;
}

export interface DesktopRuntimeInfo {
  mode?: 'electron' | 'web' | string;
  platform?: string;
  arch?: string;
  jianying_detected?: boolean;
  jianying_draft_dir?: string;
  frontend_stack?: string;
  [key: string]: unknown;
}

export interface SystemEventRecord {
  id?: string | number;
  topic?: string;
  event_type?: string;
  source?: string;
  payload?: Record<string, unknown>;
  created_at?: string;
}

export interface AsyncTaskRecord {
  id: string;
  task_type?: string;
  title?: string;
  status: 'pending' | 'running' | 'completed' | 'done' | 'success' | 'failed' | 'error' | string;
  progress?: number;
  step?: string;
  error?: string;
  result?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

export interface SystemSettings {
  llm_provider?: string;
  llm_base_url?: string;
  llm_model?: string;
  llm_api_key?: string;
  llm_api_key_masked?: string;
  default_voice?: string;
  default_theme?: string;
  [key: string]: unknown;
}

export interface CreatorPersona {
  name?: string;
  tagline?: string;
  voice_tone?: string;
  target_audience?: string;
  experiences?: string[] | string;
  forbidden_words?: string[] | string;
  signature_cta?: string;
  [key: string]: unknown;
}

export interface OssMatrixRow {
  id?: string;
  name: string;
  category?: string;
  license?: string;
  role?: string;
  integration_mode?: string;
  status?: string;
  [key: string]: unknown;
}

/* ---------------- Trinity (WeChat + Douyin 9:16 + Bilibili 16:9) ---------------- */
export interface TrinityWechatPayload {
  title?: string;
  ab_titles?: Array<{ title: string; style?: string; ctr_score?: number } | string>;
  summary?: string;
  markdown?: string;
  wechat_html?: string;
  inline_html?: string;
  html?: string;
  theme?: string;
  themes_html?: Record<string, string>;
  cover_235_url?: string;
  cover_1x1_url?: string;
  article_id?: number | string;
  [key: string]: unknown;
}

export interface TrinityDouyinPayload {
  title?: string;
  hook_3s?: string;
  script?: string;
  caption?: string;
  hashtags?: string[];
  video_url?: string;
  cover_url?: string;
  duration_sec?: number;
  video_project_id?: number | string;
  jianying_zip_url?: string;
  segments?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface TrinityBilibiliPayload {
  title?: string;
  description?: string;
  tags?: string[];
  video_url?: string;
  cover_url?: string;
  bcc_subtitles?: unknown;
  chapters?: Array<{ title: string; start_sec?: number; duration_sec?: number; summary?: string }>;
  duration_sec?: number;
  video_project_id?: number | string;
  [key: string]: unknown;
}

export interface TrinityCampaign {
  id: number | string;
  topic: string;
  status?: string;
  angle?: string;
  benchmark?: Record<string, unknown>;
  benchmark_json?: Record<string, unknown> | string;
  wechat?: TrinityWechatPayload;
  wechat_json?: TrinityWechatPayload | string;
  douyin?: TrinityDouyinPayload;
  douyin_json?: TrinityDouyinPayload | string;
  bilibili?: TrinityBilibiliPayload;
  bilibili_json?: TrinityBilibiliPayload | string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface TrinityBenchmarkInput {
  topic: string;
  benchmark_url?: string;
  benchmark_text?: string;
  trend_id?: number | string;
  aihot_item_id?: number | string;
  target_audience?: string;
  persona_angle?: string;
}

export interface TrinityRunFullInput extends TrinityBenchmarkInput {
  wechat_theme?: string;
  voice_id?: string;
  export_jianying?: boolean;
}

/* ---------------- Dual-Mode Agent, Super Agent & Skill Runtime ---------------- */
export interface AgentSummary {
  tools_count?: number;
  skills_count?: number;
  sessions_count?: number;
  super_agents_count?: number;
  categories?: Record<string, number>;
  [key: string]: unknown;
}

export interface SuperAgentRole {
  id: string;
  name: string;
  role?: string;
  specialty?: string;
  tools?: string[];
  stage?: number;
  description?: string;
}

export interface AgentToolSpec {
  name: string;
  category?: string;
  description?: string;
  parameters?: Record<string, unknown>;
  input_schema?: Record<string, unknown>;
}

export interface AgentSkillSpec {
  name: string;
  title?: string;
  description?: string;
  category?: string;
  steps?: Array<Record<string, unknown>>;
  markdown?: string;
  content?: string;
  builtin?: boolean;
}

export interface AgentMessage {
  id?: string | number;
  role: 'user' | 'assistant' | 'tool' | 'system' | string;
  content: string;
  tool_calls?: Array<Record<string, unknown>>;
  artifacts?: Array<Record<string, unknown>>;
  created_at?: string;
}

export interface AgentSession {
  id: string | number;
  title: string;
  mode?: string;
  messages?: AgentMessage[];
  created_at?: string;
  updated_at?: string;
}

export interface AgentUiContext {
  active_studio: StudioKey;
  active_topic?: string;
  campaign_id?: string | number | null;
  article_id?: string | number | null;
  nle_project_id?: string | number | null;
  video_project_id?: string | number | null;
  asset_id?: string | number | null;
  dossier_id?: string | number | null;
}

export interface AgentUiEffects {
  mutated_studios?: string[];
  recommended_studio?: string;
  entity_ids?: Record<string, string | number | null | undefined>;
  [key: string]: unknown;
}

export interface ParityStudioRow {
  studio_key: StudioKey;
  studio_label: string;
  group_label: string;
  manual_operations: string[];
  ai_tools: string[];
  coverage_pct: number;
  sample_prompt: string;
}

export interface ParityMatrixPayload {
  ok?: boolean;
  total_studios?: number;
  total_tools?: number;
  coverage_pct?: number;
  studios?: Array<Record<string, unknown>>;
  matrix?: Array<Record<string, unknown>>;
  rows?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface CopilotQueuedPrompt {
  id: number;
  prompt: string;
  autoRun: boolean;
  engine?: 'react' | 'super';
  entityRefs?: string[];
  harnessDriver?: string;
}

export type HarnessDriverId =
  | 'auto'
  | 'claude_agent_sdk'
  | 'deepseek_harness'
  | 'universal_openai_mcp'
  | 'local_deterministic';

export type HarnessPermissionMode = 'auto_approve' | 'workspace_write' | 'read_only';

export interface OntologyDomainSpec {
  domain_key: string;
  name: string;
  description?: string;
  entity_keys: string[];
  entity_count?: number;
  instance_count?: number;
}

export interface OntologyEntityFieldSpec {
  name: string;
  field_type: string;
  label: string;
  required?: boolean;
  is_json?: boolean;
}

export interface OntologyRelationSpec {
  source_entity: string;
  target_entity: string;
  relation_type: string;
  via_field?: string;
  label?: string;
}

export interface OntologyEntitySpec {
  entity_key: string;
  display_name: string;
  domain_key: string;
  table_name: string;
  primary_key: string;
  id_param_aliases?: string[];
  studio_view: StudioKey | string;
  description: string;
  instance_count?: number;
  fields: OntologyEntityFieldSpec[];
  state_machine?: {
    states?: string[];
    initial_state?: string;
    terminal_states?: string[];
    transitions?: Array<Record<string, unknown>>;
  };
  relations?: OntologyRelationSpec[];
  bound_tools: string[];
}

export interface OntologyEntityInstance {
  ref: string;
  entity_key: string;
  entity_label?: string;
  domain_key?: string;
  instance_id: string | number;
  title: string;
  subtitle?: string;
  status?: string;
  studio_view?: StudioKey | string;
  created_at?: string;
  updated_at?: string;
  summary?: string;
  metrics?: Record<string, unknown>;
  properties?: Record<string, unknown>;
  bound_tools?: string[];
}

/* ---------------- Connectors ---------------- */
export interface ConnectorSpec {
  id: string;
  name: string;
  category?: string;
  description?: string;
  repo_url?: string;
  default_endpoint?: string;
  endpoint?: string;
  enabled?: boolean;
  status?: 'online' | 'standby' | 'offline' | 'configured' | string;
  latency_ms?: number;
  capabilities?: string[];
  [key: string]: unknown;
}

/* ---------------- Autopilot ---------------- */
export interface AutopilotPreset {
  id: string;
  name: string;
  description?: string;
  platforms?: string[];
  default_theme?: string;
  default_voice?: string;
  include_podcast?: boolean;
  include_video?: boolean;
}

export interface AutopilotRun {
  id: number | string;
  topic: string;
  preset_id?: string;
  status: string;
  progress?: number;
  current_stage?: string;
  stages?: Array<{ key?: string; name?: string; status?: string; detail?: string; duration_ms?: number }>;
  article_id?: number | string;
  video_project_id?: number | string;
  podcast_episode_id?: number | string;
  publish_job_id?: number | string;
  task_id?: string;
  created_at?: string;
  [key: string]: unknown;
}

/* ---------------- Content Calendar & Cron Rules ---------------- */
export type CalendarStage = 'idea' | 'drafting' | 'review' | 'scheduled' | 'published';

export interface CalendarItem {
  id: number | string;
  title: string;
  stage: CalendarStage | string;
  platforms?: string[] | string;
  scheduled_at?: string;
  priority?: 'low' | 'medium' | 'high' | string;
  notes?: string;
  article_id?: number | string;
  video_project_id?: number | string;
  created_at?: string;
}

export interface CronRule {
  id: number | string;
  name: string;
  cron_expr: string;
  action_type?: string;
  preset_id?: string;
  topic_query?: string;
  enabled: boolean;
  last_run_at?: string;
  run_count?: number;
}

/* ---------------- Subscriptions & Clean Reader ---------------- */
export interface SubscriptionTemplate {
  id?: string;
  name: string;
  platform?: string;
  feed_url: string;
  category?: string;
  description?: string;
}

export interface CreatorSubscription {
  id: number | string;
  name: string;
  platform?: string;
  feed_url: string;
  category?: string;
  enabled: boolean;
  last_synced_at?: string;
  item_count?: number;
}

export interface ReaderExtractResult {
  url: string;
  title?: string;
  author?: string;
  markdown?: string;
  clean_text?: string;
  word_count?: number;
  reading_time_min?: number;
  key_points?: string[];
}

/* ---------------- Charts, Podcast, JianYing & OmniCut NLE ---------------- */
export interface ChartAsset {
  id: number | string;
  chart_type: 'comparison' | 'radar' | 'flowchart' | 'quote_poster' | string;
  title: string;
  image_url?: string;
  svg_url?: string;
  article_id?: number | string;
  created_at?: string;
}

export interface PodcastTurn {
  speaker: '阿泽' | '知夏' | string;
  voice_id?: string;
  text: string;
  duration_sec?: number;
}

export interface PodcastEpisode {
  id: number | string;
  title: string;
  topic?: string;
  turns?: PodcastTurn[];
  audio_url?: string;
  video_url?: string;
  duration_sec?: number;
  status?: string;
  created_at?: string;
}

export interface JianyingExportRecord {
  id?: number | string;
  project_id?: number | string;
  title?: string;
  zip_url?: string;
  zip_path?: string;
  tracks_count?: number;
  duration_us?: number;
  created_at?: string;
}

export interface NleKeyframe {
  id?: string;
  time_sec: number;
  property: 'opacity' | 'scale' | 'x' | 'y' | 'rotation' | 'volume' | string;
  value: number;
  easing?: 'linear' | 'ease_in' | 'ease_out' | 'ease_in_out' | 'cubic_bezier' | string;
}

export interface NleClip {
  id: string;
  track_type?: 'video' | 'pip' | 'text' | 'voice' | 'bgm' | string;
  title: string;
  source_url?: string;
  text?: string;
  start_sec: number;
  duration_sec: number;
  in_sec?: number;
  out_sec?: number;
  speed?: number;
  volume?: number;
  transition?: string;
  filter_preset?: string;
  keyframes?: NleKeyframe[];
  [key: string]: unknown;
}

export interface NleTrack {
  id: string;
  name: string;
  track_type: 'video' | 'pip' | 'text' | 'voice' | 'bgm' | string;
  muted?: boolean;
  locked?: boolean;
  clips: NleClip[];
}

export interface NleProject {
  id: number | string;
  title: string;
  aspect_ratio?: '16:9' | '9:16' | '1:1' | '4:3' | string;
  fps?: number;
  duration_sec?: number;
  status?: string;
  output_url?: string;
  jianying_zip_url?: string;
  timeline?: {
    tracks?: NleTrack[];
    markers?: Array<{ id?: string; time_sec: number; label: string }>;
    color_grade?: Record<string, number | string>;
    [key: string]: unknown;
  };
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

/* ---------------- Harvester, AIHOT, Crawlers, Replicator, Extractor ---------------- */
export interface HarvesterItem {
  id: number | string;
  title: string;
  platform?: string;
  source_url?: string;
  file_url?: string;
  thumbnail_url?: string;
  duration_sec?: number;
  resolution?: string;
  tags?: string[] | string;
  shots?: Array<{ index: number; start_sec: number; end_sec: number; url?: string }>;
  created_at?: string;
}

export interface AihotItem {
  id: number | string;
  title: string;
  url?: string;
  source_name?: string;
  category?: string;
  summary?: string;
  reason?: string;
  quality_score?: number;
  relevance_score?: number;
  total_score?: number;
  selected?: boolean;
  published_at?: string;
}

export interface AihotCluster {
  id: number | string;
  title: string;
  summary?: string;
  heat_score?: number;
  item_count?: number;
  locked?: boolean;
  items?: AihotItem[];
}

export interface AihotPeriodical {
  id: number | string;
  title: string;
  period_type: 'daily' | 'weekly' | 'monthly' | string;
  markdown?: string;
  item_count?: number;
  created_at?: string;
}

export interface TrendItem {
  id: number | string;
  platform: string;
  platform_label?: string;
  rank?: number;
  title: string;
  url?: string;
  hot_value?: string | number;
  category?: string;
  captured_at?: string;
}

export interface ScrapedDocument {
  id: number | string;
  url: string;
  title: string;
  excerpt?: string;
  content?: string;
  word_count?: number;
  created_at?: string;
}

export interface TopicDossier {
  id: number | string;
  topic: string;
  notes?: string;
  status?: string;
  source_count?: number;
  created_at?: string;
  [key: string]: unknown;
}

export interface DisassemblyReport {
  id: number | string;
  media_type: 'video' | 'article' | string;
  source_title: string;
  hook_formula?: string;
  pacing_curve?: unknown;
  structure_blocks?: Array<Record<string, unknown>>;
  golden_quotes?: string[];
  created_at?: string;
  [key: string]: unknown;
}

export interface MediaAsset {
  id: number | string;
  title: string;
  asset_type?: 'video' | 'image' | 'audio' | string;
  platform?: string;
  source_url?: string;
  file_url?: string;
  cleaned_url?: string;
  clean_status?: string;
  dhash_before?: string;
  dhash_after?: string;
  hamming_distance?: number;
  duration_sec?: number;
  size_bytes?: number;
  created_at?: string;
}

/* ---------------- Editorial, Video Studio & Five-Platform Publisher ---------------- */
export interface WechatThemeSpec {
  id: string;
  name: string;
  accent?: string;
  description?: string;
}

export interface EditorialArticle {
  id: number | string;
  title: string;
  subtitle?: string;
  topic?: string;
  theme?: string;
  markdown?: string;
  content_md?: string;
  wechat_html?: string;
  html_content?: string;
  cover_url?: string;
  hkr_score?: Record<string, unknown>;
  social_cards?: Array<{ index?: number; url: string; title?: string }>;
  rewrites?: Record<string, string | Record<string, unknown>>;
  status?: string;
  created_at?: string;
  updated_at?: string;
}

export interface VideoProject {
  id: number | string;
  title: string;
  topic?: string;
  aspect_ratio?: '9:16' | '16:9' | '1:1' | string;
  voice_id?: string;
  subtitle_style?: string;
  bgm_style?: string;
  avatar_id?: string;
  script?: string;
  scenes?: Array<Record<string, unknown>>;
  output_url?: string;
  pip_output_url?: string;
  cover_url?: string;
  status?: string;
  duration_sec?: number;
  created_at?: string;
  [key: string]: unknown;
}

export interface PlatformSpec {
  platform: string;
  name: string;
  max_title_len?: number;
  max_body_len?: number;
  aspect_ratios?: string[];
  supports_html?: boolean;
  supports_video?: boolean;
}

export interface PlatformAccount {
  platform: string;
  name?: string;
  configured?: boolean;
  status?: string;
  cookie_updated_at?: string;
  account_hint?: string;
}

export interface ComplianceReport {
  passed: boolean;
  score?: number;
  risk_hits?: Array<{ word: string; level?: string; suggestion?: string; reason?: string }>;
  platform_checks?: Record<string, unknown>;
  fixed_title?: string;
  fixed_content?: string;
}

export interface PublishJob {
  id: number | string;
  title: string;
  platforms: string[] | string;
  mode?: 'bundle' | 'playwright_dry_run' | 'live' | string;
  status: string;
  bundle_url?: string;
  zip_url?: string;
  created_at?: string;
  [key: string]: unknown;
}

export interface AbTitleCandidate {
  title: string;
  style?: string;
  ctr_score: number;
  breakdown?: Record<string, number>;
  rationale?: string;
}
