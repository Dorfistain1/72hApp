// App Texts as translators see them: every text the app shows, whether built into it or written in
// the Studio, and the file they are translated in outside the Studio (e.g. by an LLM).
import sample from '../../../Android/src/app/src/main/assets/knowledge_base_sample/snapshot.json';
import {
  addItem,
  ItemChangedError,
  ItemExistsError,
  ItemNotFoundError,
  liveItems,
  loadItem,
  saveItem,
  withText,
  type Language,
} from './knowledgeBase';
import { byCodePoint } from './snapshot';
import type { Studio } from './studio';

/**
 * The wording built into the app (its sample Knowledge Base): every App Text it shows, in cs and en.
 * The app shows a text from the Studio when there is one, and the built-in one only otherwise.
 */
export const BUILT_IN_APP_TEXTS: Record<string, Record<Language, string>> = sample.appTexts;

/** An App Text with its wording per language, as the side-by-side translation lists it. */
export interface AppTextRow {
  key: string;
  /** The Studio's wording; for a text not in the Studio yet, the app's built-in wording. */
  texts: Record<Language, string>;
  /** False: built into the app and not written in the Studio yet. */
  inStudio: boolean;
}

/** Every text the app shows and every App Text of the Draft, by key. */
export async function loadAppTexts(studio: Studio): Promise<AppTextRow[]> {
  const rows = new Map<string, AppTextRow>(
    Object.entries(BUILT_IN_APP_TEXTS).map(([key, texts]) => [key, { key, texts, inStudio: false }]),
  );
  for (const i of await liveItems(studio)) {
    if (i.content.type === 'appText') rows.set(i.content.key, { key: i.content.key, texts: i.content.texts, inStudio: true });
  }
  return [...rows.values()].sort((a, b) => byCodePoint(a.key, b.key));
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
 * A text built into the app comes into the Studio with the app's wording, since the app then takes all its
 * languages from the Studio. `seen`: the wording as it read when the translation began; if it reads otherwise
 * now, nothing is saved. Empty text removes the language.
 */
export async function translateAppText(studio: Studio, key: string, language: Language, seen: string, text: string): Promise<void> {
  const id = `text:${key}`;
  for (;;) {
    let item;
    try {
      item = await loadItem(studio, id);
    } catch (error) {
      if (!(error instanceof ItemNotFoundError) || !(key in BUILT_IN_APP_TEXTS)) throw error;
      const builtIn = BUILT_IN_APP_TEXTS[key];
      const current = builtIn[language] ?? '';
      if (current !== seen) throw new TranslationChangedError(key, current);
      try {
        await addItem(studio, { type: 'appText', key, texts: withText(builtIn, language, text) });
        return;
      } catch (e) {
        // Someone brought it into the Studio first: translate theirs.
        if (!(e instanceof ItemExistsError)) throw e;
        continue;
      }
    }
    const { content, version, deleted } = item;
    // Deleted meanwhile: a translation does not bring it back.
    if (deleted) throw new ItemNotFoundError(id);
    if (content.type !== 'appText') throw new Error(`"${id}" is not an App Text.`);
    const current = content.texts[language] ?? '';
    if (current !== seen) throw new TranslationChangedError(key, current);
    try {
      await saveItem(studio, id, { ...content, texts: withText(content.texts, language, text) }, version);
      return;
    } catch (error) {
      if (!(error instanceof ItemChangedError)) throw error;
    }
  }
}

/**
 * Every App Text's wording in `language`, by key, as a JSON file to translate outside the Studio:
 * translate the values, keep the keys and every `{placeholder}`. A text missing in `language` is empty.
 */
export function appTextsFile(rows: AppTextRow[], language: Language): string {
  const texts = [...rows].sort((a, b) => byCodePoint(a.key, b.key)).map((r) => [r.key, r.texts[language] ?? '']);
  return `${JSON.stringify(Object.fromEntries(texts), null, 2)}\n`;
}

/** A translation file the Studio cannot read; the message says where. */
export class AppTextsFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppTextsFileError';
  }
}

/**
 * Reads a translation file: JSON as [appTextsFile] writes it, or text with one `key = text` per line,
 * `\n` for a new line inside a text, `#` starting a comment line.
 */
export function readAppTextsFile(file: string): Record<string, string> {
  const text = file.replace(/^﻿/, '');
  if (/^\s*[[{]/.test(text)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new AppTextsFileError(`The file is not valid JSON: ${(e as Error).message}`);
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AppTextsFileError('The JSON must be one object of "key": "text" pairs.');
    }
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== 'string') throw new AppTextsFileError(`"${key}" must be a text in quotes.`);
    }
    return parsed as Record<string, string>;
  }
  const texts: Record<string, string> = {};
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.trimStart().startsWith('#')) return;
    const match = /^\s*([^=\s]+)\s*=\s?(.*)$/.exec(line);
    if (!match) throw new AppTextsFileError(`line ${i + 1} is not "key = text": ${line}`);
    texts[match[1]] = match[2].trimEnd().replace(/\\(n|\\)/g, (_, c: string) => (c === 'n' ? '\n' : '\\'));
  });
  return texts;
}

/** What an imported translation brings: the texts to take, by key, and what to warn about. */
export interface ImportCheck {
  /** Known keys with a text. */
  texts: Map<string, string>;
  /** Keys no App Text has, or blank texts; left out. */
  unknown: string[];
  /** Keys whose `{placeholders}` differ from the `from` language's; taken, but to be checked. */
  placeholders: string[];
}

/** Checks an imported translation against the App Texts, comparing placeholders with the `from` language. */
export function checkImport(rows: AppTextRow[], from: Language, imported: Record<string, string>): ImportCheck {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const result: ImportCheck = { texts: new Map(), unknown: [], placeholders: [] };
  for (const [key, text] of Object.entries(imported)) {
    const row = byKey.get(key);
    if (!row || !text.trim()) {
      result.unknown.push(key);
      continue;
    }
    result.texts.set(key, text);
    const source = row.texts[from];
    if (source !== undefined && placeholders(source) !== placeholders(text)) result.placeholders.push(key);
  }
  return result;
}

/** A text's `{placeholders}`, sorted, as one string to compare. */
function placeholders(text: string): string {
  return [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join(' ');
}
