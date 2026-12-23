import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { ar } from './ar';
import { en, type Messages } from './en';
import { LANG_KEY, LIGHT_QUERY, THEME_KEY, applyToDocument, readLang, readTheme, store, type Lang, type ThemePref } from './preferences';

export type { Messages } from './en';
export type { Lang, ThemePref } from './preferences';

const DICTIONARIES: Record<Lang, Messages> = { en, ar };

/** A message chosen now and rendered in whatever language is active when it is shown. */
export type Msg = (t: Messages) => string;

interface I18n {
  lang: Lang;
  t: Messages;
  setLang: (lang: Lang) => void;
  theme: ThemePref;
  setTheme: (theme: ThemePref) => void;
  /** Date and time in the active language, with Western digits like the rest of the figures. */
  formatDate: (iso: string) => string;
}

const formatDateFor = (lang: Lang) => (iso: string) => new Date(iso).toLocaleString(lang === 'ar' ? 'ar-u-nu-latn-ca-gregory' : undefined);

const Ctx = createContext<I18n>({ lang: 'en', t: en, setLang: () => {}, theme: 'dark', setTheme: () => {}, formatDate: formatDateFor('en') });

export const useI18n = () => useContext(Ctx);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readLang);
  const [theme, setThemeState] = useState<ThemePref>(readTheme);
  const systemLight = useMediaQuery(LIGHT_QUERY, false);
  const resolved = theme === 'system' ? (systemLight ? 'light' : 'dark') : theme;

  useLayoutEffect(() => applyToDocument(lang, resolved), [lang, resolved]);

  const value = useMemo<I18n>(
    () => ({
      lang,
      t: DICTIONARIES[lang],
      theme,
      setLang: (l) => {
        store(LANG_KEY, l);
        setLangState(l);
      },
      setTheme: (p) => {
        store(THEME_KEY, p);
        setThemeState(p);
      },
      formatDate: formatDateFor(lang),
    }),
    [lang, theme],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
