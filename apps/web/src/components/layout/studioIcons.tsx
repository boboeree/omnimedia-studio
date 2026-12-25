import type { LucideIcon } from 'lucide-react';
import {
  Blocks,
  Bot,
  Calendar,
  Clapperboard,
  FileText,
  FileVideo,
  Film,
  FlaskConical,
  Layers,
  Newspaper,
  Rss,
  Send,
  SlidersHorizontal,
  Wand2,
  Zap,
} from 'lucide-react';
import type { StudioKey } from '@/types/models';

export const STUDIO_ICONS: Record<StudioKey, LucideIcon> = {
  trinity: Layers,
  omnicut: Film,
  autopilot: Zap,
  agent: Bot,
  calendar: Calendar,
  radar: Rss,
  aihot: Newspaper,
  harvester: FileVideo,
  replicator: FlaskConical,
  extractor: Wand2,
  editorial: FileText,
  video: Clapperboard,
  publisher: Send,
  connectors: Blocks,
  settings: SlidersHorizontal,
};
