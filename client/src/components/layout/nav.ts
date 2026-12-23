import type { Messages } from '../../i18n';
import type { IconName } from '../ui/Icon';

export interface NavItem {
  to: string;
  key: keyof Messages['shell']['nav'];
  icon: IconName;
}

// Projects is the product; everything after it is a supporting tool.
export const NAV_ITEMS: NavItem[] = [
  { to: '/projects', key: 'projects', icon: 'builder' },
  { to: '/analyzer', key: 'analyzer', icon: 'analyzer' },
  { to: '/comparison', key: 'comparison', icon: 'comparison' },
  { to: '/library', key: 'library', icon: 'library' },
  { to: '/playground', key: 'playground', icon: 'playground' },
];
