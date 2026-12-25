import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  Flex,
  IconButton,
  Kbd,
  SegmentedControl,
  Text,
  TextField,
} from '@radix-ui/themes';
import { ArrowRight, FolderPlus, PanelLeft, Search } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { isElectronRuntime } from '@/lib/runtime';
import { STUDIO_LABELS, useStudioStore } from '@/store/useStudioStore';
import type { ExecutionMode } from '@/types/models';

export function Topbar() {
  const activeStudio = useStudioStore((s) => s.activeStudio);
  const navDensity = useStudioStore((s) => s.navDensity);
  const executionMode = useStudioStore((s) => s.executionMode);
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const activeTopicMeta = useStudioStore((s) => s.activeTopicMeta);
  const activeDossierId = useStudioStore((s) => s.activeDossierId);
  const activeDossierTitle = useStudioStore((s) => s.activeDossierTitle);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const toggleNavDensity = useStudioStore((s) => s.toggleNavDensity);
  const setExecutionMode = useStudioStore((s) => s.setExecutionMode);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const setActiveDossier = useStudioStore((s) => s.setActiveDossier);
  const setCmdOpen = useStudioStore((s) => s.setCmdOpen);
  const setMobileSidebarOpen = useStudioStore((s) => s.setMobileSidebarOpen);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [isElectron, setIsElectron] = useState<boolean>(() => isElectronRuntime());
  const [dossierDialogOpen, setDossierDialogOpen] = useState(false);
  const [draftTopicInput, setDraftTopicInput] = useState('');
  const [savingDossier, setSavingDossier] = useState(false);

  useEffect(() => {
    const sync = () => setIsElectron(isElectronRuntime());
    sync();
    const t = window.setTimeout(sync, 250);
    return () => window.clearTimeout(t);
  }, []);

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

  const handleQuickDossierClick = () => {
    if (activeTopic.trim()) {
      void createDossierForTopic(activeTopic);
    } else {
      setDraftTopicInput('');
      setDossierDialogOpen(true);
    }
  };

  const handleSendToTrinity = () => {
    navigateTo('trinity', {
      topic: activeTopic || undefined,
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

        <div className="topbar-breadcrumb">
          <span className="topbar-breadcrumb-root">工作台</span>
          <span className="topbar-breadcrumb-sep">/</span>
          <span id="topbar-current-view" className="topbar-breadcrumb-current">
            {STUDIO_LABELS[activeStudio]}
          </span>
        </div>

        <div className="topbar-topic-bar">
          <Text size="1" color="gray" weight="medium">
            选题
          </Text>
          <span id="active-topic-label" className="topbar-topic-text">
            {activeTopic || '未选定选题'}
          </span>
          {activeDossierId ? (
            <Badge id="active-dossier-badge" size="1" variant="soft" color="gray">
              #{activeDossierId}
              {activeDossierTitle ? ` · ${activeDossierTitle.slice(0, 10)}` : ''}
            </Badge>
          ) : null}
          <Button
            id="btn-quick-dossier"
            size="1"
            variant="ghost"
            color="gray"
            type="button"
            disabled={savingDossier}
            onClick={handleQuickDossierClick}
          >
            <FolderPlus size={12} strokeWidth={1.75} />
            建档
          </Button>
          <Button
            id="btn-topic-to-trinity"
            size="1"
            variant="ghost"
            color="gray"
            type="button"
            onClick={handleSendToTrinity}
          >
            立项
            <ArrowRight size={12} strokeWidth={1.75} />
          </Button>
        </div>
      </div>

      <div className="topbar-right">
        <button
          id="btn-open-cmd"
          type="button"
          className="cmd-trigger-button"
          title="搜索功能或命令 (Ctrl+K / ⌘K)"
          onClick={() => setCmdOpen(true)}
        >
          <span className="cmd-trigger-label">
            <Search size={13.5} strokeWidth={1.75} />
            <span>搜索功能或命令...</span>
          </span>
          <Kbd size="1">⌘K</Kbd>
        </button>

        <SegmentedControl.Root
          id="topbar-dual-mode"
          size="1"
          value={executionMode}
          onValueChange={(val) => setExecutionMode(val as ExecutionMode)}
          aria-label="执行模式切换"
        >
          <SegmentedControl.Item id="btn-mode-traditional" value="traditional">
            传统工作台
          </SegmentedControl.Item>
          <SegmentedControl.Item id="btn-mode-agent" value="agent">
            Agent 编排
          </SegmentedControl.Item>
        </SegmentedControl.Root>

        <Button
          id="btn-mode-toggle"
          size="1"
          variant="surface"
          color="gray"
          type="button"
          onClick={() => {
            const next = toggleNavDensity();
            toast.message(
              next === 'full' ? '已切换至全部功能 (15)' : '已切换至精简视图 (6)',
            );
          }}
        >
          {navDensity === 'full' ? '全量 (15)' : '精简 (6)'}
        </Button>

        <Badge
          id="runtime-mode-pill"
          size="1"
          variant="surface"
          color={isElectron ? 'green' : 'gray'}
        >
          {isElectron ? 'Desktop' : 'Web'}
        </Badge>
      </div>

      <Dialog.Root open={dossierDialogOpen} onOpenChange={setDossierDialogOpen}>
        <Dialog.Content maxWidth="420px">
          <Dialog.Title size="3">新建选题档案</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            输入核心创作主题，系统将创建选题档案并同步到顶部全局上下文。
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
          <Flex gap="2" mt="4" justify="end">
            <Dialog.Close>
              <Button variant="soft" color="gray" size="2" type="button">
                取消
              </Button>
            </Dialog.Close>
            <Button
              size="2"
              type="button"
              disabled={!draftTopicInput.trim() || savingDossier}
              onClick={() => void createDossierForTopic(draftTopicInput)}
            >
              创建并绑定选题
            </Button>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </header>
  );
}
