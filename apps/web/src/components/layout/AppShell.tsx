import { useEffect, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { AiCopilotDrawer } from '@/components/copilot/AiCopilotDrawer';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { resolveStudioHash, useStudioStore } from '@/store/useStudioStore';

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
      const resolved = resolveStudioHash(window.location.hash || '');
      if (resolved && resolved !== useStudioStore.getState().activeStudio) {
        navigateTo(resolved);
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
      <div
        className={`app-main ${isBleedCanvas ? 'is-bleed' : ''}`}
        style={
          isBleedCanvas
            ? {
                background: '#FFFFFF',
                boxShadow:
                  '0 1px 3px rgba(15, 23, 42, 0.04), 0 0 0 1px rgba(15, 23, 42, 0.06)',
              }
            : undefined
        }
      >
        {!isBleedCanvas && <Topbar />}
        <main
          id="view-host"
          className={`app-workspace ${isBleedCanvas ? 'is-bleed' : ''}`}
          data-active-studio={activeStudio}
          style={
            isBleedCanvas
              ? {
                  background: 'transparent',
                  padding: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                }
              : undefined
          }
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
