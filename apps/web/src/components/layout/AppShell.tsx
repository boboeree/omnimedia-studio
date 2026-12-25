import { useEffect, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { AiCopilotDrawer } from '@/components/copilot/AiCopilotDrawer';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { isStudioKey, useStudioStore } from '@/store/useStudioStore';

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const activeStudio = useStudioStore((s) => s.activeStudio);
  const copilotOpen = useStudioStore((s) => s.copilotOpen);
  const navigateTo = useStudioStore((s) => s.navigateTo);
  const toggleCopilot = useStudioStore((s) => s.toggleCopilot);
  const refreshOverview = useStudioStore((s) => s.refreshOverview);
  const checkHealth = useStudioStore((s) => s.checkHealth);

  useEffect(() => {
    void checkHealth();
    void refreshOverview();

    const onHashChange = () => {
      const hashKey = (window.location.hash || '').replace(/^#/, '').trim();
      if (isStudioKey(hashKey) && hashKey !== useStudioStore.getState().activeStudio) {
        navigateTo(hashKey);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        toggleCopilot();
      }
    };

    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [checkHealth, navigateTo, refreshOverview, toggleCopilot]);

  const isBleedCanvas = activeStudio === 'omnicut';

  return (
    <div className={`app-shell ${copilotOpen ? 'is-copilot-open' : ''}`}>
      <Sidebar />
      <div className={`app-main ${isBleedCanvas ? 'is-bleed' : ''}`}>
        <Topbar />
        <main
          id="view-host"
          className={`app-workspace ${isBleedCanvas ? 'is-bleed' : ''}`}
          data-active-studio={activeStudio}
        >
          {children}
        </main>
      </div>
      <AiCopilotDrawer />
      <CommandPalette />
      <Toaster position="bottom-right" richColors closeButton />
    </div>
  );
}
