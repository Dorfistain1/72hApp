import { describe, expect, it } from 'vitest';
import {
  appTextRowsOf,
  ASSISTANT_INSTRUCTIONS,
  BUILT_IN_APP_TEXTS,
  BUILT_IN_STUDIO_TEXTS,
  CONFIRM_TEXTS,
  imageTreeOf,
  isPublisherText,
  snapshotOf,
  studioTextsOf,
  type ImageTreeNode,
  type Item,
  type ItemContent,
} from '../src/core';

let version = 0;
const item = (id: string, content: ItemContent): Item => ({ id, content, version: ++version, deleted: false });
const folder = (id: string, name: string, parent: string | null = null) => item(id, { type: 'folder', name, parent });
const card = (id: string, folderId: string | null, images: string[]) =>
  item(id, { type: 'card', folder: folderId, isTip: false, images, versions: { en: { title: id, body: 'b', keywords: [] } } });
const image = (imageId: string, name = imageId) =>
  item(`image:${imageId}`, { type: 'image', name, url: `https://img/${imageId}.png`, sha256: imageId, description: {} });

/** The tree as names: a folder is `name/` with its children, an image its name. */
function names(nodes: ImageTreeNode[]): unknown[] {
  return nodes.map((n) => (n.kind === 'folder' ? { [`${n.name}/`]: names(n.children) } : n.name));
}

describe('the Images tree, arranged by the cards showing each image', () => {
  it('puts an image in the topic folder of the card showing it, folders made as needed', () => {
    const live = [
      folder('folder:water', 'Drinking water'),
      folder('folder:boil', 'Boiling', 'folder:water'),
      folder('folder:empty', 'Fire'),
      card('filter', 'folder:water', ['filter']),
      card('pot', 'folder:boil', ['pot']),
      image('filter'),
      image('pot'),
    ];

    expect(names(imageTreeOf(live))).toEqual([{ 'Drinking water/': [{ 'Boiling/': ['pot'] }, 'filter'] }]);
  });

  it('lists an image shown in several folders in each of them, once per folder', () => {
    const live = [
      folder('folder:water', 'Drinking water'),
      folder('folder:food', 'Food'),
      card('a', 'folder:water', ['pot']),
      card('b', 'folder:water', ['pot']),
      card('c', 'folder:food', ['pot']),
      image('pot'),
    ];

    expect(names(imageTreeOf(live))).toEqual([{ 'Drinking water/': ['pot'] }, { 'Food/': ['pot'] }]);
  });

  it('keeps images of cards outside any folder at the top, and images on no card in their own folder', () => {
    const live = [card('a', null, ['torch']), image('torch'), image('spare'), image('Another')];

    expect(names(imageTreeOf(live))).toEqual([{ '/': ['Another', 'spare'] }, 'torch']);
  });

  it('keeps an image whose card is in a folder cut off from the tree at the top, not lost', () => {
    const live = [folder('folder:lost', 'Lost', 'folder:deleted'), card('a', 'folder:lost', ['torch']), image('torch')];

    expect(names(imageTreeOf(live))).toEqual(['torch']);
  });
});

describe('App Texts for the app and for the Studio', () => {
  const live = [
    item('text:chat.title', { type: 'appText', key: 'chat.title', texts: { en: 'Chat' } }),
    item('text:studio.topbar.signOut', { type: 'appText', key: 'studio.topbar.signOut', texts: { en: 'Sign out', cs: 'Odhlásit' } }),
  ];

  it('lists the app’s texts and the Studio’s texts apart', () => {
    const app = appTextRowsOf(live, 'app').map((r) => r.key);
    const studio = appTextRowsOf(live, 'studio').map((r) => r.key);

    expect(app).toContain('chat.title');
    expect(app).toEqual(expect.arrayContaining(Object.keys(BUILT_IN_APP_TEXTS)));
    expect(app.some((k) => k.startsWith('studio.'))).toBe(false);
    expect(studio).toEqual(expect.arrayContaining(Object.keys(BUILT_IN_STUDIO_TEXTS)));
    expect(studio.every((k) => k.startsWith('studio.'))).toBe(true);
  });

  it('gives the Studio its wording: the Studio’s own where written, built in otherwise', () => {
    const texts = studioTextsOf(live);

    expect(texts['studio.topbar.signOut']).toEqual({ en: 'Sign out', cs: 'Odhlásit' });
    const other = Object.keys(BUILT_IN_STUDIO_TEXTS).find((k) => k !== 'studio.topbar.signOut')!;
    expect(texts[other]).toEqual(BUILT_IN_STUDIO_TEXTS[other]);
  });

  it('has every Studio Text built in in Czech too, with the same words in braces', () => {
    const braces = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

    for (const [key, texts] of Object.entries(BUILT_IN_STUDIO_TEXTS)) {
      expect(texts.cs?.trim(), key).toBeTruthy();
      expect(braces(texts.cs), key).toEqual(braces(texts.en));
    }
  });

  it('has each Czech form by a number: one, few, many and other', () => {
    const forms = Object.keys(BUILT_IN_STUDIO_TEXTS).filter((k) => k.endsWith('.one'));

    expect(forms.length).toBeGreaterThan(0);
    for (const one of forms) {
      const base = one.slice(0, -'.one'.length);
      const [few, other] = [BUILT_IN_STUDIO_TEXTS[`${base}.few`].cs, BUILT_IN_STUDIO_TEXTS[`${base}.other`].cs];
      expect(BUILT_IN_STUDIO_TEXTS[one].cs, base).not.toEqual(other);
      expect(few, base).toBeTruthy();
      expect(BUILT_IN_STUDIO_TEXTS[`${base}.many`].cs, base).toBeTruthy();
    }
  });

  it('shows the built-in Czech of a Studio Text written in the Studio without Czech', () => {
    const englishOnly = [item('text:studio.common.save', { type: 'appText', key: 'studio.common.save', texts: { en: 'Store' } })];

    expect(studioTextsOf(englishOnly)['studio.common.save']).toEqual({ en: 'Store', cs: BUILT_IN_STUDIO_TEXTS['studio.common.save'].cs });
  });

  it('keeps confirmations in built-in English, out of the texts anyone can reword', () => {
    const keys = appTextRowsOf([], 'studio').map((r) => r.key);

    expect(Object.keys(CONFIRM_TEXTS).length).toBeGreaterThan(0);
    for (const confirm of Object.keys(CONFIRM_TEXTS)) expect(keys).not.toContain(confirm);
    expect(keys.filter(isPublisherText)).toContain('studio.publisher.topbar.releases');
  });

  it('never sends the Studio’s texts to the phone', async () => {
    const withInstructions = [...live, item(ASSISTANT_INSTRUCTIONS, { type: 'assistantInstructions', texts: { en: 'Help.' } })];

    const { snapshot } = await snapshotOf(withInstructions);

    expect(Object.keys(snapshot.appTexts)).toEqual(['chat.title']);
  });
});
