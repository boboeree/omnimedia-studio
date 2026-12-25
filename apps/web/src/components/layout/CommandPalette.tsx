import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { Button, Kbd, Text } from '@radix-ui/themes';
import {
  ArrowRight,
  Bot,
  Clapperboard,
  FileText,
  Film,
  LayoutGrid,
  RefreshCw,
  Search,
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
              placeholder="搜索 15 个功能模块、快捷指令，或输入选题直接开始写文章/做视频..."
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
                  未匹配到现成模块，可用该输入作为新选题直接开始创作
                </Text>
                {query.trim() ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                    <Button
                      size="1"
                      variant="soft"
                      color="gray"
                      type="button"
                      onClick={() =>
                        runAndClose(() => {
                          setActiveTopic(query.trim(), { source: 'custom', title: query.trim() });
                          navigateTo('editorial', { topic: query.trim() });
                        })
                      }
                    >
                      <FileText size={13} />
                      写公众号：「{query.trim().slice(0, 18)}」
                    </Button>
                    <Button
                      size="1"
                      type="button"
                      style={{ backgroundColor: '#09090B', color: '#FFFFFF' }}
                      onClick={() =>
                        runAndClose(() => {
                          setActiveTopic(query.trim(), { source: 'custom', title: query.trim() });
                          navigateTo('video', { topic: query.trim() });
                        })
                      }
                    >
                      <Clapperboard size={13} />
                      做视频：「{query.trim().slice(0, 18)}」
                    </Button>
                  </div>
                ) : null}
              </div>
            </Command.Empty>

            {query.trim() ? (
              <Command.Group heading="快速开始创作">
                <Command.Item
                  value={`写公众号 写文章 ${query}`}
                  onSelect={() =>
                    runAndClose(() => {
                      setActiveTopic(query.trim(), { source: 'custom', title: query.trim() });
                      navigateTo('editorial', { topic: query.trim() });
                      toast.success(`已载入新选题：${query.trim().slice(0, 24)}`);
                    })
                  }
                >
                  <span className="cmdk-item-left">
                    <FileText size={15} strokeWidth={1.75} />
                    <span>以「{query.trim()}」开始公众号写作</span>
                  </span>
                  <span className="cmdk-item-meta">写公众号</span>
                </Command.Item>
                <Command.Item
                  value={`做视频 一键成片 ${query}`}
                  onSelect={() =>
                    runAndClose(() => {
                      setActiveTopic(query.trim(), { source: 'custom', title: query.trim() });
                      navigateTo('video', { topic: query.trim() });
                      toast.success(`已载入新选题：${query.trim().slice(0, 24)}`);
                    })
                  }
                >
                  <span className="cmdk-item-left">
                    <Clapperboard size={15} strokeWidth={1.75} />
                    <span>以「{query.trim()}」一键生成短视频或播客</span>
                  </span>
                  <span className="cmdk-item-meta">一键成片</span>
                </Command.Item>
                <Command.Item
                  value={`工作台 ${query}`}
                  onSelect={() =>
                    runAndClose(() => {
                      setActiveTopic(query.trim(), { source: 'custom', title: query.trim() });
                      navigateTo('trinity', { topic: query.trim() });
                      toast.success(`已带入工作台：${query.trim().slice(0, 24)}`);
                    })
                  }
                >
                  <span className="cmdk-item-left">
                    <ArrowRight size={15} strokeWidth={1.75} />
                    <span>将「{query.trim()}」设为选题并打开工作台</span>
                  </span>
                  <span className="cmdk-item-meta">工作台</span>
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
                        <span className="cmdk-item-meta">
                          #{item.key === 'trinity' ? 'workbench' : item.key}
                        </span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              );
            })}

            <Command.Group heading="常用快捷指令">
              <Command.Item
                value="打开 收起 右侧全局 AI 助手 67 Tools copilot assistant ⌘J"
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
                      ? '收起右侧 AI 助手 (67 项工具)'
                      : '展开右侧 AI 助手 (67 项工具)'}
                  </span>
                </span>
                <span className="cmdk-item-meta">⌘J</span>
              </Command.Item>

              <Command.Item
                value="打开 视频剪辑 多轨时间轴 字幕配音 导出剪映 omnicut"
                onSelect={() => runAndClose(() => navigateTo('omnicut'))}
              >
                <span className="cmdk-item-left">
                  <Film size={15} strokeWidth={1.75} />
                  <span>进入视频剪辑时间轴 (多轨字幕配音与导剪映草稿)</span>
                </span>
                <span className="cmdk-item-meta">视频剪辑</span>
              </Command.Item>

              <Command.Item
                value="人工 AI 工具 1:1 能力覆盖矩阵 全景对齐 15 模块 67 Tools parity matrix"
                onSelect={() =>
                  runAndClose(() => navigateTo('agent', { tab: 'parity' }))
                }
              >
                <span className="cmdk-item-left">
                  <Bot size={15} strokeWidth={1.75} />
                  <span>查看 AI 智能体 · 15 模块 1:1 工具能力矩阵</span>
                </span>
                <span className="cmdk-item-meta">100% 对齐</span>
              </Command.Item>

              <Command.Item
                value="业务数据模型与实体图谱 6 域 16 实体 SQLite 实例 ontology domain entity instance"
                onSelect={() =>
                  runAndClose(() => navigateTo('agent', { tab: 'ontology' }))
                }
              >
                <span className="cmdk-item-left">
                  <Bot size={15} strokeWidth={1.75} />
                  <span>查看 业务数据模型与实体图谱 (6 大业务域 · 16 核心实体)</span>
                </span>
                <span className="cmdk-item-meta">数据模型</span>
              </Command.Item>

              <Command.Item
                value="通用 Agent Harness 底座 Claude Agent SDK DeepSeek Harness dsh Cordis MCP"
                onSelect={() =>
                  runAndClose(() => navigateTo('agent', { tab: 'harness' }))
                }
              >
                <span className="cmdk-item-left">
                  <Bot size={15} strokeWidth={1.75} />
                  <span>打开 AI 智能体驱动引擎设置 (Claude SDK · DeepSeek dsh · MCP)</span>
                </span>
                <span className="cmdk-item-meta">引擎设置</span>
              </Command.Item>

              <Command.Item
                value="收起次要菜单 展开全部菜单 切换导航密度 toggle density"
                onSelect={() =>
                  runAndClose(() => {
                    const next = toggleNavDensity();
                    toast.message(next === 'full' ? '已展开全部菜单' : '已收起次要菜单');
                  })
                }
              >
                <span className="cmdk-item-left">
                  <LayoutGrid size={15} strokeWidth={1.75} />
                  <span>
                    {navDensity === 'full' ? '收起左侧次要菜单' : '展开左侧全部菜单'}
                  </span>
                </span>
                <span className="cmdk-item-meta">菜单显示</span>
              </Command.Item>

              <Command.Item
                value="探测全部 16 个外部插件并刷新系统数据 probe connectors refresh"
                onSelect={() =>
                  runAndClose(() => {
                    void (async () => {
                      await Promise.all([
                        refreshOverview(),
                        api.connectors.probeAll().catch(() => null),
                      ]);
                      toast.success('已完成全站数据与插件连接状态同步');
                    })();
                  })
                }
              >
                <span className="cmdk-item-left">
                  <RefreshCw size={15} strokeWidth={1.75} />
                  <span>刷新全站统计数据并检测插件中心连接状态</span>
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
