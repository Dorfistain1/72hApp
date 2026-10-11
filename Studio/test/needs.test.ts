import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  addItem,
  ASSISTANT_INSTRUCTIONS,
  connectStudio,
  deleteItem,
  diffVersions,
  draftSnapshot,
  itemHistory,
  loadItem,
  loadKnowledgeBase,
  mergeNeed,
  NotAPublisherError,
  restoreVersion,
  saveItem,
  signUp,
  type CardContent,
  type NeedContent,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `needs-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

async function member(name: string, role: 'author' | 'publisher' = 'author'): Promise<Studio> {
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

async function writeCard(studio: Studio, versions: CardContent['versions']): Promise<string> {
  const [language, { title }] = Object.entries(versions)[0];
  const id = await addItem(studio, { type: 'card', folder: null, language, title });
  const { content, version } = await loadItem(studio, id);
  await saveItem(studio, id, { ...(content as CardContent), versions }, version);
  return id;
}

async function editNeed(studio: Studio, id: string, change: (n: NeedContent) => NeedContent) {
  const { content, version } = await loadItem(studio, id);
  await saveItem(studio, id, change(content as NeedContent), version);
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

describe('Needs', () => {
  it('an Author adds a Need, named in their language, with an id made from the name', async () => {
    const jana = await member('Jana');

    const id = await addItem(jana, { type: 'need', language: 'cs', name: 'Omezená pohyblivost' });
    await editNeed(jana, id, (n) => ({ ...n, description: { cs: 'je mi 80\nchodím o holi' } }));

    expect(id).toBe('need:omezena-pohyblivost');
    const { needs } = await loadKnowledgeBase(jana);
    expect(needs).toEqual([
      {
        kind: 'need',
        id,
        needId: 'omezena-pohyblivost',
        title: 'Omezená pohyblivost',
        name: { cs: 'Omezená pohyblivost' },
        description: { cs: 'je mi 80\nchodím o holi' },
        version: 2,
        cards: 0,
      },
    ]);
  });

  it('two Needs of the same name get different ids', async () => {
    const jana = await member('Jana');
    const first = await addItem(jana, { type: 'need', language: 'en', name: 'Small children' });
    const second = await addItem(jana, { type: 'need', language: 'en', name: 'Small children' });
    expect([first, second]).toEqual(['need:small-children', 'need:small-children-2']);
  });

  it('counts the cards with text for each Need', async () => {
    const jana = await member('Jana');
    const mobility = await addItem(jana, { type: 'need', language: 'en', name: 'Limited mobility' });
    await addItem(jana, { type: 'need', language: 'en', name: 'Small children' });
    await writeCard(jana, { en: { title: 'Water', body: 'Store water.', keywords: [], needTexts: { 'limited-mobility': 'Ask a neighbour.' } } });
    await writeCard(jana, {
      en: { title: 'Cold', body: 'Keep warm.', keywords: [] },
      cs: { title: 'Zima', body: 'Zahřej se.', keywords: [], workInProgress: true, needTexts: { 'limited-mobility': 'Požádej souseda.' } },
    });
    await writeCard(jana, { en: { title: 'Fire', body: 'Leave.', keywords: [], needTexts: { 'limited-mobility': '  ' } } });

    const { needs } = await loadKnowledgeBase(jana);

    expect(needs.map((n) => [n.id, n.cards])).toEqual([
      [mobility, 2],
      ['need:small-children', 0],
    ]);
  });

  it('only a Publisher deletes a Need; its cards keep their texts, which come back with it', async () => {
    const jana = await member('Jana');
    const petr = await member('Petr', 'publisher');
    const id = await addItem(jana, { type: 'need', language: 'en', name: 'Limited mobility' });

    await expect(deleteItem(jana, id)).rejects.toBeInstanceOf(NotAPublisherError);
    await deleteItem(petr, id);

    expect((await loadKnowledgeBase(jana)).needs).toEqual([]);
    const [deletion] = await itemHistory(jana, id);
    await restoreVersion(jana, id, deletion.version);
    expect((await loadKnowledgeBase(jana)).needs.map((n) => n.id)).toEqual([id]);
  });

  it('an Author cannot rename a Need, a Publisher can', async () => {
    const jana = await member('Jana');
    const petr = await member('Petr', 'publisher');
    const id = await addItem(jana, { type: 'need', language: 'en', name: 'Limited mobility' });

    await expect(editNeed(jana, id, (n) => ({ ...n, name: { en: 'Walks badly' } }))).rejects.toThrow();
    await editNeed(jana, id, (n) => ({ ...n, name: { ...n.name, cs: 'Omezená pohyblivost' } }));
    await editNeed(petr, id, (n) => ({ ...n, name: { ...n.name, en: 'Reduced mobility' } }));

    expect((await loadKnowledgeBase(jana)).needs[0].name).toEqual({ cs: 'Omezená pohyblivost', en: 'Reduced mobility' });
  });

  it('a Publisher merges a Need into another: the cards’ texts and the examples move to the kept Need', async () => {
    const jana = await member('Jana');
    const petr = await member('Petr', 'publisher');
    const kept = await addItem(jana, { type: 'need', language: 'en', name: 'Limited mobility' });
    const merged = await addItem(jana, { type: 'need', language: 'en', name: 'Walks with a stick' });
    await editNeed(jana, kept, (n) => ({ ...n, description: { en: 'I am 80' } }));
    await editNeed(jana, merged, (n) => ({ ...n, description: { en: 'I walk with a stick\nI am 80', cs: 'chodím o holi' } }));
    const water = await writeCard(jana, { en: { title: 'Water', body: 'Store water.', keywords: [], needTexts: { 'walks-with-a-stick': 'Keep it low.' } } });
    const cold = await writeCard(jana, {
      en: { title: 'Cold', body: 'Keep warm.', keywords: [], needTexts: { 'limited-mobility': 'Stay in one room.', 'walks-with-a-stick': 'Sit down.' } },
    });

    await expect(mergeNeed(jana, merged, kept)).rejects.toBeInstanceOf(NotAPublisherError);
    await mergeNeed(petr, merged, kept);

    const { needs } = await loadKnowledgeBase(jana);
    expect(needs.map((n) => [n.id, n.cards])).toEqual([[kept, 2]]);
    expect(needs[0].description).toEqual({ en: 'I am 80\nI walk with a stick', cs: 'chodím o holi' });
    expect(((await loadItem(jana, water)).content as CardContent).versions.en.needTexts).toEqual({ 'limited-mobility': 'Keep it low.' });
    expect(((await loadItem(jana, cold)).content as CardContent).versions.en.needTexts).toEqual({
      'limited-mobility': 'Stay in one room.\n\nSit down.',
    });
    expect((await itemHistory(jana, merged))[0].deleted).toBe(true);
  });

  it('merges a few cards at a time, so a Need on many cards stays under the writes a transaction allows', async () => {
    const petr = await member('Petr', 'publisher');
    const kept = await addItem(petr, { type: 'need', language: 'en', name: 'Limited mobility' });
    const merged = await addItem(petr, { type: 'need', language: 'en', name: 'Walks with a stick' });
    const cards = [];
    for (const title of ['Water', 'Cold', 'Fire', 'Flood', 'Heat']) {
      cards.push(await writeCard(petr, { en: { title, body: 'Act.', keywords: [], needTexts: { 'walks-with-a-stick': `Sit down: ${title}.` } } }));
    }
    const deleted = cards.pop()!;
    await deleteItem(petr, deleted);

    await mergeNeed(petr, merged, kept, 2);

    for (const id of [...cards, deleted]) {
      const { content } = await loadItem(petr, id);
      expect(Object.keys((content as CardContent).versions.en.needTexts ?? {})).toEqual(['limited-mobility']);
    }
    expect((await loadKnowledgeBase(petr)).needs.map((n) => [n.id, n.cards])).toEqual([[kept, 4]]);
  });

  it('history names a changed Need text by its Need and language', async () => {
    const before: CardContent = {
      type: 'card',
      folder: null,
      isTip: false,
      images: [],
      versions: { en: { title: 'Water', body: 'Store water.', keywords: [] } },
    };
    const after: CardContent = { ...before, versions: { en: { ...before.versions.en, needTexts: { 'limited-mobility': 'Ask a neighbour.' } } } };
    const need: NeedContent = { type: 'need', name: { en: 'Limited mobility' }, description: {} };

    expect(diffVersions(before, after)).toEqual([
      { field: 'Need text "limited-mobility" (en)', lines: [{ kind: 'added', text: 'Ask a neighbour.' }] },
    ]);
    expect(diffVersions(need, { ...need, description: { en: 'I am 80' } })).toEqual([
      { field: 'Description (en)', lines: [{ kind: 'added', text: 'I am 80' }] },
    ]);
  });
});

describe('Needs in the Draft for the dev app', () => {
  async function instructions(studio: Studio) {
    await saveItem(studio, ASSISTANT_INSTRUCTIONS, { type: 'assistantInstructions', texts: { en: 'Answer only from the cards.' } });
  }

  it('exports the Needs and each finished version’s Need texts', async () => {
    const jana = await member('Jana');
    await instructions(jana);
    const mobility = await addItem(jana, { type: 'need', language: 'en', name: 'Limited mobility' });
    await editNeed(jana, mobility, (n) => ({ ...n, name: { ...n.name, cs: ' ' }, description: { en: 'I am 80\nI walk with a stick' } }));
    await writeCard(jana, {
      en: { title: 'Water', body: 'Store water.', keywords: [], needTexts: { 'limited-mobility': 'Ask a neighbour.' } },
      cs: { title: 'Voda', body: 'Ulož vodu.', keywords: [], workInProgress: true, needTexts: { 'limited-mobility': 'Požádej souseda.' } },
    });

    const { snapshot, leftOut } = await draftSnapshot(jana);

    expect(snapshot.needs).toEqual([{ id: 'limited-mobility', name: { en: 'Limited mobility' }, description: { en: 'I am 80\nI walk with a stick' } }]);
    expect(snapshot.cards[0].versions).toEqual({
      en: { title: 'Water', body: 'Store water.', keywords: [], needTexts: { 'limited-mobility': 'Ask a neighbour.' } },
    });
    expect(leftOut).toEqual(['Card "Water": work in progress in cs']);
  });

  it('leaves out blank Need texts, texts of deleted Needs and Needs with no name', async () => {
    const jana = await member('Jana');
    const petr = await member('Petr', 'publisher');
    await instructions(jana);
    const gone = await addItem(jana, { type: 'need', language: 'en', name: 'Gone' });
    const nameless = await addItem(jana, { type: 'need', language: 'en', name: 'Nameless' });
    await editNeed(petr, nameless, (n) => ({ ...n, name: {} }));
    await deleteItem(petr, gone);
    await writeCard(jana, { en: { title: 'Water', body: 'Store water.', keywords: [], needTexts: { gone: 'Old.', nameless: 'Hidden.', other: ' ' } } });

    const { snapshot, leftOut } = await draftSnapshot(jana);

    expect(snapshot.needs).toEqual([]);
    expect(snapshot.cards[0].versions.en.needTexts).toEqual({});
    expect(leftOut).toEqual(['Need "nameless": no name in any language']);
  });
});
