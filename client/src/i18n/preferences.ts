// Language and theme preferences. They live in this browser only and are applied to <html>.
// The inline script in index.html applies the same values before first paint (no flash); keep the
// keys, defaults and attributes in the two places in step (covered by a test).
export type Lang = 'en' | 'ar';
export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const LANG_KEY = 'promptforge.language';
export const THEME_KEY = 'promptforge.theme';
export const LIGHT_QUERY = '(prefers-color-scheme: light)';
export const THEME_COLOR: Record<Theme, string> = { dark: '#0a0a10', light: '#f5f5f9' };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage disabled: fall back to defaults
  }
}
export function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the choice still applies for this session */
  }
}

export const readLang = (): Lang => (read(LANG_KEY) === 'ar' ? 'ar' : 'en');
export const readTheme = (): ThemePref => {
  const v = read(THEME_KEY);
  return v === 'light' || v === 'system' ? v : 'dark';
};

export function applyToDocument(lang: Lang, theme: Theme): void {
  const root = document.documentElement;
  root.lang = lang;
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  root.dataset['theme'] = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}
