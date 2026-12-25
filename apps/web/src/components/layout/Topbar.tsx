import { useState } from 'react';
import {
  Button,
  Dialog,
  Flex,
  IconButton,
  TextField,
} from '@radix-ui/themes';
import { ArrowRight, Bot, FolderPlus, PanelLeft, Search } from 'lucide-react';
import { toast } from 'sonner';
import { STUDIO_ICONS } from './studioIcons';
import { api } from '@/lib/api';
import { STUDIO_LABELS, useStudioStore } from '@/store/useStudioStore';

const HARNESS_PILL_LABELS: Record<string, string> = {
  auto: 'Auto Harness',
  claude_agent_sdk: 'Claude Harness',
  deepseek_harness: 'DeepSeek dsh',
  universal_openai_mcp: 'MCP Harness',
  local_deterministic: 'Local Harness',
};

export function Topbar() {
  const activeStudio = useStudioStore((s) => s.activeStudio);
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const activeTopicMeta = useStudioStore((s) => s.activeTopicMeta);
  const activeDossierId = useStudioStore((s) => s.activeDossierId);
  const copilotOpen = useStudioStore((s) => s.copilotOpen);
  const harnessDriver = useStudioStore((s) => s.harnessDriver);
  const healthOnline = useStudioStore((s) => s.healthOnline);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const toggleCopilot = useStudioStore((s) => s.toggleCopilot);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const setActiveDossier = useStudioStore((s) => s.setActiveDossier);
  const setCmdOpen = useStudioStore((s) => s.setCmdOpen);
  const setMobileSidebarOpen = useStudioStore((s) => s.setMobileSidebarOpen);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [dossierDialogOpen, setDossierDialogOpen] = useState(false);
  const [draftTopicInput, setDraftTopicInput] = useState('');
  const [savingDossier, setSavingDossier] = useState(false);

  const StudioIcon = STUDIO_ICONS[activeStudio];
  const harnessLabel = HARNESS_PILL_LABELS[harnessDriver] || 'Auto Harness';

  const handleOpenTopicDialog = () => {
    setDraftTopicInput(activeTopic || '');
    setDossierDialogOpen(true);
  };

  const handleApplyTopicOnly = () => {
    const clean = draftTopicInput.trim();
    setActiveTopic(clean, clean ? activeTopicMeta || { source: 'custom', title: clean } : null);
    if (clean) {
      toast.success(`已设定当前选题：${clean.slice(0, 24)}`);
    } else {
      toast.message('已清空当前全局选题');
    }
    setDossierDialogOpen(false);
  };

  const createDossierForTopic = async (topicText: string) => {
    const clean = topicText.trim();
    if (!clean) return;
    setSavingDossier(true);
    try {
      const body: Record<string, unknown> = { topic: clean };
      if (activeTopicMeta?.source === 'aihot' && activeTopicMeta.id) {
        body.ai_item_ids = [activeTopicMeta.id];
      }
      if (activeTopicMeta?.source === 'trend' && activeTopicMeta.id) {
        body.trend_ids = [activeTopicMeta.id];
      }
      if (activeTopicMeta?.source === 'scraped' && activeTopicMeta.id) {
        body.scraped_ids = [activeTopicMeta.id];
      }
      const res = await api.replicator.createDossier(body);
      const d = res?.dossier || res;
      setActiveTopic(clean, activeTopicMeta);
      if (d?.id) {
        setActiveDossier(d.id, d.topic || clean);
      }
      toast.success(`已建立选题档案：${clean.slice(0, 22)}`);
      void refreshOverview();
      setDossierDialogOpen(false);
    } catch (err) {
      toast.error(`建立档案失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingDossier(false);
    }
  };

  const handleSendToTrinity = () => {
    const nextTopic = draftTopicInput.trim() || activeTopic;
    if (nextTopic) {
      setActiveTopic(nextTopic, activeTopicMeta || { source: 'custom', title: nextTopic });
    }
    setDossierDialogOpen(false);
    navigateTo('trinity', {
      topic: nextTopic || undefined,
      trend_id: activeTopicMeta?.source === 'trend' ? activeTopicMeta.id : undefined,
      aihot_item_id: activeTopicMeta?.source === 'aihot' ? activeTopicMeta.id : undefined,
      benchmark_url: activeTopicMeta?.url || undefined,
    });
  };

  return (
    <header className="app-topbar">
      <div className="topbar-left">
        <span className="topbar-mobile-trigger">
          <IconButton
            id="mobile-menu-btn"
            size="1"
            variant="ghost"
            color="gray"
            type="button"
            aria-label="打开导航菜单"
            onClick={() => setMobileSidebarOpen(true)}
          >
            <PanelLeft size={15} strokeWidth={1.75} />
          </IconButton>
        </span>

        <div className="topbar-view-identity">
          <span className="topbar-studio-icon" aria-hidden="true">
            <StudioIcon size={14.5} strokeWidth={1.85} />
          </span>
          <span id="topbar-current-view" className="topbar-breadcrumb-current">
            {STUDIO_LABELS[activeStudio]}
          </span>
        </div>

        <span className="topbar-breadcrumb-sep" aria-hidden="true">
          /
        </span>

        <button
          id="btn-topbar-topic"
          type="button"
          className={`topbar-topic-pill ${activeTopic ? 'has-topic' : ''}`}
          title={activeTopic ? `当前选题：${activeTopic}（点击编辑或建档）` : '点击设定全局创作选题或建立档案'}
          onClick={handleOpenTopicDialog}
        >
          <span id="active-topic-label" className="topbar-topic-text">
            {activeTopic || '未选定选题'}
          </span>
          {activeDossierId ? (
            <span id="active-dossier-badge" className="topbar-dossier-tag studio-mono">
              #{activeDossierId}
            </span>
          ) : null}
        </button>
      </div>

      <div className="topbar-right">
        <button
          id="btn-open-cmd"
          type="button"
          className="topbar-search-pill"
          title="搜索功能或命令 (Ctrl+K / ⌘K)"
          onClick={() => setCmdOpen(true)}
        >
          <Search size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>搜索</span>
          <kbd className="topbar-kbd">⌘K</kbd>
        </button>

        <button
          id="btn-harness-status"
          type="button"
          className="topbar-harness-pill"
          title="打开通用 Agent Harness 与智能体中枢"
          onClick={() => navigateTo('agent', { tab: 'harness' })}
        >
          <span
            className={`topbar-harness-dot ${healthOnline ? '' : 'is-offline'}`}
            aria-hidden="true"
          />
          <span>{harnessLabel}</span>
        </button>

        <button
          id="btn-toggle-copilot"
          type="button"
          className={`topbar-copilot-pill ${copilotOpen ? 'is-open' : ''}`}
          title="展开或收起右侧全局 AI 助手 (⌘J / Ctrl+J)"
          onClick={() => toggleCopilot()}
        >
          <Bot size={13} strokeWidth={1.85} aria-hidden="true" />
          <span>AI 助手</span>
          <kbd className="topbar-copilot-kbd">⌘J</kbd>
        </button>
      </div>

      <Dialog.Root open={dossierDialogOpen} onOpenChange={setDossierDialogOpen}>
        <Dialog.Content maxWidth="440px">
          <Dialog.Title size="3">全局创作选题与档案绑定</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            设定或切换顶部全局创作选题，支持一键沉淀为选题档案或直接送入一源三端工作台立项。
          </Dialog.Description>
          <TextField.Root
            placeholder="例如：DeepSeek 推理模型对内容工作流的重构"
            value={draftTopicInput}
            onChange={(e) => setDraftTopicInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draftTopicInput.trim()) {
                void createDossierForTopic(draftTopicInput);
              }
            }}
          />
          <Flex gap="2" mt="4" justify="between" align="center" wrap="wrap">
            <Button
              id="btn-topic-to-trinity"
              variant="ghost"
              color="gray"
              size="2"
              type="button"
              onClick={handleSendToTrinity}
            >
              送入一源三端立项
              <ArrowRight size={13} strokeWidth={1.75} />
            </Button>
            <Flex gap="2" align="center">
              <Button
                variant="soft"
                color="gray"
                size="2"
                type="button"
                onClick={handleApplyTopicOnly}
              >
                设定选题
              </Button>
              <Button
                id="btn-quick-dossier"
                size="2"
                type="button"
                disabled={!draftTopicInput.trim() || savingDossier}
                onClick={() => void createDossierForTopic(draftTopicInput)}
                style={{ backgroundColor: '#09090B', color: '#FFFFFF' }}
              >
                <FolderPlus size={13.5} strokeWidth={1.75} />
                创建并绑定档案
              </Button>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </header>
  );
}
