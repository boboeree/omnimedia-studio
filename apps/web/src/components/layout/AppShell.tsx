import { useEffect, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { isStudioKey, useStudioStore } from '@/store/useStudioStore';

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const activeStudio = useStudioStore((s) => s.activeStudio);
  const navigateTo = useStudioStore((s) => s.navigateTo);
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
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [checkHealth, navigateTo, refreshOverview]);

  const isBleedCanvas = activeStudio === 'omnicut';

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="app-main">
        <Topbar />
        <main
          id="view-host"
          className={`app-workspace ${isBleedCanvas ? 'is-bleed' : ''}`}
          data-active-studio={activeStudio}
        >
          {children}
        </main>
      </div>
      <CommandPalette />
      <Toaster position="bottom-right" richColors closeButton />
    </div>
  );
}
