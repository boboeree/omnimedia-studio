import { AppShell } from '@/components/layout/AppShell';
import { useStudioStore } from '@/store/useStudioStore';
import { AgentStudioPage } from '@/pages/AgentStudioPage';
import { AihotPage } from '@/pages/AihotPage';
import { AutopilotPage } from '@/pages/AutopilotPage';
import { CalendarPage } from '@/pages/CalendarPage';
import { ConnectorsPage } from '@/pages/ConnectorsPage';
import { EditorialPage } from '@/pages/EditorialPage';
import { ExtractorPage } from '@/pages/ExtractorPage';
import { HarvesterPage } from '@/pages/HarvesterPage';
import { OmniCutPage } from '@/pages/OmniCutPage';
import { PublisherPage } from '@/pages/PublisherPage';
import { RadarPage } from '@/pages/RadarPage';
import { ReplicatorPage } from '@/pages/ReplicatorPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { TrinityPage } from '@/pages/TrinityPage';
import { VideoStudioPage } from '@/pages/VideoStudioPage';
import type { StudioKey } from '@/types/models';

const PAGE_COMPONENTS: Record<StudioKey, () => JSX.Element> = {
  trinity: TrinityPage,
  omnicut: OmniCutPage,
  autopilot: AutopilotPage,
  agent: AgentStudioPage,
  calendar: CalendarPage,
  radar: RadarPage,
  aihot: AihotPage,
  harvester: HarvesterPage,
  replicator: ReplicatorPage,
  extractor: ExtractorPage,
  editorial: EditorialPage,
  video: VideoStudioPage,
  publisher: PublisherPage,
  connectors: ConnectorsPage,
  settings: SettingsPage,
};

export function App() {
  const activeStudio = useStudioStore((s) => s.activeStudio);
  const ActivePage = PAGE_COMPONENTS[activeStudio] || TrinityPage;

  return (
    <AppShell>
      <ActivePage />
    </AppShell>
  );
}

export default App;
