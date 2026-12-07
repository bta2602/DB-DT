'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { CookieChoiceContext } from './cookie-context';
import {
  CHOICE_COOKIE,
  currentChoice,
  setBrowserCookie,
  type CookieChoice,
} from '@/lib/studyhub/cookie-choice';
import { removeStoredWorkspacePreferences } from '@/lib/studyhub/browser-storage';
import {
  LOCALE_COOKIE,
  THEME_COOKIE,
  normalizeLocale,
  normalizeTheme,
  translate,
  type Locale,
  type Theme,
  type TranslationValues,
} from '@/lib/studyhub/i18n';

type Preferences = {
  locale: Locale;
  theme: Theme;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: Theme) => void;
  t: (source: string, values?: TranslationValues) => string;
};
const PreferencesContext = createContext<Preferences | null>(null);

export function PreferencesProvider({
  children,
  initialLocale = 'ru',
  initialTheme = 'light',
  initialChoice = null,
}: {
  children: ReactNode;
  initialLocale?: Locale;
  initialTheme?: Theme;
  initialChoice?: CookieChoice | null;
}) {
  const [locale, updateLocale] = useState(initialLocale);
  const [theme, updateTheme] = useState(initialTheme);
  const [choice, updateChoice] = useState(initialChoice);
  useEffect(() => {
    function sync() {
      const saved = currentChoice();
      if (saved) updateChoice(saved);
    }
    window.addEventListener('focus', sync);
    const channel =
      typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHOICE_COOKIE) : null;
    if (channel) channel.onmessage = sync;
    return () => {
      window.removeEventListener('focus', sync);
      channel?.close();
    };
  }, []);
  const choose = useCallback(
    (next: CookieChoice) => {
      setBrowserCookie(CHOICE_COOKIE, 'v1.' + next);
      updateChoice(next);
      if (next === 'preferences' && currentChoice() === 'preferences') {
        setBrowserCookie(LOCALE_COOKIE, locale);
        setBrowserCookie(THEME_COOKIE, theme);
      } else if (next === 'essential') {
        setBrowserCookie(LOCALE_COOKIE, '', 0);
        setBrowserCookie(THEME_COOKIE, '', 0);
        removeStoredWorkspacePreferences([LOCALE_COOKIE, THEME_COOKIE]);
      }
      if (typeof BroadcastChannel === 'function') {
        const channel = new BroadcastChannel(CHOICE_COOKIE);
        channel.postMessage('changed');
        channel.close();
      }
    },
    [locale, theme],
  );
  const choiceSettings = useMemo(() => ({ choice, choose }), [choice, choose]);
  const setLocale = useCallback((value: Locale) => {
    const next = normalizeLocale(value);
    updateLocale(next);
    document.documentElement.lang = next;
    if (currentChoice() === 'preferences') setBrowserCookie(LOCALE_COOKIE, next);
  }, []);
  const setTheme = useCallback((value: Theme) => {
    const next = normalizeTheme(value);
    updateTheme(next);
    document.documentElement.dataset.theme = next;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', next === 'dark' ? '#131726' : '#eff1f8');
    if (currentChoice() === 'preferences') setBrowserCookie(THEME_COOKIE, next);
  }, []);
  const t = useCallback(
    (source: string, values?: TranslationValues) => translate(source, locale, values),
    [locale],
  );
  const value = useMemo(
    () => ({ locale, theme, setLocale, setTheme, t }),
    [locale, theme, setLocale, setTheme, t],
  );
  return (
    <CookieChoiceContext.Provider value={choiceSettings}>
      <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
    </CookieChoiceContext.Provider>
  );
}

export function useI18n() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('PreferencesProvider is required');
  return context;
}
