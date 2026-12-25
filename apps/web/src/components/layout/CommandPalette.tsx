import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { Button, Kbd, Text } from '@radix-ui/themes';
import {
  ArrowRight,
  Bot,
  LayoutGrid,
  RefreshCw,
  Search,
  Smartphone,
  Tv,
} from 'lucide-react';
import { toast } from 'sonner';
import { STUDIO_ICONS } from './studioIcons';
import { api } from '@/lib/api';
import {
  STUDIO_GROUPS,
  STUDIO_REGISTRY,
  useStudioStore,
} from '@/store/useStudioStore';

export function CommandPalette() {
  const cmdOpen = useStudioStore((s) => s.cmdOpen);
  const activeTopic = useStudioStore((s) => s.activeTopic);
  const navDensity = useStudioStore((s) => s.navDensity);
  const copilotOpen = useStudioStore((s) => s.copilotOpen);
  const setCmdOpen = useStudioStore((s) => s.setCmdOpen);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const setActiveTopic = useStudioStore((s) => s.setActiveTopic);
  const toggleNavDensity = useStudioStore((s) => s.toggleNavDensity);
  const toggleCopilot = useStudioStore((s) => s.toggleCopilot);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);

  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen(!useStudioStore.getState().cmdOpen);
      } else if (e.key === 'Escape' && useStudioStore.getState().cmdOpen) {
        e.preventDefault();
        setCmdOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCmdOpen]);

  useEffect(() => {
    if (cmdOpen) {
      setQuery('');
    }
  }, [cmdOpen]);

  if (!cmdOpen) return null;

  const runAndClose = (fn: () => void) => {
    setCmdOpen(false);
    fn();
  };

  return (
    <div
      id="cmd-palette-modal"
      className="cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="搜索功能或命令"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCmdOpen(false);
      }}
    >
      <div className="cmdk-modal">
        <Command label="全局命令面板" shouldFilter={true}>
          <div className="cmdk-header">
            <Search size={15} strokeWidth={1.75} color="#7E868C" />
            <Command.Input
              id="cmd-palette-input"
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="跳转 15 大模块、执行快捷动作，或输入新选题直接立项..."
            />
            <Button
              id="cmd-palette-close"
              size="1"
              variant="ghost"
              color="gray"
              type="button"
              onClick={() => setCmdOpen(false)}
            >
              ESC
            </Button>
          </div>

          <Command.List id="cmd-palette-list">
            <Command.Empty>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                <Text size="2" color="gray">
                  未匹配到现成模块，可将该输入作为新选题直接立项
                </Text>
                {query.trim() ? (
                  <Button
                    size="1"
                    type="button"
                    onClick={() =>
                      runAndClose(() => {
                        setActiveTopic(query.trim(), { source: 'custom', title: query.trim() });
                        navigateTo('trinity', { topic: query.trim() });
                      })
                    }
                  >
                    以「{query.trim().slice(0, 24)}」进入一源三端创作
                    <ArrowRight size={13} />
                  </Button>
                ) : null}
              </div>
            </Command.Empty>

            {query.trim() ? (
              <Command.Group heading="快速选题立项">
                <Command.Item
                  value={`立项 ${query}`}
                  onSelect={() =>
                    runAndClose(() => {
                      setActiveTopic(query.trim(), { source: 'custom', title: query.trim() });
                      navigateTo('trinity', { topic: query.trim() });
                      toast.success(`已载入新选题：${query.trim().slice(0, 24)}`);
                    })
                  }
                >
                  <span className="cmdk-item-left">
                    <ArrowRight size={15} strokeWidth={1.75} />
                    <span>以「{query.trim()}」启动一源三端创作</span>
                  </span>
                  <span className="cmdk-item-meta">立即立项</span>
                </Command.Item>
              </Command.Group>
            ) : null}

            {STUDIO_GROUPS.map((grp) => {
              const items = STUDIO_REGISTRY.filter((i) => i.group === grp.id);
              return (
                <Command.Group key={grp.id} heading={grp.label}>
                  {items.map((item) => {
                    const Icon = STUDIO_ICONS[item.key];
                    return (
                      <Command.Item
                        key={item.key}
                        value={`${item.label} ${item.keywords} ${item.shortDesc}`}
                        onSelect={() =>
                          runAndClose(() =>
                            navigateTo(item.key, {
                              topic: activeTopic || undefined,
                            }),
                          )
                        }
                      >
                        <span className="cmdk-item-left">
                          <Icon size={15} strokeWidth={1.75} />
                          <span>{item.label}</span>
                        </span>
                        <span className="cmdk-item-meta">#{item.key}</span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              );
            })}

            <Command.Group heading="工作流快捷指令">
              <Command.Item
                value="打开 收起 右侧全局 AI 助手 64 Tools copilot assistant ⌘J"
                onSelect={() =>
                  runAndClose(() => {
                    toggleCopilot();
                  })
                }
              >
                <span className="cmdk-item-left">
                  <Bot size={15} strokeWidth={1.75} />
                  <span>
                    {copilotOpen
                      ? '收起右侧全局 AI 助手 (64 Tools)'
                      : '展开右侧全局 AI 助手 (64 Tools)'}
                  </span>
                </span>
                <span className="cmdk-item-meta">⌘J</span>
              </Command.Item>

              <Command.Item
                value="人工 AI 工具 1:1 能力覆盖矩阵 全景对齐 15 工坊 64 Tools parity matrix"
                onSelect={() =>
                  runAndClose(() => navigateTo('agent', { tab: 'parity' }))
                }
              >
                <span className="cmdk-item-left">
                  <Bot size={15} strokeWidth={1.75} />
                  <span>查看 人工 ↔ AI 工具 1:1 能力覆盖矩阵 (15 工坊 · 64 Tools)</span>
                </span>
                <span className="cmdk-item-meta">100% 对齐</span>
              </Command.Item>

              <Command.Item
                value="业务域与实体本体 6 域 16 实体 血缘图谱 SQLite 实例 ontology domain entity instance"
                onSelect={() =>
                  runAndClose(() => navigateTo('agent', { tab: 'ontology' }))
                }
              >
                <span className="cmdk-item-left">
                  <Bot size={15} strokeWidth={1.75} />
                  <span>打开 业务域与实体本体图谱 (6 大业务域 · 16 核心实体)</span>
                </span>
                <span className="cmdk-item-meta">Ontology</span>
              </Command.Item>

              <Command.Item
                value="通用 Agent Harness 底座 Claude Agent SDK DeepSeek Harness dsh Cordis MCP"
                onSelect={() =>
                  runAndClose(() => navigateTo('agent', { tab: 'harness' }))
                }
              >
                <span className="cmdk-item-left">
                  <Bot size={15} strokeWidth={1.75} />
                  <span>打开 通用 Agent Harness 底座 (Claude SDK · DeepSeek dsh · MCP)</span>
                </span>
                <span className="cmdk-item-meta">Harness</span>
              </Command.Item>
              <Command.Item
                value="抖音 9:16 竖屏短视频与安全区预览 douyin step 3"
                onSelect={() =>
                  runAndClose(() => navigateTo('trinity', { step: 3, topic: activeTopic }))
                }
              >
                <span className="cmdk-item-left">
                  <Smartphone size={15} strokeWidth={1.75} />
                  <span>一源三端 · 抖音 9:16 竖屏短视频工作台</span>
                </span>
                <span className="cmdk-item-meta">Step 3</span>
              </Command.Item>

              <Command.Item
                value="B站 16:9 分章节长视频预览 bilibili step 4"
                onSelect={() =>
                  runAndClose(() => navigateTo('trinity', { step: 4, topic: activeTopic }))
                }
              >
                <span className="cmdk-item-left">
                  <Tv size={15} strokeWidth={1.75} />
                  <span>一源三端 · B站 16:9 分章节长视频工作台</span>
                </span>
                <span className="cmdk-item-meta">Step 4</span>
              </Command.Item>

              <Command.Item
                value="切换导航密度 精简视图 全部功能 6 15 toggle density"
                onSelect={() =>
                  runAndClose(() => {
                    const next = toggleNavDensity();
                    toast.message(
                      next === 'full' ? '已展开全部 15 个功能模块' : '已切换至精简 6 项视图',
                    );
                  })
                }
              >
                <span className="cmdk-item-left">
                  <LayoutGrid size={15} strokeWidth={1.75} />
                  <span>
                    {navDensity === 'full'
                      ? '切换为精简导航视图 (6 项核心模块)'
                      : '展开全部功能模块 (15 项完整视图)'}
                  </span>
                </span>
                <span className="cmdk-item-meta">导航密度</span>
              </Command.Item>

              <Command.Item
                value="探测全部 16 个开源连接器并刷新系统概览 probe connectors refresh"
                onSelect={() =>
                  runAndClose(() => {
                    void (async () => {
                      await Promise.all([
                        refreshOverview(),
                        api.connectors.probeAll().catch(() => null),
                      ]);
                      toast.success('已完成系统概览与连接器探活同步');
                    })();
                  })
                }
              >
                <span className="cmdk-item-left">
                  <RefreshCw size={15} strokeWidth={1.75} />
                  <span>同步全局概览数据并探活开源接入点</span>
                </span>
                <span className="cmdk-item-meta">系统动作</span>
              </Command.Item>
            </Command.Group>
          </Command.List>

          <div className="cmdk-footer">
            <span>↑↓ 选择 · Enter 执行</span>
            <span>
              唤出快捷键 <Kbd size="1">⌘K</Kbd>
            </span>
          </div>
        </Command>
      </div>
    </div>
  );
}
