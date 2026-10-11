import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, setDoc, type Firestore } from 'firebase/firestore';
import {
  addItem,
  ASSISTANT_INSTRUCTIONS,
  connectStudio,
  deletedItems,
  deleteItem,
  diffVersions,
  FolderIntoItselfError,
  FolderNotEmptyError,
  ItemChangedError,
  ItemExistsError,
  itemHistory,
  loadItem,
  loadKnowledgeBase,
  moveItem,
  renameFolder,
  resolveConflict,
  restoreVersion,
  saveItem,
  signUp,
  draftCards,
  type CardContent,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

/** A fresh browser session on the Studio, talking to the emulators. */
function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `kb-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

/** An Author signed in to the Studio, joined through an invite link made in the console. */
async function author(name = 'Jana'): Promise<Studio> {
  const invite = `invite-${Math.random().toString(36).slice(2)}`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', invite), { active: true, createdBy: 'console' });
  });
  const studio = browser();
  await signUp(studio, {
    invite,
    name,
    email: `${name.toLowerCase()}@example.com`,
    password: 'secret-123',
  });
  return studio;
}

/** Opens a Knowledge Card for its editor. */
async function loadCard(studio: Studio, id: string): Promise<CardContent> {
  const { content } = await loadItem(studio, id);
  if (content.type !== 'card') throw new Error(`${id} is not a card`);
  return content;
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
});
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
});

describe('the Knowledge Base tree', () => {
  it('a card added to a topic folder appears under it in Knowledge Cards', async () => {
    const jana = await author();

    const blackout = await addItem(jana, { type: 'folder', name: 'Blackout', parent: null });
    const card = await addItem(jana, { type: 'card', folder: blackout, language: 'en', title: 'No electricity' });

    const kb = await loadKnowledgeBase(jana);
    expect(kb.cards).toEqual([
      {
        kind: 'folder',
        id: blackout,
        name: 'Blackout',
        children: [{ kind: 'card', id: card, title: 'No electricity', missing: ['cs', 'en'], checks: ['noSource', 'notVerified'] }],
      },
    ]);
  });

  it('marks a card no longer once it has a Source and was verified, and keeps the date through later saves', async () => {
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });
    const card = await loadCard(jana, id);
    const sources = [{ label: { en: 'HZS ČR handbook' }, url: 'https://www.hzscr.cz' }];
    await saveItem(jana, id, { ...card, sources, verifiedOn: '2026-10-01' });
    const verified = await loadCard(jana, id);
    await saveItem(jana, id, { ...verified, versions: { en: { title: 'Water', body: 'Boil it.', keywords: [] } } });

    expect((await loadCard(jana, id)).verifiedOn).toBe('2026-10-01');
    expect((await loadKnowledgeBase(jana, null, '2026-10-11')).cards).toEqual([{ kind: 'card', id, title: 'Water', missing: ['cs'], checks: [] }]);
    expect((await loadKnowledgeBase(jana, null, '2027-10-02')).cards[0]).toMatchObject({ checks: ['notVerified'] });
  });

  it('names a card in the Studio language, else the Fallback Language, whichever language was saved last', async () => {
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Výpadek proudu' });
    const card = await loadCard(jana, id);
    await saveItem(jana, id, { ...card, versions: { ...card.versions, en: { title: 'Power outage', body: '', keywords: [] } } }, 1);
    // The Czech version saved again, after the English one.
    const { cs, ...others } = (await loadCard(jana, id)).versions;
    await saveItem(jana, id, { ...card, versions: { ...others, cs: { ...cs, body: 'Zůstaň v klidu.' } } }, 2);
    const only = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Pitná voda' });

    const titles = async (studioLanguage: string) =>
      Object.fromEntries((await loadKnowledgeBase(jana, studioLanguage)).cards.map((n) => [n.id, n.kind === 'card' && n.title]));
    expect(await titles('cs')).toEqual({ [id]: 'Výpadek proudu', [only]: 'Pitná voda' });
    expect(await titles('en')).toEqual({ [id]: 'Power outage', [only]: 'Pitná voda' });
    expect(await titles('uk')).toEqual({ [id]: 'Power outage', [only]: 'Pitná voda' });
  });
});

describe('the Add action', () => {
  it('puts each type of item in its own section', async () => {
    const jana = await author();

    const card = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Emergency kit' });
    const folder = await addItem(jana, { type: 'folder', name: 'Cold', parent: null });
    const text = await addItem(jana, { type: 'appText', key: 'chat.send' });

    const kb = await loadKnowledgeBase(jana);
    expect(kb.cards.map((n) => n.id)).toEqual([folder, card]);
    expect(kb.appTexts).toEqual([{ kind: 'appText', id: text, key: 'chat.send', missing: ['cs', 'en'] }]);
    expect(kb.images).toEqual([]);
    expect(kb.assistantInstructions).toEqual({ kind: 'assistantInstructions', id: ASSISTANT_INSTRUCTIONS });
  });

  it('gives cards with the same title different ids the snapshot contract accepts', async () => {
    const jana = await author();

    const first = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Voda!' });
    const second = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Voda' });
    const cyrillic = await addItem(jana, { type: 'card', folder: null, language: 'uk', title: 'Вода' });

    expect([first, second, cyrillic]).toEqual(['voda', 'voda-2', 'card']);
  });

  it('refuses a second App Text with the same key', async () => {
    const jana = await author();
    await addItem(jana, { type: 'appText', key: 'chat.send' });

    await expect(addItem(jana, { type: 'appText', key: 'chat.send' })).rejects.toThrow(ItemExistsError);
  });
});

describe('Assistant Instructions', () => {
  it('are edited like any other item', async () => {
    const jana = await author();
    const instructions = await loadItem(jana, ASSISTANT_INSTRUCTIONS);
    expect(instructions.content).toEqual({ type: 'assistantInstructions', texts: {} });

    await saveItem(jana, ASSISTANT_INSTRUCTIONS, {
      type: 'assistantInstructions',
      texts: { cs: 'Odpovídej jen podle karet.' },
    });

    const adam = await author('Adam');
    expect((await loadItem(adam, ASSISTANT_INSTRUCTIONS)).content).toEqual({
      type: 'assistantInstructions',
      texts: { cs: 'Odpovídej jen podle karet.' },
    });
  });
});

describe('history', () => {
  it('records every save with its author and time, newest first', async () => {
    const before = Date.now();
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });
    const adam = await author('Adam');
    const card = await loadCard(adam, id);
    await saveItem(adam, id, { ...card, isTip: true });

    const entries = await itemHistory(jana, id);

    expect(entries.map((e) => [e.version, e.action, e.author])).toEqual([
      [2, 'save', 'Adam'],
      [1, 'create', 'Jana'],
    ]);
    expect(entries[0].content).toMatchObject({ isTip: true });
    expect(entries[1].content).toMatchObject({ isTip: false });
    for (const e of entries) {
      expect(e.savedAt.getTime()).toBeGreaterThanOrEqual(before - 5000);
      expect(e.savedAt.getTime()).toBeLessThanOrEqual(Date.now() + 5000);
    }
  });
});

describe('differences between versions', () => {
  it('shows a card version marked work in progress, and unmarked again', async () => {
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Voda' });
    const card = await loadCard(jana, id);
    const plain = { title: 'Voda', body: 'Převař ji', keywords: [] };
    await saveItem(jana, id, { ...card, versions: { cs: plain } });
    await saveItem(jana, id, { ...card, versions: { cs: { ...plain, workInProgress: true } } });
    await saveItem(jana, id, { ...card, versions: { cs: plain } });
    const [unmarked, marked, first] = await itemHistory(jana, id);

    expect(diffVersions(first.content, marked.content)).toEqual([
      { field: 'Work in progress (cs)', lines: [{ kind: 'added', text: 'yes' }] },
    ]);
    expect(diffVersions(marked.content, unmarked.content)).toEqual([
      { field: 'Work in progress (cs)', lines: [{ kind: 'removed', text: 'yes' }] },
    ]);
  });

  it('shows the changed fields of a card, with the body compared line by line', async () => {
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Voda' });
    const card = await loadCard(jana, id);
    await saveItem(jana, id, {
      ...card,
      versions: { cs: { title: 'Voda', body: '# Zásoby\n\n3 litry na den\nPřevař ji', keywords: [] } },
    });
    await saveItem(jana, id, {
      ...card,
      isTip: true,
      versions: { cs: { title: 'Pitná voda', body: '# Zásoby\n\n4 litry na den\nPřevař ji', keywords: ['pití'] } },
    });
    const [newer, older] = await itemHistory(jana, id);

    expect(diffVersions(older.content, newer.content)).toEqual([
      { field: 'Tip', lines: [{ kind: 'removed', text: 'no' }, { kind: 'added', text: 'yes' }] },
      { field: 'Title (cs)', lines: [{ kind: 'removed', text: 'Voda' }, { kind: 'added', text: 'Pitná voda' }] },
      { field: 'Keywords (cs)', lines: [{ kind: 'added', text: 'pití' }] },
      {
        field: 'Body (cs)',
        lines: [
          { kind: 'same', text: '# Zásoby' },
          { kind: 'same', text: '' },
          { kind: 'removed', text: '3 litry na den' },
          { kind: 'added', text: '4 litry na den' },
          { kind: 'same', text: 'Převař ji' },
        ],
      },
    ]);
  });

  it('names a moved card’s folders, and finds no differences between equal versions', async () => {
    const jana = await author();
    const folder = await addItem(jana, { type: 'folder', name: 'Blackout', parent: null });
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Candles' });
    await moveItem(jana, id, folder);
    const [moved, created] = await itemHistory(jana, id);
    const names = { [folder]: 'Blackout' };

    expect(diffVersions(created.content, moved.content, (f) => names[f])).toEqual([
      { field: 'Folder', lines: [{ kind: 'removed', text: 'Knowledge Cards' }, { kind: 'added', text: 'Blackout' }] },
    ]);
    expect(diffVersions(moved.content, moved.content)).toEqual([]);
  });
});

describe('saving', () => {
  it('refuses a save made from a version someone else has since saved over', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });
    const opened = await loadItem(jana, id);
    await saveItem(petr, id, { ...(await loadCard(petr, id)), isTip: true }, opened.version);

    await expect(saveItem(jana, id, { ...(opened.content as CardContent), images: [] }, opened.version)).rejects.toThrow(
      ItemChangedError,
    );
    expect(await loadCard(jana, id)).toMatchObject({ isTip: true });
    expect((await loadItem(jana, id)).version).toBe(2);
  });
});

describe('a save conflict', () => {
  /** Jana and Petr open the same card; Petr saves first, so Jana's save conflicts. */
  async function conflict() {
    const jana = await author('Jana');
    const petr = await author('Petr');
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });
    const opened = await loadItem(jana, id);
    const theirs = { ...(await loadCard(petr, id)), isTip: true };
    await saveItem(petr, id, theirs, opened.version);
    const mine = { ...(opened.content as CardContent), images: ['bottle'] };
    const error = await saveItem(jana, id, mine, opened.version).catch((e: unknown) => e);
    if (!(error instanceof ItemChangedError)) throw new Error('expected a conflict');
    return { jana, petr, id, mine, theirs, conflict: error.conflict };
  }

  it('shows what the other Author saved, who saved it, and what was not saved', async () => {
    const { mine, theirs, conflict: c } = await conflict();

    expect(c.mine).toEqual(mine);
    expect(c.theirs).toMatchObject({ content: theirs, version: 2, deleted: false, author: 'Petr' });
    expect(diffVersions(c.theirs.content, c.mine)).toEqual([
      { field: 'Tip', lines: [{ kind: 'removed', text: 'yes' }, { kind: 'added', text: 'no' }] },
      { field: 'Images', lines: [{ kind: 'added', text: 'bottle' }] },
    ]);
  });

  it('keep mine saves my version over theirs, which stays in history', async () => {
    const { jana, id, mine, theirs, conflict: c } = await conflict();

    const saved = await resolveConflict(jana, c, { keep: 'mine' });

    expect(saved).toMatchObject({ content: mine, version: 3 });
    expect(await loadCard(jana, id)).toEqual(mine);
    expect((await itemHistory(jana, id))[1].content).toEqual(theirs);
  });

  it('keep theirs drops my changes and saves nothing', async () => {
    const { jana, id, theirs, conflict: c } = await conflict();

    const kept = await resolveConflict(jana, c, { keep: 'theirs' });

    expect(kept).toMatchObject({ content: theirs, version: 2 });
    expect((await loadItem(jana, id)).version).toBe(2);
  });

  it('a version combined by hand is saved over theirs', async () => {
    const { jana, id, mine, conflict: c } = await conflict();
    const combined = { ...mine, isTip: true };

    await resolveConflict(jana, c, { combined });

    expect(await loadItem(jana, id)).toMatchObject({ content: combined, version: 3 });
  });

  it('when the other Author deleted the item, keep mine brings it back', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });
    const opened = await loadItem(jana, id);
    await deleteItem(petr, id);
    const mine = { ...(opened.content as CardContent), isTip: true };

    const error = await saveItem(jana, id, mine, opened.version).catch((e: unknown) => e);
    const c = (error as ItemChangedError).conflict;
    expect(c.theirs).toMatchObject({ deleted: true, author: 'Petr' });

    await resolveConflict(jana, c, { keep: 'mine' });
    expect(await loadItem(jana, id)).toMatchObject({ content: mine, deleted: false, version: 3 });
    expect((await loadKnowledgeBase(jana)).cards.map((n) => n.id)).toEqual([id]);
  });

  it('conflicts again when yet another save came in while choosing', async () => {
    const { jana, petr, id, conflict: c } = await conflict();
    await saveItem(petr, id, { ...(await loadCard(petr, id)), images: ['tap'] });

    const error = await resolveConflict(jana, c, { keep: 'mine' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ItemChangedError);
    expect((error as ItemChangedError).conflict.theirs).toMatchObject({ version: 3, content: { images: ['tap'] } });
  });
});

describe('restoring', () => {
  it('an older version becomes the newest one, and the restore is itself in history', async () => {
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });
    const v1 = await loadCard(jana, id);
    await saveItem(jana, id, { ...v1, isTip: true });

    await restoreVersion(jana, id, 1);

    expect((await loadItem(jana, id)).content).toEqual(v1);
    expect((await itemHistory(jana, id)).map((e) => [e.version, e.action, e.restoredFrom])).toEqual([
      [3, 'restore', 1],
      [2, 'save', undefined],
      [1, 'create', undefined],
    ]);
  });

  it('a folder restored into a folder that now sits inside it lands directly under Knowledge Cards', async () => {
    const jana = await author();
    const a = await addItem(jana, { type: 'folder', name: 'A', parent: null });
    const b = await addItem(jana, { type: 'folder', name: 'B', parent: null });
    await moveItem(jana, a, b);
    await moveItem(jana, a, null);
    await moveItem(jana, b, a);

    await restoreVersion(jana, a, 2);

    expect((await loadKnowledgeBase(jana)).cards).toEqual([
      { kind: 'folder', id: a, name: 'A', children: [{ kind: 'folder', id: b, name: 'B', children: [] }] },
    ]);
  });
});

describe('deleting', () => {
  it('removes a card from the tree, records who deleted it, and can bring it back', async () => {
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });

    await deleteItem(jana, id);

    expect((await loadKnowledgeBase(jana)).cards).toEqual([]);
    expect(await draftCards(jana)).toEqual([]);
    expect(await deletedItems(jana)).toEqual([
      { id, label: 'Water', type: 'card', version: 2, deletedBy: 'Jana', deletedAt: expect.any(Date) },
    ]);
    expect((await itemHistory(jana, id))[0]).toMatchObject({ version: 2, action: 'delete', author: 'Jana' });

    await restoreVersion(jana, id, 2);

    expect((await loadKnowledgeBase(jana)).cards).toEqual([{ kind: 'card', id, title: 'Water', missing: ['cs', 'en'], checks: ['noSource', 'notVerified'] }]);
    expect(await deletedItems(jana)).toEqual([]);
  });

  it('a restored card whose topic folder is gone lands directly under Knowledge Cards', async () => {
    const jana = await author();
    const folder = await addItem(jana, { type: 'folder', name: 'Blackout', parent: null });
    const id = await addItem(jana, { type: 'card', folder, language: 'en', title: 'Candles' });
    await deleteItem(jana, id);
    await deleteItem(jana, folder);

    await restoreVersion(jana, id, 2);

    expect((await loadKnowledgeBase(jana)).cards).toEqual([{ kind: 'card', id, title: 'Candles', missing: ['cs', 'en'], checks: ['noSource', 'notVerified'] }]);
  });

  it('refuses to delete a topic folder that still holds cards or folders', async () => {
    const jana = await author();
    const folder = await addItem(jana, { type: 'folder', name: 'Blackout', parent: null });
    await addItem(jana, { type: 'card', folder, language: 'en', title: 'Candles' });

    await expect(deleteItem(jana, folder)).rejects.toThrow(FolderNotEmptyError);
  });

  it('the Assistant Instructions cannot be deleted', async () => {
    const jana = await author();

    await expect(deleteItem(jana, ASSISTANT_INSTRUCTIONS)).rejects.toThrow();
  });
});

describe('organising the tree', () => {
  it('renames a topic folder and moves a card and a folder', async () => {
    const jana = await author();
    const blackout = await addItem(jana, { type: 'folder', name: 'Blackout', parent: null });
    const water = await addItem(jana, { type: 'folder', name: 'Water', parent: null });
    const card = await addItem(jana, { type: 'card', folder: blackout, language: 'en', title: 'Boil water' });

    await renameFolder(jana, blackout, 'Power cut');
    await moveItem(jana, card, water);
    await moveItem(jana, water, blackout);

    expect((await loadKnowledgeBase(jana)).cards).toEqual([
      {
        kind: 'folder',
        id: blackout,
        name: 'Power cut',
        children: [
          { kind: 'folder', id: water, name: 'Water', children: [{ kind: 'card', id: card, title: 'Boil water', missing: ['cs', 'en'], checks: ['noSource', 'notVerified'] }] },
        ],
      },
    ]);
  });

  it('refuses to move a folder into itself or one of its own folders', async () => {
    const jana = await author();
    const health = await addItem(jana, { type: 'folder', name: 'Health', parent: null });
    const firstAid = await addItem(jana, { type: 'folder', name: 'First aid', parent: health });

    await expect(moveItem(jana, health, firstAid)).rejects.toThrow(FolderIntoItselfError);
    await expect(moveItem(jana, health, health)).rejects.toThrow(FolderIntoItselfError);
  });

  it('lists folders and cards alphabetically, folders first', async () => {
    const jana = await author();
    const b = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Batteries' });
    const a = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Antiseptic' });
    const water = await addItem(jana, { type: 'folder', name: 'Water', parent: null });
    const cold = await addItem(jana, { type: 'folder', name: 'Cold', parent: null });

    expect((await loadKnowledgeBase(jana)).cards.map((n) => n.id)).toEqual([cold, water, a, b]);
  });
});

describe('editing a Knowledge Card', () => {
  it('saves the header form and the markdown body, and another Author opens them', async () => {
    const jana = await author();
    const id = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'Pitná voda' });
    const card = await loadCard(jana, id);

    await saveItem(jana, id, {
      ...card,
      isTip: true,
      versions: {
        cs: { title: 'Pitná voda', body: '## Zásoby\n\n- **3 litry** na osobu a den', keywords: ['voda', 'pití'] },
      },
    });

    const adam = await author('Adam');
    expect((await loadItem(adam, id)).content).toEqual({
      type: 'card',
      folder: null,
      isTip: true,
      images: [],
      versions: {
        cs: { title: 'Pitná voda', body: '## Zásoby\n\n- **3 litry** na osobu a den', keywords: ['voda', 'pití'] },
      },
    });
  });
});
