import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, getDoc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  addItem,
  addLanguage,
  BUILT_IN_APP_TEXTS,
  BUILT_IN_STUDIO_TEXTS,
  byCodePoint,
  ASSISTANT_INSTRUCTIONS,
  connectStudio,
  cutRelease,
  deleteItem,
  exportDraft,
  InvalidLanguageError,
  ItemNotFoundError,
  itemHistory,
  LANGUAGE_SETTINGS,
  loadAppTexts,
  loadItem,
  loadKnowledgeBase,
  loadLanguages,
  NotAPublisherError,
  previewRelease,
  rollBackDraft,
  saveItem,
  setFallbackLanguage,
  signUp,
  translateAppText,
  TranslationChangedError,
  validateSnapshot,
  type CardContent,
  type Snapshot,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `languages-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

async function member(name: string, role: 'author' | 'publisher'): Promise<Studio> {
  const invite = `invite-${Math.random().toString(36).slice(2)}`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', invite), { active: true, createdBy: 'console' });
  });
  const studio = browser();
  const m = await signUp(studio, { invite, name, email: `${name.toLowerCase()}@example.com`, password: 'secret-123' });
  if (role === 'publisher') {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore() as unknown as Firestore, 'members', m.uid), { role: 'publisher' });
    });
  }
  return studio;
}

/** The Draft as the dev app reads it after Sync. */
async function draftAsTheAppSeesIt(): Promise<Snapshot> {
  const d = await getDoc(doc(env.unauthenticatedContext().firestore() as unknown as Firestore, 'snapshots/draft'));
  return JSON.parse(d.data()!.snapshot);
}

async function writeInstructions(studio: Studio) {
  await saveItem(studio, ASSISTANT_INSTRUCTIONS, { type: 'assistantInstructions', texts: { en: 'Answer only from the cards.' } });
}

async function writeCard(studio: Studio, versions: CardContent['versions']): Promise<string> {
  const [language, { title }] = Object.entries(versions)[0];
  const id = await addItem(studio, { type: 'card', folder: null, language, title });
  const { content, version } = await loadItem(studio, id);
  await saveItem(studio, id, { ...(content as CardContent), versions }, version);
  return id;
}

async function writeAppText(studio: Studio, key: string, texts: Record<string, string>): Promise<string> {
  const id = await addItem(studio, { type: 'appText', key });
  await saveItem(studio, id, { type: 'appText', key, texts }, 1);
  return id;
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
});
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
});

describe('the languages of the Knowledge Base', () => {
  it('start as Czech and English, with English as the Fallback Language', async () => {
    const jana = await member('Jana', 'author');

    expect(await loadLanguages(jana)).toEqual({ languages: ['cs', 'en'], fallback: 'en' });
  });

  it('a Publisher adds a language; after Sync the app offers it, even before anything is translated', async () => {
    const petr = await member('Petr', 'publisher');
    await writeInstructions(petr);

    await addLanguage(petr, 'uk');
    await exportDraft(petr);

    expect(await loadLanguages(petr)).toEqual({ languages: ['cs', 'en', 'uk'], fallback: 'en' });
    const snapshot = await draftAsTheAppSeesIt();
    expect(validateSnapshot(snapshot)).toEqual([]);
    expect(snapshot).toMatchObject({ languages: ['cs', 'en', 'uk'], fallbackLanguage: 'en' });
  });

  it('a Publisher sets the Fallback Language among the languages', async () => {
    const petr = await member('Petr', 'publisher');
    await writeInstructions(petr);

    await setFallbackLanguage(petr, 'cs');
    await exportDraft(petr);

    expect((await loadLanguages(petr)).fallback).toBe('cs');
    expect((await draftAsTheAppSeesIt()).fallbackLanguage).toBe('cs');
    await expect(setFallbackLanguage(petr, 'de')).rejects.toBeInstanceOf(InvalidLanguageError);
  });

  it('refuses what is not a language code, and a language already there', async () => {
    const petr = await member('Petr', 'publisher');

    await expect(addLanguage(petr, 'Ukrainian')).rejects.toBeInstanceOf(InvalidLanguageError);
    await expect(addLanguage(petr, 'en')).rejects.toBeInstanceOf(InvalidLanguageError);
    await expect(addLanguage(petr, 'en-us-posix')).rejects.toBeInstanceOf(InvalidLanguageError);
    expect((await loadLanguages(petr)).languages).toEqual(['cs', 'en']);
  });

  it('accepts a code typed in capitals or with spaces around it', async () => {
    const petr = await member('Petr', 'publisher');

    await addLanguage(petr, ' UK ');

    expect((await loadLanguages(petr)).languages).toEqual(['cs', 'en', 'uk']);
  });

  it('an Author can neither add a language nor set the Fallback Language', async () => {
    const jana = await member('Jana', 'author');

    await expect(addLanguage(jana, 'uk')).rejects.toBeInstanceOf(NotAPublisherError);
    await expect(setFallbackLanguage(jana, 'cs')).rejects.toBeInstanceOf(NotAPublisherError);
    // Not even by saving the setting directly: the security rules refuse it.
    await expect(saveItem(jana, LANGUAGE_SETTINGS, { type: 'languages', languages: ['cs', 'en', 'uk'], fallback: 'en' })).rejects.toThrow();
    expect((await loadLanguages(jana)).languages).toEqual(['cs', 'en']);
  });

  it('rolled back to a Release from before any change, they are the defaults again, and change from there', async () => {
    const petr = await member('Petr', 'publisher');
    await writeInstructions(petr);
    await cutRelease(petr, await previewRelease(petr));
    await addLanguage(petr, 'uk');
    await setFallbackLanguage(petr, 'uk');

    await rollBackDraft(petr, 1);

    expect(await loadLanguages(petr)).toEqual({ languages: ['cs', 'en'], fallback: 'en' });
    await addLanguage(petr, 'de');
    expect(await loadLanguages(petr)).toEqual({ languages: ['cs', 'en', 'de'], fallback: 'en' });
  });

  it('nobody can save anything else under the language settings', async () => {
    const petr = await member('Petr', 'publisher');

    await expect(saveItem(petr, LANGUAGE_SETTINGS, { type: 'appText', key: 'x', texts: {} })).rejects.toThrow();
    await expect(saveItem(petr, 'text:x', { type: 'languages', languages: ['cs'], fallback: 'cs' })).rejects.toThrow();
  });

  it('every change is recorded in history, and the setting cannot be deleted', async () => {
    const petr = await member('Petr', 'publisher');
    await addLanguage(petr, 'uk');
    await setFallbackLanguage(petr, 'cs');

    expect((await itemHistory(petr, LANGUAGE_SETTINGS)).map((h) => h.author)).toEqual(['Petr', 'Petr']);
    await expect(deleteItem(petr, LANGUAGE_SETTINGS)).rejects.toThrow();
  });
});

describe('missing translations', () => {
  it('the tree marks each card and App Text missing a language', async () => {
    const petr = await member('Petr', 'publisher');
    await addLanguage(petr, 'uk');
    const both = await writeCard(petr, {
      cs: { title: 'Voda', body: 'Pijte.', keywords: [] },
      en: { title: 'Water', body: 'Drink.', keywords: [] },
    });
    // A version without a body is not a translation yet.
    const unfinished = await writeCard(petr, {
      cs: { title: 'Zima', body: 'Oblékněte se.', keywords: [] },
      en: { title: 'Cold', body: ' ', keywords: [] },
    });
    // Nor is one marked work in progress.
    const marked = await writeCard(petr, {
      cs: { title: 'Bouře', body: 'Zůstaňte uvnitř.', keywords: [] },
      en: { title: 'Storm', body: 'Stay in', keywords: [], workInProgress: true },
    });
    await writeAppText(petr, 'chat.send', { cs: 'Odeslat', en: 'Send', uk: 'Надіслати' });
    await writeAppText(petr, 'chat.stop', { cs: 'Zastavit', en: '' });

    const tree = await loadKnowledgeBase(petr);

    const missing = (id: string) => tree.cards.flatMap((n) => (n.kind === 'card' && n.id === id ? [n.missing] : []))[0];
    expect(missing(both)).toEqual(['uk']);
    expect(missing(unfinished)).toEqual(['en', 'uk']);
    expect(missing(marked)).toEqual(['en', 'uk']);
    expect(tree.appTexts.map((t) => [t.key, t.missing])).toEqual([
      ['chat.send', []],
      ['chat.stop', ['en', 'uk']],
    ]);
    expect(tree.languages).toEqual({ languages: ['cs', 'en', 'uk'], fallback: 'en' });
  });

  it('the tree lists the App Texts per language, with how many are still to translate', async () => {
    const petr = await member('Petr', 'publisher');
    await addLanguage(petr, 'uk');
    await translateAppText(petr, 'common.cancel', 'uk', '', 'Скасувати');
    await writeAppText(petr, 'chat.send', { cs: 'Odeslat' });

    const tree = await loadKnowledgeBase(petr);

    const total = Object.keys(BUILT_IN_APP_TEXTS).length + 1;
    expect(tree.translations.app).toEqual([
      { language: 'cs', total, missing: 0 },
      { language: 'en', total, missing: 1 },
      { language: 'uk', total, missing: total - 1 },
    ]);
    const studioTotal = Object.keys(BUILT_IN_STUDIO_TEXTS).length;
    expect(tree.translations.studio).toEqual([
      { language: 'cs', total: studioTotal, missing: 0 },
      { language: 'en', total: studioTotal, missing: 0 },
      { language: 'uk', total: studioTotal, missing: studioTotal },
    ]);
  });

  it('a card inside a topic folder is marked too', async () => {
    const jana = await member('Jana', 'author');
    const folder = await addItem(jana, { type: 'folder', name: 'Water', parent: null });
    await addItem(jana, { type: 'card', folder, language: 'cs', title: 'Voda' });

    const tree = await loadKnowledgeBase(jana);

    const inFolder = tree.cards[0];
    expect(inFolder.kind === 'folder' && inFolder.children[0]).toMatchObject({ kind: 'card', missing: ['cs', 'en'] });
  });
});

describe('translating App Texts side by side', () => {
  it('lists every text the app shows, and those written in the Studio, by key', async () => {
    const jana = await member('Jana', 'author');
    await writeAppText(jana, 'chat.send', { cs: 'Odeslat', en: 'Send' });
    await writeAppText(jana, 'common.ok', { cs: 'Dobře' });

    const rows = await loadAppTexts(jana);

    expect(rows.map((r) => r.key)).toEqual([...new Set([...Object.keys(BUILT_IN_APP_TEXTS), 'chat.send'])].sort(byCodePoint));
    expect(rows.find((r) => r.key === 'common.cancel')).toEqual({ key: 'common.cancel', texts: { cs: 'Zrušit', en: 'Cancel' }, inStudio: false });
    expect(rows.find((r) => r.key === 'common.ok')).toEqual({ key: 'common.ok', texts: { cs: 'Dobře' }, inStudio: true });
    expect(rows.find((r) => r.key === 'chat.send')).toEqual({ key: 'chat.send', texts: { cs: 'Odeslat', en: 'Send' }, inStudio: true });
  });

  it("translating a text built into the app brings it into the Studio with the app's wording", async () => {
    const jana = await member('Jana', 'author');

    await translateAppText(jana, 'common.cancel', 'uk', '', 'Скасувати');

    expect((await loadItem(jana, 'text:common.cancel')).content).toEqual({
      type: 'appText',
      key: 'common.cancel',
      texts: { cs: 'Zrušit', en: 'Cancel', uk: 'Скасувати' },
    });
    expect((await itemHistory(jana, 'text:common.cancel'))[0]).toMatchObject({ action: 'create', author: 'Jana' });
  });

  it('saves one language of an App Text and keeps the others, with history', async () => {
    const jana = await member('Jana', 'author');
    const id = await writeAppText(jana, 'chat.send', { cs: 'Odeslat' });

    await translateAppText(jana, 'chat.send', 'en', '', 'Send');

    expect((await loadItem(jana, id)).content).toEqual({ type: 'appText', key: 'chat.send', texts: { cs: 'Odeslat', en: 'Send' } });
    expect((await itemHistory(jana, id))[0].author).toBe('Jana');
  });

  it('empty text removes that language', async () => {
    const jana = await member('Jana', 'author');
    const id = await writeAppText(jana, 'chat.send', { cs: 'Odeslat', en: 'Send' });

    await translateAppText(jana, 'chat.send', 'en', 'Send', '  ');

    expect((await loadItem(jana, id)).content).toEqual({ type: 'appText', key: 'chat.send', texts: { cs: 'Odeslat' } });
  });

  it('a translation someone else changed meanwhile is not overwritten', async () => {
    const jana = await member('Jana', 'author');
    const eva = await member('Eva', 'author');
    const id = await writeAppText(jana, 'chat.send', { cs: 'Odeslat' });
    await translateAppText(eva, 'chat.send', 'en', '', 'Send');

    const refused = translateAppText(jana, 'chat.send', 'en', '', 'Submit');

    await expect(refused).rejects.toBeInstanceOf(TranslationChangedError);
    await expect(refused).rejects.toMatchObject({ current: 'Send' });
    expect((await loadItem(jana, id)).content).toMatchObject({ texts: { cs: 'Odeslat', en: 'Send' } });
  });

  it('an App Text deleted meanwhile is not brought back', async () => {
    const jana = await member('Jana', 'author');
    const id = await writeAppText(jana, 'chat.send', { cs: 'Odeslat' });
    await deleteItem(jana, id);

    await expect(translateAppText(jana, 'chat.send', 'en', '', 'Send')).rejects.toBeInstanceOf(ItemNotFoundError);
    expect((await loadItem(jana, id)).deleted).toBe(true);
  });

  it('another language changed meanwhile does not stop the save, and is kept', async () => {
    const jana = await member('Jana', 'author');
    const eva = await member('Eva', 'author');
    await writeAppText(jana, 'chat.send', { cs: 'Odeslat' });
    await translateAppText(eva, 'chat.send', 'cs', 'Odeslat', 'Poslat');

    await translateAppText(jana, 'chat.send', 'en', '', 'Send');

    expect((await loadItem(jana, 'text:chat.send')).content).toMatchObject({ texts: { cs: 'Poslat', en: 'Send' } });
  });
});
