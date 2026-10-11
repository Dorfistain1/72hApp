import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, getDoc, setDoc, type Firestore } from 'firebase/firestore';
import {
  addItem,
  ASSISTANT_INSTRUCTIONS,
  connectStudio,
  DraftNotReadyError,
  exportDraft,
  imageItemId,
  lastDraftExport,
  loadItem,
  saveItem,
  shortHash,
  signUp,
  validateSnapshot,
  type CardContent,
  type Snapshot,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

const FIXTURES = '../contract/fixtures';
const fixture = (path: string): unknown => {
  const text = readFileSync(`${FIXTURES}/${path}`, 'utf8');
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
const fixturesIn = (dir: string): string[] =>
  readdirSync(`${FIXTURES}/${dir}`)
    .filter((name) => name.endsWith('.json'))
    .sort();

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `export-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

async function author(name = 'Jana'): Promise<Studio> {
  const invite = `invite-${Math.random().toString(36).slice(2)}`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', invite), { active: true, createdBy: 'console' });
  });
  const studio = browser();
  await signUp(studio, { invite, name, email: `${name.toLowerCase()}@example.com`, password: 'secret-123' });
  return studio;
}

/** The snapshot document as the dev app reads it: without signing in. */
async function draftAsTheAppSeesIt(): Promise<{ snapshot: Snapshot; hash: string }> {
  const d = await getDoc(doc(env.unauthenticatedContext().firestore() as unknown as Firestore, 'snapshots/draft'));
  const data = d.data()!;
  return { snapshot: JSON.parse(data.snapshot), hash: data.hash };
}

async function writeInstructions(studio: Studio) {
  await saveItem(studio, ASSISTANT_INSTRUCTIONS, {
    type: 'assistantInstructions',
    texts: { cs: 'Odpovídej jen z karet.', en: 'Answer only from the cards.' },
  });
}

async function editCard(studio: Studio, id: string, change: (c: CardContent) => CardContent) {
  const { content, version } = await loadItem(studio, id);
  await saveItem(studio, id, change(content as CardContent), version);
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

describe('the snapshot contract (seam A)', () => {
  it('accepts every valid fixture', () => {
    for (const name of fixturesIn('valid')) {
      expect([name, validateSnapshot(fixture(`valid/${name}`))]).toEqual([name, []]);
    }
  });

  it('rejects every broken fixture, saying where', () => {
    for (const name of fixturesIn('invalid')) {
      const errors = validateSnapshot(fixture(`invalid/${name}`));
      expect(errors.length, name).toBeGreaterThan(0);
      for (const error of errors) expect(error, name).toMatch(/^[\w.[\]-]+: /);
    }
  });

  it('rejects them with the same messages as the app', () => {
    const expected = fixture('expected-errors.json') as Record<string, string>;
    expect(Object.keys(expected).sort()).toEqual(fixturesIn('invalid'));
    // The Studio validates JSON it has already parsed, so a file that is not JSON never reaches it.
    delete expected['not-json.json'];
    for (const [name, error] of Object.entries(expected)) {
      const errors = validateSnapshot(fixture(`invalid/${name}`));
      expect(errors.some((e) => e.includes(error)), `${name}: expected "${error}", got ${JSON.stringify(errors)}`).toBe(true);
    }
  });
});

describe('exporting the Draft for the dev app', () => {
  it('writes a snapshot the contract accepts, which the app reads without signing in', async () => {
    const jana = await author();
    await writeInstructions(jana);
    const water = await addItem(jana, { type: 'folder', name: 'Water', parent: null });
    const card = await addItem(jana, { type: 'card', folder: water, language: 'cs', title: 'Pitná voda' });
    await saveItem(jana, imageItemId('tap'), {
      type: 'image',
      name: 'Tap',
      url: 'https://images.example.org/tap.png',
      sha256: 'a'.repeat(64),
      description: { en: 'A tap' },
    });
    await editCard(jana, card, (c) => ({
      ...c,
      isTip: true,
      images: ['tap'],
      versions: { cs: { title: 'Pitná voda', body: '## Zásoba\n\n2 litry na osobu a den.', keywords: ['voda', ' '] } },
    }));
    const text = await addItem(jana, { type: 'appText', key: 'chat.send' });
    await saveItem(jana, text, { type: 'appText', key: 'chat.send', texts: { cs: 'Odeslat', en: 'Send' } }, 1);

    const result = await exportDraft(jana);

    const { snapshot, hash } = await draftAsTheAppSeesIt();
    expect(validateSnapshot(snapshot)).toEqual([]);
    expect(hash).toBe(snapshot.hash);
    expect(result.hash).toBe(hash);
    expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(snapshot).toMatchObject({
      formatVersion: 2,
      kind: 'draft',
      languages: ['cs', 'en'],
      fallbackLanguage: 'en',
      assistantInstructions: { cs: 'Odpovídej jen z karet.', en: 'Answer only from the cards.' },
      appTexts: { 'chat.send': { cs: 'Odeslat', en: 'Send' } },
      images: [{ id: 'tap', url: 'https://images.example.org/tap.png', sha256: 'a'.repeat(64), description: { en: 'A tap' } }],
      needs: [],
      cards: [
        {
          id: card,
          folder: ['Water'],
          isTip: true,
          images: ['tap'],
          sources: [],
          versions: { cs: { title: 'Pitná voda', body: '## Zásoba\n\n2 litry na osobu a den.', keywords: ['voda'], needTexts: {} } },
        },
      ],
    });
    expect('releaseNumber' in snapshot).toBe(false);
    expect('verifiedOn' in snapshot.cards[0]).toBe(false);
  });

  it('the same Draft has the same hash; any change gives a new one', async () => {
    const jana = await author();
    await writeInstructions(jana);
    const first = await exportDraft(jana);

    const again = await exportDraft(jana);
    expect(again).toMatchObject({ hash: first.hash, changed: false });

    await saveItem(jana, ASSISTANT_INSTRUCTIONS, { type: 'assistantInstructions', texts: { en: 'Be brief.' } }, 1);
    const changed = await exportDraft(jana);
    expect(changed.changed).toBe(true);
    expect(changed.hash).not.toBe(first.hash);
    expect((await draftAsTheAppSeesIt()).hash).toBe(changed.hash);
  });

  it('leaves out what is not finished yet, and says what', async () => {
    const jana = await author();
    await writeInstructions(jana);
    await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Zima' });
    await addItem(jana, { type: 'appText', key: 'chat.send' });

    const result = await exportDraft(jana);

    const { snapshot } = await draftAsTheAppSeesIt();
    expect(validateSnapshot(snapshot)).toEqual([]);
    expect(snapshot.cards).toEqual([]);
    expect(snapshot.appTexts).toEqual({});
    expect(result.leftOut).toEqual([
      'App Text "chat.send": no text in any language',
      'Card "Zima": no body in cs',
    ]);
  });

  it('leaves out a version marked work in progress, though it is finished, and says so', async () => {
    const jana = await author();
    await writeInstructions(jana);
    const winter = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Zima' });
    await editCard(jana, winter, (c) => ({
      ...c,
      versions: {
        cs: { title: 'Zima', body: 'Oblékněte se do vrstev.', keywords: [] },
        en: { title: 'Winter', body: 'Wear lay', keywords: [], workInProgress: true },
      },
    }));
    const flood = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Povodeň' });
    await editCard(jana, flood, (c) => ({
      ...c,
      versions: { cs: { title: 'Povodeň', body: 'Půl', keywords: [], workInProgress: true } },
    }));

    const result = await exportDraft(jana);

    const { snapshot } = await draftAsTheAppSeesIt();
    expect(validateSnapshot(snapshot)).toEqual([]);
    expect(snapshot.cards.map((c) => [c.id, c.versions])).toEqual([
      [winter, { cs: { title: 'Zima', body: 'Oblékněte se do vrstev.', keywords: [], needTexts: {} } }],
    ]);
    expect(result.leftOut).toEqual(['Card "Povodeň": work in progress in cs', 'Card "Zima": work in progress in en']);
  });

  it('lists every language the Draft uses', async () => {
    const jana = await author();
    await writeInstructions(jana);
    const card = await addItem(jana, { type: 'card', folder: null, language: 'uk', title: 'Вода' });
    await editCard(jana, card, (c) => ({ ...c, versions: { uk: { title: 'Вода', body: 'Кип’ятіть.', keywords: [] } } }));

    await exportDraft(jana);

    expect((await draftAsTheAppSeesIt()).snapshot.languages).toEqual(['cs', 'en', 'uk']);
  });

  it('is refused while the Assistant Instructions are empty, and nothing is written', async () => {
    const jana = await author();

    await expect(exportDraft(jana)).rejects.toBeInstanceOf(DraftNotReadyError);
    expect(await lastDraftExport(jana)).toBeNull();
  });

  it('tells the team which Draft the dev app can Sync, and who exported it', async () => {
    const jana = await author();
    await writeInstructions(jana);
    const { hash } = await exportDraft(jana);

    const last = await lastDraftExport(jana);

    expect(last).toMatchObject({ hash, author: 'Jana' });
    expect(last!.exportedAt).toBeInstanceOf(Date);
    expect(shortHash(hash)).toBe(hash.slice('sha256:'.length, 'sha256:'.length + 8));
  });
});
