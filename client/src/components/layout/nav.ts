import type { IconName } from '../ui/Icon';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  summary: string;
  /** Implementation phase in which the page becomes functional. Absent for Home. */
  phase?: number;
  /** True once the page is functional in the current build. */
  available?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: 'home', summary: 'Overview and navigation' },
  {
    to: '/analyzer',
    label: 'Analyzer',
    icon: 'analyzer',
    summary: 'Score a prompt, see what is missing, and get an optimized version.',
    phase: 4,
    available: true,
  },
  {
    to: '/projects',
    label: 'Projects',
    icon: 'builder',
    summary: 'Project-aware prompt builder: instructions, knowledge and memory become context-aware prompts.',
    phase: 5,
    available: true,
  },
  {
    to: '/playground',
    label: 'Playground',
    icon: 'playground',
    summary: 'Run a prompt and inspect the response and metrics.',
    phase: 3,
    available: true,
  },
  {
    to: '/comparison',
    label: 'Comparison',
    icon: 'comparison',
    summary: 'Compare two prompts: local diff, AI evaluation, or an optional run of both.',
    phase: 6,
    available: true,
  },
  {
    to: '/library',
    label: 'Library',
    icon: 'library',
    summary: 'Save, organize, search, and reuse your prompts.',
    phase: 6,
    available: true,
  },
];
