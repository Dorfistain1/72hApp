import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, getDoc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  addItem,
  ASSISTANT_INSTRUCTIONS,
  connectStudio,
  cutRelease,
  deleteItem,
  DraftChangedError,
  draftSnapshot,
  itemHistory,
  listReleases,
  loadItem,
  moveItem,
  NothingToReleaseError,
  NotAPublisherError,
  previewRelease,
  releaseChanges,
  releaseSnapshot,
  ReleaseNotFoundError,
  rollBackDraft,
  saveItem,
  signUp,
  validateSnapshot,
  type CardContent,
  type Snapshot,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `release-browser-${apps.length}`);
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
  // The first Publisher is promoted in the Firebase console.
  if (role === 'publisher') {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore() as unknown as Firestore, 'members', m.uid), { role: 'publisher' });
    });
  }
  return studio;
}

/** The latest Release as the prod app reads it: without signing in. */
async function releaseAsTheAppSeesIt(): Promise<{ snapshot: Snapshot; hash: string }> {
  const d = await getDoc(doc(env.unauthenticatedContext().firestore() as unknown as Firestore, 'snapshots/release'));
  const data = d.data()!;
  return { snapshot: JSON.parse(data.snapshot), hash: data.hash };
}

/** A snapshot's content, without what tells a Draft from a Release. */
function content(s: Snapshot) {
  const { kind: _kind, releaseNumber: _number, hash: _hash, ...rest } = s;
  return rest;
}

async function writeInstructions(studio: Studio, text = 'Answer only from the cards.') {
  const { version } = await loadItem(studio, ASSISTANT_INSTRUCTIONS);
  await saveItem(studio, ASSISTANT_INSTRUCTIONS, { type: 'assistantInstructions', texts: { en: text } }, version);
}

async function writeCard(studio: Studio, title: string, body: string, folder: string | null = null): Promise<string> {
  const id = await addItem(studio, { type: 'card', folder, language: 'en', title });
  await editCard(studio, id, (c) => ({ ...c, versions: { en: { title, body, keywords: [] } } }));
  return id;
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

describe('cutting a Release', () => {
  it('freezes the Draft as Release 1, which the prod app reads without signing in', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    await writeCard(pavla, 'Water', 'Two litres a day.');

    const preview = await previewRelease(pavla);
    const release = await cutRelease(pavla, preview);

    const { snapshot, hash } = await releaseAsTheAppSeesIt();
    expect(validateSnapshot(snapshot)).toEqual([]);
    expect(snapshot).toMatchObject({ kind: 'release', releaseNumber: 1 });
    expect(hash).toBe(snapshot.hash);
    expect(content(snapshot)).toEqual(content((await draftSnapshot(pavla)).snapshot));
    expect(release).toMatchObject({ number: 1, hash, author: 'Pavla' });
    expect(await listReleases(pavla)).toMatchObject([{ number: 1, hash, author: 'Pavla' }]);
  });

  it('shows what changed since the previous Release before cutting the next one', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    const water = await writeCard(pavla, 'Water', 'Two litres a day.');
    await writeCard(pavla, 'Cold', 'Wear layers.');
    await cutRelease(pavla, await previewRelease(pavla));

    await editCard(pavla, water, (c) => ({ ...c, isTip: true }));
    await writeCard(pavla, 'Blackout', 'Keep a torch.');
    const text = await addItem(pavla, { type: 'appText', key: 'chat.send' });
    await saveItem(pavla, text, { type: 'appText', key: 'chat.send', texts: { en: 'Send' } }, 1);
    await addItem(pavla, { type: 'card', folder: null, language: 'en', title: 'Unfinished' });

    const preview = await previewRelease(pavla);

    expect(preview.number).toBe(2);
    expect(preview.changes).toEqual(['Card "Blackout" added', 'Card "Water" changed: now a Tip', 'App Text "chat.send" added']);
    expect(preview.leftOut).toEqual(['Card "Unfinished": no body in en']);

    const release = await cutRelease(pavla, preview);
    expect(release.changes).toEqual(preview.changes);
    expect((await listReleases(pavla)).map((r) => r.number)).toEqual([2, 1]);
    expect((await releaseAsTheAppSeesIt()).snapshot.releaseNumber).toBe(2);
  });

  it('is refused when nothing changed since the previous Release', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    await cutRelease(pavla, await previewRelease(pavla));

    await expect(previewRelease(pavla).then((p) => cutRelease(pavla, p))).rejects.toBeInstanceOf(NothingToReleaseError);
    expect(await listReleases(pavla)).toHaveLength(1);
  });

  it('is refused when the Draft changed after the preview, so only what was seen is released', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    const preview = await previewRelease(pavla);
    await writeInstructions(pavla, 'Be brief.');

    await expect(cutRelease(pavla, preview)).rejects.toBeInstanceOf(DraftChangedError);
    expect(await listReleases(pavla)).toEqual([]);
  });

  it('is for Publishers only', async () => {
    const adam = await member('Adam', 'author');
    await writeInstructions(adam);

    await expect(previewRelease(adam).then((p) => cutRelease(adam, p))).rejects.toBeInstanceOf(NotAPublisherError);
    expect((await getDoc(doc(env.unauthenticatedContext().firestore() as unknown as Firestore, 'snapshots/release'))).exists()).toBe(false);
  });
});

describe('rolling the Draft back to a Release', () => {
  it('brings back the whole Draft as it was released, each change recorded in history', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    const health = await addItem(pavla, { type: 'folder', name: 'Health', parent: null });
    const water = await writeCard(pavla, 'Water', 'Two litres a day.', health);
    const cold = await writeCard(pavla, 'Cold', 'Wear layers.');
    const unfinished = await addItem(pavla, { type: 'card', folder: null, language: 'en', title: 'Unfinished' });
    await cutRelease(pavla, await previewRelease(pavla));
    const released = (await draftSnapshot(pavla)).snapshot;

    await editCard(pavla, water, (c) => ({ ...c, versions: { en: { title: 'Water', body: 'Wrong advice.', keywords: [] } } }));
    await moveItem(pavla, water, null);
    await deleteItem(pavla, cold);
    await deleteItem(pavla, unfinished);
    await writeCard(pavla, 'Blackout', 'Keep a torch.');
    await writeInstructions(pavla, 'Guess freely.');

    const changed = await rollBackDraft(pavla, 1);

    expect(changed).toBe(5);
    expect((await draftSnapshot(pavla)).snapshot).toEqual(released);
    // Unfinished work comes back too: the Draft, not just what was released.
    expect((await loadItem(pavla, unfinished)).deleted).toBe(false);
    const [latest] = await itemHistory(pavla, water);
    expect(latest).toMatchObject({ action: 'restore', author: 'Pavla', restoredFrom: 2 });
  });

  it('changes nothing when the Draft is still as released', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    await cutRelease(pavla, await previewRelease(pavla));

    expect(await rollBackDraft(pavla, 1)).toBe(0);
  });

  it('is for Publishers only', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    await cutRelease(pavla, await previewRelease(pavla));
    const adam = await member('Adam', 'author');
    await writeInstructions(adam, 'Guess freely.');

    await expect(rollBackDraft(adam, 1)).rejects.toBeInstanceOf(NotAPublisherError);
    expect((await loadItem(pavla, ASSISTANT_INSTRUCTIONS)).content).toMatchObject({ texts: { en: 'Guess freely.' } });
  });
});

describe('the snapshot of an earlier Release', () => {
  it('is the Release as it was cut, whatever the Draft holds now', async () => {
    const pavla = await member('Pavla', 'publisher');
    await writeInstructions(pavla);
    const water = await writeCard(pavla, 'Water', 'Two litres a day.');
    await cutRelease(pavla, await previewRelease(pavla));
    const released = (await releaseAsTheAppSeesIt()).snapshot;
    await editCard(pavla, water, (c) => ({ ...c, versions: { en: { title: 'Water', body: 'Three litres a day.', keywords: [] } } }));
    await cutRelease(pavla, await previewRelease(pavla));

    expect(await releaseSnapshot(pavla, 1)).toEqual(released);
    expect((await releaseSnapshot(pavla, 2)).cards[0].versions.en.body).toBe('Three litres a day.');
  });

  it('is refused for a Release that does not exist', async () => {
    const pavla = await member('Pavla', 'publisher');

    await expect(releaseSnapshot(pavla, 7)).rejects.toBeInstanceOf(ReleaseNotFoundError);
  });
});

describe('the summary of changes', () => {
  const base: Snapshot = {
    formatVersion: 2,
    kind: 'release',
    releaseNumber: 1,
    hash: `sha256:${'0'.repeat(64)}`,
    languages: ['cs', 'en'],
    fallbackLanguage: 'en',
    assistantInstructions: { en: 'Answer only from the cards.' },
    appTexts: { 'chat.send': { en: 'Send' }, 'chat.you': { en: 'You' } },
    images: [{ id: 'tap', url: 'https://images.example.org/tap.png', sha256: 'a'.repeat(64), description: {} }],
    needs: [],
    cards: [
      { id: 'water', folder: ['Health'], isTip: false, images: [], sources: [], versions: { en: { title: 'Water', body: 'Drink.', keywords: [], needTexts: {} } } },
      { id: 'cold', folder: [], isTip: true, images: [], sources: [], versions: { cs: { title: 'Zima', body: 'Vrstvy.', keywords: [], needTexts: {} } } },
    ],
  };

  it('describes the first Release by what it holds', () => {
    expect(releaseChanges(null, base)).toEqual(['First Release: 2 Knowledge Cards, 1 image, 2 App Texts, languages cs, en']);
  });

  it('names each card, image, App Text and setting that changed', () => {
    const next: Snapshot = {
      ...base,
      languages: ['cs', 'en', 'uk'],
      assistantInstructions: { en: 'Be brief.' },
      appTexts: { 'chat.send': { en: 'Send it' }, 'chat.new': { en: 'New' } },
      images: [{ ...base.images[0], description: { en: 'A tap' } }],
      cards: [
        {
          ...base.cards[0],
          folder: [],
          images: ['tap'],
          versions: { en: { title: 'Water', body: 'Drink more.', keywords: [], needTexts: {} }, cs: { title: 'Voda', body: 'Pij.', keywords: [], needTexts: {} } },
        },
      ],
    };

    expect(releaseChanges(base, next)).toEqual([
      'Languages: uk added',
      'Assistant Instructions changed',
      'Card "Zima" removed',
      'Card "Water" changed: text in cs, en; moved to Knowledge Cards; images',
      'Image "tap" changed',
      'App Text "chat.new" added',
      'App Text "chat.you" removed',
      'App Text "chat.send" changed',
    ]);
  });

  it('is empty when only the Release number differs', () => {
    expect(releaseChanges(base, { ...base, releaseNumber: 2, hash: `sha256:${'1'.repeat(64)}` })).toEqual([]);
  });

  it('names Sources, Verified on and Needs that changed', () => {
    const mobility = { id: 'mobility', name: { en: 'Limited mobility' }, description: {} };
    const next: Snapshot = {
      ...base,
      needs: [mobility],
      cards: [
        { ...base.cards[0], sources: [{ label: { en: 'Handbook' } }], verifiedOn: '2026-03-14' },
        { ...base.cards[1], versions: { cs: { ...base.cards[1].versions.cs, needTexts: { mobility: 'Požádej souseda.' } } } },
      ],
    };

    expect(releaseChanges(base, next)).toEqual([
      'Card "Water" changed: Sources; Verified on',
      'Card "Zima" changed: text in cs',
      'Need "mobility" added',
    ]);
  });

  it('reads a Release cut before format 2 as one with no Sources, Needs or Need texts', () => {
    const format1 = {
      ...base,
      formatVersion: 1,
      needs: undefined,
      cards: base.cards.map(({ sources: _sources, ...c }) => ({
        ...c,
        versions: Object.fromEntries(Object.entries(c.versions).map(([l, { needTexts: _texts, ...v }]) => [l, v])),
      })),
    } as unknown as Snapshot;

    expect(releaseChanges(format1, base)).toEqual([]);
  });
});
