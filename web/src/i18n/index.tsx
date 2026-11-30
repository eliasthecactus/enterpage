import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LANGUAGES, type Language, type LanguagePref } from '../../../shared/schema';
import { ApiError } from '../api';
import { loadPrefs } from '../prefs';
import { de, type Messages } from './de';
import { en } from './en';
import { fr } from './fr';
import { it } from './it';

export type { Messages };

const DICTIONARIES: Record<Language, Messages> = { de, fr, it, en };

/** Each language in its own name, so people find theirs. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  de: 'Deutsch',
  fr: 'Français',
  it: 'Italiano',
  en: 'English',
};

const HTML_LANG: Record<Language, string> = { de: 'de-CH', fr: 'fr-CH', it: 'it-CH', en: 'en' };
/** For browser languages we don't have. */
const FALLBACK: Language = 'en';

const isLanguage = (v: unknown): v is Language => (LANGUAGES as readonly unknown[]).includes(v);

/** First supported language from the browser's list (Edge: Settings > Languages). */
export function browserLanguage(): Language {
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of tags) {
    const base = tag?.toLowerCase().split('-')[0];
    if (isLanguage(base)) return base;
  }
  return FALLBACK;
}


interface I18n {
  /** Language in use. */
  lang: Language;
  /** What the person chose; "auto" follows the browser. */
  pref: LanguagePref;
  browserLang: Language;
  t: Messages;
  setPref: (pref: LanguagePref) => void;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  // The saved choice is part of the personal settings; the page keeps them in sync via setPref.
  const [pref, setPref] = useState<LanguagePref>(() => loadPrefs()?.language ?? 'auto');
  const [browserLang, setBrowserLang] = useState(browserLanguage);

  useEffect(() => {
    const onChange = () => setBrowserLang(browserLanguage());
    window.addEventListener('languagechange', onChange);
    return () => window.removeEventListener('languagechange', onChange);
  }, []);

  const lang = pref === 'auto' ? browserLang : pref;

  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
  }, [lang]);

  const value = useMemo(() => ({ lang, pref, browserLang, t: DICTIONARIES[lang], setPref }), [lang, pref, browserLang, setPref]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('I18nProvider missing');
  return ctx;
}

export const useT = () => useI18n().t;

/** Translated text for an API or network error. Server texts are German, so they are not shown as is. */
export function errorText(err: unknown, t: Messages): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400: {
        const fields = [...new Set(err.issues.map((i) => i.path).filter(Boolean))];
        return fields.length ? `${t.errors.invalid} (${fields.join(', ')})` : t.errors.invalid;
      }
      case 401:
        return t.errors.unauthorized;
      case 403:
        return t.errors.forbidden;
      case 404:
        return t.errors.notFound;
      case 409:
        return t.errors.conflict;
      case 413:
        return t.errors.tooLarge;
      case 415:
        return t.errors.unsupportedImage;
      case 429:
        return t.errors.tooMany;
      default:
        return err.status >= 500 ? t.errors.server : t.errors.generic(err.status);
    }
  }
  if (err instanceof TypeError) return t.errors.network;
  return t.errors.unknown;
}
