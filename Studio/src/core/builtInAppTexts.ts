// Every text the app shows: built into it, or written in the Studio.
import sample from '../../../Android/src/app/src/main/assets/knowledge_base_sample/snapshot.json';
import type { Item, Language } from './knowledgeBase';
import { byCodePoint } from './snapshot';

/**
 * The wording built into the app (its sample Knowledge Base): every App Text it shows, in cs and en.
 * The app shows a text from the Studio when there is one, and the built-in one only otherwise.
 */
export const BUILT_IN_APP_TEXTS: Record<string, Record<Language, string>> = sample.appTexts;

/** An App Text with its wording per language, as translators see it. */
export interface AppTextRow {
  key: string;
  /** The Studio's wording; for a text not in the Studio yet, the app's built-in wording. */
  texts: Record<Language, string>;
  /** False: built into the app and not written in the Studio yet. */
  inStudio: boolean;
}

/** Every text the app shows and every App Text among the Draft's `live` items, by key. */
export function appTextRowsOf(live: Item[]): AppTextRow[] {
  const rows = new Map<string, AppTextRow>(
    Object.entries(BUILT_IN_APP_TEXTS).map(([key, texts]) => [key, { key, texts, inStudio: false }]),
  );
  for (const i of live) {
    if (i.content.type === 'appText') rows.set(i.content.key, { key: i.content.key, texts: i.content.texts, inStudio: true });
  }
  return [...rows.values()].sort((a, b) => byCodePoint(a.key, b.key));
}
