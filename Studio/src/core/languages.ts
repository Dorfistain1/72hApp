import { requirePublisher } from './access';
import {
  DEFAULT_LANGUAGES,
  ItemChangedError,
  LANGUAGE_SETTINGS,
  loadItem,
  saveItem,
  type Language,
  type LanguageSettings,
} from './knowledgeBase';
import { LANGUAGE_CODE } from './snapshot';
import type { Studio } from './studio';

const namers = new Map<Language, Intl.DisplayNames>();

/** A language named in `inLanguage` (else in English), e.g. `Czech (cs)` or `čeština (cs)`; an unknown code as itself. */
export function languageName(code: Language, inLanguage: Language): string {
  let namer = namers.get(inLanguage);
  if (!namer) {
    try {
      namer = new Intl.DisplayNames([inLanguage, 'en'], { type: 'language' });
    } catch {
      namer = new Intl.DisplayNames(['en'], { type: 'language' });
    }
    namers.set(inLanguage, namer);
  }
  let name: string | undefined;
  try {
    name = namer.of(code);
  } catch {
    name = undefined;
  }
  return name && name !== code ? `${name} (${code})` : code;
}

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
