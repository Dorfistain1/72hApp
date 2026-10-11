import { createContext, Fragment, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { BUILT_IN_STUDIO_TEXTS, CONFIRM_TEXTS, type ConfirmKey, type Language, type StudioCountKey, type StudioTextKey } from '../core';
import { setDisplayLanguage } from './format';

/** Values filled into a text's `{name}`s. */
type Values = Record<string, string | number>;

/** The Studio's wording of `key` in the chosen Studio language. */
export interface T {
  (key: StudioTextKey, values?: Values): string;
  /** The same, with `{name}`s filled by elements, e.g. a link inside a sentence. */
  rich(key: StudioTextKey, values: Record<string, ReactNode>): ReactNode;
  /** The form of `key` for `count` in the Studio language (`key.one`, `key.few`…), with `count` filled into `{count}`. */
  count(key: StudioCountKey, count: number, values?: Values): string;
  /** A confirmation, always in the Studio's built-in English, whatever the Studio language. */
  confirm(key: ConfirmKey, values?: Values): string;
}

interface StudioTexts {
  t: T;
  /** The language the Studio is shown in. */
  language: Language;
  setLanguage: (language: Language) => void;
  /** The Studio's wording as written in the Draft, once it has loaded. */
  setTexts: (texts: Record<string, Record<Language, string>>) => void;
  /** The Studio's wording in `language` rather than the Studio language, e.g. for an exported document. */
  wordingIn: (language: Language) => (key: StudioTextKey, values?: Values) => string;
}

/** What the Studio is written in; every text has it built in. */
const STUDIO_FALLBACK: Language = 'en';
const STORED_LANGUAGE = 'studio.language';

const Context = createContext<StudioTexts | null>(null);

/** Holds the Studio language, a convenience of this browser only, and the Studio's wording. */
export function StudioTextsProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => stored() ?? STUDIO_FALLBACK);
  const [texts, setTexts] = useState<Record<string, Record<Language, string>>>(BUILT_IN_STUDIO_TEXTS);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try {
      localStorage.setItem(STORED_LANGUAGE, next);
    } catch {
      // Not remembered in this browser; it still applies until the page is closed.
    }
  }, []);

  const wordingIn = useCallback(
    (language: Language) => (key: StudioTextKey, values?: Values) => {
      const versions = texts[key] ?? BUILT_IN_STUDIO_TEXTS[key];
      return fill(versions?.[language]?.trim() ? versions[language] : (versions?.[STUDIO_FALLBACK] ?? key), values);
    },
    [texts],
  );

  const t = useMemo(() => {
    setDisplayLanguage(language);
    const inLanguage = wordingIn(language);
    const wording = (key: string) => inLanguage(key as StudioTextKey);
    const t = ((key: StudioTextKey, values?: Values) => inLanguage(key, values)) as T;
    t.rich = (key, values) =>
      wording(key)
        .split(/(\{\w+\})/)
        .map((part, i) => {
          const name = /^\{(\w+)\}$/.exec(part)?.[1];
          return <Fragment key={i}>{name !== undefined && name in values ? values[name] : part}</Fragment>;
        });
    const plural = new Intl.PluralRules(language);
    t.count = (key, count, values) => {
      const form = `${key}.${plural.select(count)}`;
      return fill(wording(form in BUILT_IN_STUDIO_TEXTS ? form : `${key}.other`), { ...values, count });
    };
    t.confirm = (key, values) => fill(CONFIRM_TEXTS[key], values);
    return t;
  }, [language, wordingIn]);

  const value = useMemo(() => ({ t, language, setLanguage, setTexts, wordingIn }), [t, language, setLanguage, wordingIn]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** `text` with its `{name}`s filled from `values`; a name with no value stays as it is. */
function fill(text: string, values: Values = {}): string {
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in values ? String(values[name]) : all));
}

function stored(): Language | null {
  try {
    return localStorage.getItem(STORED_LANGUAGE);
  } catch {
    return null;
  }
}

export function useStudioTexts(): StudioTexts {
  const value = useContext(Context);
  if (!value) throw new Error('The Studio texts are not provided.');
  return value;
}

/** The function giving the Studio's wording in the chosen language. */
export function useT(): T {
  return useStudioTexts().t;
}
