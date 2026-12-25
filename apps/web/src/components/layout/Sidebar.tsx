import { Tooltip } from '@radix-ui/themes';
import { ChevronDown, ChevronUp, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { STUDIO_ICONS } from './studioIcons';
import {
  STUDIO_GROUPS,
  STUDIO_REGISTRY,
  useStudioStore,
} from '@/store/useStudioStore';
import type { StudioKey } from '@/types/models';

export function Sidebar() {
  const activeStudio = useStudioStore((s) => s.activeStudio);
  const navDensity = useStudioStore((s) => s.navDensity);
  const overviewStats = useStudioStore((s) => s.overviewStats);
  const healthOnline = useStudioStore((s) => s.healthOnline);
  const mobileSidebarOpen = useStudioStore((s) => s.mobileSidebarOpen);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const toggleNavDensity = useStudioStore((s) => s.toggleNavDensity);
  const setMobileSidebarOpen = useStudioStore((s) => s.setMobileSidebarOpen);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);
  const checkHealth = useStudioStore((s) => s.checkHealth);

  const getBadgeCount = (key: StudioKey): number | null => {
    switch (key) {
      case 'radar':
        return overviewStats.trends || null;
      case 'aihot':
        return overviewStats.ai_selected || null;
      case 'calendar':
        return overviewStats.calendar_items || null;
      case 'editorial':
        return overviewStats.articles || null;
      case 'video':
        return overviewStats.videos || null;
      case 'extractor':
        return overviewStats.assets || null;
      case 'replicator':
        return overviewStats.dossiers || null;
      case 'publisher':
        return overviewStats.jobs || null;
      case 'autopilot':
        return overviewStats.autopilot_runs || null;
      default:
        return null;
    }
  };

  const handleToggleDensity = () => {
    const next = toggleNavDensity();
    toast.message(next === 'full' ? '已展开全部菜单' : '已收起次要菜单');
  };

  const handleRefreshStatus = async () => {
    await Promise.all([refreshOverview(), checkHealth()]);
    toast.success('系统状态与概览数据已同步');
  };

  const handleQuickNew = () => {
    navigateTo('trinity');
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const el = document.getElementById('workbench-quick-input') as HTMLInputElement | null;
        if (el) {
          el.focus();
          el.select();
        }
      }, 45);
    }
  };

  const statusText = healthOnline ? '服务运行中' : '服务未连接';

  return (
    <>
      <aside
        id="sidebar"
        className={`app-sidebar ${navDensity === 'full' ? 'pro-open' : ''} ${
          mobileSidebarOpen ? 'is-mobile-open' : ''
        }`}
        aria-label="主导航"
      >
        <div className="sidebar-brand">
          <div className="sidebar-brand-lockup">
            <div className="sidebar-brand-logo" aria-hidden="true">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.35"
                strokeLinecap="round"
              >
                <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
              </svg>
            </div>
            <span className="sidebar-brand-title">声浪工坊</span>
            <span className="sidebar-brand-version studio-mono">v6</span>
          </div>
        </div>

        <div className="sidebar-cta-wrap">
          <button
            id="btn-new-campaign"
            type="button"
            className="sidebar-primary-action"
            onClick={handleQuickNew}
          >
            <Plus size={14} strokeWidth={2.1} aria-hidden="true" />
            <span>快速新建</span>
          </button>
        </div>

        <nav className="sidebar-scroll" role="navigation">
          {STUDIO_GROUPS.map((grp) => {
            const primaryDiscoveryKeys: StudioKey[] = [
              'radar',
              'aihot',
              'replicator',
              'harvester',
            ];
            const visibleItems = STUDIO_REGISTRY.filter(
              (item) =>
                item.group === grp.id &&
                (navDensity === 'full' ||
                  item.compactCore ||
                  primaryDiscoveryKeys.includes(item.key)),
            ).sort((a, b) => {
              if (grp.id !== 'discovery') return 0;
              const ia = primaryDiscoveryKeys.indexOf(a.key);
              const ib = primaryDiscoveryKeys.indexOf(b.key);
              if (ia !== -1 && ib !== -1) return ia - ib;
              if (ia !== -1) return -1;
              if (ib !== -1) return 1;
              return 0;
            });
            if (!visibleItems.length) return null;

            return (
              <div key={grp.id} className="sidebar-group">
                <div className="sidebar-group-heading">{grp.label}</div>
                {visibleItems.map((item) => {
                  const Icon = STUDIO_ICONS[item.key];
                  const isActive = activeStudio === item.key;
                  const count = getBadgeCount(item.key);
                  const navLabel = item.key === 'replicator' ? '爆款复制' : item.label;

                  return (
                    <button
                      key={item.key}
                      id={`nav-${item.key}`}
                      data-view={item.key}
                      type="button"
                      className={`sidebar-nav-btn ${isActive ? 'is-active' : ''}`}
                      onClick={() => navigateTo(item.key)}
                    >
                      <span className="sidebar-nav-btn-main">
                        <span className="sidebar-nav-icon" aria-hidden="true">
                          <Icon size={15} strokeWidth={isActive ? 2 : 1.75} />
                        </span>
                        <span className="sidebar-nav-label">{navLabel}</span>
                      </span>
                      {count !== null && count > 0 ? (
                        <span className="sidebar-nav-count">{count}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}

          <button
            id="btn-expand-all-studios"
            type="button"
            className="sidebar-disclosure-btn"
            onClick={handleToggleDensity}
          >
            <span id="nav-expand-label">
              {navDensity === 'full' ? '收起次要菜单' : '展开全部菜单'}
            </span>
            <span id="nav-expand-arrow" aria-hidden="true">
              {navDensity === 'full' ? (
                <ChevronUp size={13.5} strokeWidth={1.8} />
              ) : (
                <ChevronDown size={13.5} strokeWidth={1.8} />
              )}
            </span>
          </button>
        </nav>

        {/* Screen-reader / E2E overview metrics mirror */}
        <div className="sidebar-stats-sr" aria-hidden="true">
          <strong id="stat-ai-selected">{overviewStats.ai_selected}</strong>
          <strong id="stat-trends">
            {overviewStats.trends} / {overviewStats.dossiers}
          </strong>
          <strong id="stat-assets">{overviewStats.assets}</strong>
          <strong id="stat-outputs">
            {overviewStats.articles} / {overviewStats.videos}
          </strong>
          <strong id="stat-jobs">{overviewStats.jobs}</strong>
        </div>

        <div className="sidebar-footer">
          <span className="sidebar-status-indicator">
            <i
              id="health-dot"
              className={`status-dot ${healthOnline ? '' : 'is-offline'}`}
            />
            <span id="health-label">{statusText}</span>
          </span>
          <Tooltip content="同步引擎状态与实时指标">
            <button
              id="btn-refresh-overview"
              type="button"
              className="sidebar-refresh-btn"
              aria-label="刷新系统状态"
              onClick={() => void handleRefreshStatus()}
            >
              <RefreshCw size={12} strokeWidth={1.8} />
            </button>
          </Tooltip>
        </div>
      </aside>

      <div
        id="sidebar-backdrop"
        className={`sidebar-backdrop ${mobileSidebarOpen ? 'is-open' : ''}`}
        aria-hidden="true"
        onClick={() => setMobileSidebarOpen(false)}
      />
    </>
  );
}
