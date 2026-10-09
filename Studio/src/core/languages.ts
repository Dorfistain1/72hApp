import { requirePublisher } from './access';
import {
  DEFAULT_LANGUAGES,
  ItemChangedError,
  ItemNotFoundError,
  LANGUAGE_SETTINGS,
  liveItems,
  loadItem,
  saveItem,
  withText,
  type Language,
  type LanguageSettings,
} from './knowledgeBase';
import { byCodePoint, LANGUAGE_CODE } from './snapshot';
import type { Studio } from './studio';

/** Not a language code the Knowledge Base can offer, or not one it offers. */
export class InvalidLanguageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidLanguageError';
  }
}

/** The Draft's languages and Fallback Language. */
export async function loadLanguages(studio: Studio): Promise<LanguageSettings> {
  return (await savedSettings(studio)).settings;
}

/** The language settings as saved, and their version. Deleted (by rolling back to a Release from before them): the defaults. */
async function savedSettings(studio: Studio): Promise<{ settings: LanguageSettings; version: number }> {
  const { content, version, deleted } = await loadItem(studio, LANGUAGE_SETTINGS);
  if (deleted) return { settings: DEFAULT_LANGUAGES, version };
  if (content.type !== 'languages') throw new Error(`"${LANGUAGE_SETTINGS}" is not the language settings.`);
  return { settings: { languages: content.languages, fallback: content.fallback }, version };
}

/** Adds a language, e.g. `uk`, at the end of the language list. Publishers only. */
export async function addLanguage(studio: Studio, code: string): Promise<Language> {
  const language = normalised(code);
  if (!LANGUAGE_CODE.test(language)) {
    throw new InvalidLanguageError(`"${code.trim()}" is not a language code like "uk" or "pt-BR".`);
  }
  await changeLanguages(studio, (settings) => {
    if (settings.languages.includes(language)) throw new InvalidLanguageError(`The Knowledge Base already has "${language}".`);
    return { ...settings, languages: [...settings.languages, language] };
  });
  return language;
}

/** Makes one of the languages the Fallback Language. Publishers only. */
export async function setFallbackLanguage(studio: Studio, language: Language): Promise<void> {
  await changeLanguages(studio, (settings) => {
    if (!settings.languages.includes(language)) throw new InvalidLanguageError(`The Knowledge Base has no "${language}" to fall back to.`);
    return { ...settings, fallback: language };
  });
}

/** Saves a change of the language settings; a save landing meanwhile is not overwritten, the change is made on top of it. */
async function changeLanguages(studio: Studio, change: (settings: LanguageSettings) => LanguageSettings): Promise<void> {
  await requirePublisher(studio);
  for (;;) {
    const { settings, version } = await savedSettings(studio);
    try {
      await saveItem(studio, LANGUAGE_SETTINGS, { type: 'languages', ...change(settings) }, version);
      return;
    } catch (error) {
      if (!(error instanceof ItemChangedError)) throw error;
    }
  }
}

/** `UK ` as `uk`, `pt-br` as `pt-BR`; anything with more parts is left as typed, for the check to refuse. */
function normalised(code: string): string {
  const parts = code.trim().split('-');
  if (parts.length > 2) return code;
  const [language, region] = parts;
  return region === undefined ? language.toLowerCase() : `${language.toLowerCase()}-${region.toUpperCase()}`;
}

/** An App Text with its wording per language, as the side-by-side translation lists it. */
export interface AppTextRow {
  id: string;
  key: string;
  texts: Record<Language, string>;
}

/** Every App Text of the Draft, by key. */
export async function loadAppTexts(studio: Studio): Promise<AppTextRow[]> {
  return (await liveItems(studio))
    .flatMap((i) => (i.content.type === 'appText' ? [{ id: i.id, key: i.content.key, texts: i.content.texts }] : []))
    .sort((a, b) => byCodePoint(a.key, b.key));
}

/** The translation was changed by someone else after it was opened; `current` is how it reads now. */
export class TranslationChangedError extends Error {
  constructor(
    readonly key: string,
    readonly current: string,
  ) {
    super(`Someone changed "${key}" in the meantime. It now reads "${current}". Nothing was saved.`);
    this.name = 'TranslationChangedError';
  }
}

/**
 * Saves an App Text's wording in one language; its other languages stay as they are, even if changed meanwhile.
 * `seen`: the wording as it read when the translation began; if it reads otherwise now, nothing is saved.
 * Empty text removes the language.
 */
export async function translateAppText(studio: Studio, id: string, language: Language, seen: string, text: string): Promise<void> {
  for (;;) {
    const { content, version, deleted } = await loadItem(studio, id);
    // Deleted meanwhile: a translation does not bring it back.
    if (deleted) throw new ItemNotFoundError(id);
    if (content.type !== 'appText') throw new Error(`"${id}" is not an App Text.`);
    const current = content.texts[language] ?? '';
    if (current !== seen) throw new TranslationChangedError(content.key, current);
    try {
      await saveItem(studio, id, { ...content, texts: withText(content.texts, language, text) }, version);
      return;
    } catch (error) {
      if (!(error instanceof ItemChangedError)) throw error;
    }
  }
}
