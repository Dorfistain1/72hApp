// Every text the app and the Studio show: built into them, or written in the Studio.
import sample from '../../../Android/src/app/src/main/assets/knowledge_base_sample/snapshot.json';
import {
  BUILT_IN_STUDIO_TEXTS,
  CONFIRM_TEXTS,
  PUBLISHER_TEXT_PREFIX,
  STUDIO_TEXT_PREFIX,
  type ConfirmKey,
  type StudioCountKey,
  type StudioTextKey,
} from './builtInStudioTexts';
import type { Item, Language } from './knowledgeBase';
import { byCodePoint } from './snapshot';

export { BUILT_IN_STUDIO_TEXTS, CONFIRM_TEXTS, PUBLISHER_TEXT_PREFIX, STUDIO_TEXT_PREFIX, type ConfirmKey, type StudioCountKey, type StudioTextKey };

/** Whether only Publishers may word the text `key`: a Studio Text only they see. */
export function isPublisherText(key: string): boolean {
  return key.startsWith(PUBLISHER_TEXT_PREFIX);
}

/**
 * The wording built into the app (its sample Knowledge Base): every App Text it shows, in cs and en.
 * The app shows a text from the Studio when there is one, and the built-in one only otherwise.
 */
export const BUILT_IN_APP_TEXTS: Record<string, Record<Language, string>> = sample.appTexts;

/** Whose wording an App Text is: the app's, sent to phones, or the Studio's own, which never leaves the Studio. */
export type TextScope = 'app' | 'studio';

/** The Studio's own texts are the App Texts whose key starts with `studio.`. */
export function textScope(key: string): TextScope {
  return key.startsWith(STUDIO_TEXT_PREFIX) ? 'studio' : 'app';
}

/** The built-in wording of a text, the app's or the Studio's; undefined for a key written only in the Studio. */
export function builtInText(key: string): Record<Language, string> | undefined {
  const builtIn = textScope(key) === 'studio' ? BUILT_IN_STUDIO_TEXTS : BUILT_IN_APP_TEXTS;
  return Object.hasOwn(builtIn, key) ? builtIn[key] : undefined;
}

/** An App Text with its wording per language, as translators see it. */
export interface AppTextRow {
  key: string;
  /** The Studio's wording; for a text not in the Studio yet, the built-in wording. */
  texts: Record<Language, string>;
  /** False: built in and not written in the Studio yet. */
  inStudio: boolean;
}

/** Every text the app (or the Studio) shows and every such App Text among the Draft's `live` items, by key. */
export function appTextRowsOf(live: Item[], scope: TextScope = 'app'): AppTextRow[] {
  const builtIn = scope === 'studio' ? BUILT_IN_STUDIO_TEXTS : BUILT_IN_APP_TEXTS;
  const rows = new Map<string, AppTextRow>(Object.entries(builtIn).map(([key, texts]) => [key, { key, texts, inStudio: false }]));
  for (const i of live) {
    if (i.content.type === 'appText' && textScope(i.content.key) === scope) {
      rows.set(i.content.key, { key: i.content.key, texts: i.content.texts, inStudio: true });
    }
  }
  return [...rows.values()].sort((a, b) => byCodePoint(a.key, b.key));
}

/**
 * The Studio's wording among the Draft's `live` items, by key: written in the Studio, or built in. A language a text
 * written in the Studio lacks is shown built in, e.g. Czech for a text whose English was reworded before it had Czech.
 */
export function studioTextsOf(live: Item[]): Record<string, Record<Language, string>> {
  return Object.fromEntries(
    appTextRowsOf(live, 'studio').map((r) => {
      const written = Object.entries(r.texts).filter(([, text]) => text.trim());
      return [r.key, { ...builtInText(r.key), ...Object.fromEntries(written) }];
    }),
  );
}
