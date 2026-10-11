import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_INSTRUCTIONS,
  cardChecks,
  cardsToCheck,
  diffVersions,
  releaseChecks,
  snapshotOf,
  todayIso,
  type CardCheck,
  type CardContent,
  type CardSource,
  type Item,
  type ItemContent,
  type TreeNode,
} from '../src/core';

let version = 0;
const item = (id: string, content: ItemContent): Item => ({ id, content, version: ++version, deleted: false });
const instructions = item(ASSISTANT_INSTRUCTIONS, { type: 'assistantInstructions', texts: { en: 'Answer only from the cards.' } });
const handbook: CardSource = { label: { cs: 'Příručka HZS ČR', en: 'HZS ČR handbook' }, url: 'https://www.hzscr.cz/72h' };
const card = (change: Partial<CardContent> = {}): CardContent => ({
  type: 'card',
  folder: null,
  isTip: false,
  images: [],
  versions: { en: { title: 'Water', body: 'Boil it.', keywords: [] } },
  ...change,
});

describe('the checks a card needs', () => {
  const today = '2026-10-11';

  it('wants nothing of a card with a Source, verified within 12 months', () => {
    expect(cardChecks(card({ sources: [handbook], verifiedOn: '2025-10-11' }), today)).toEqual([]);
  });

  it('flags a card with no Source, also when its only Source has no label', () => {
    expect(cardChecks(card({ verifiedOn: today }), today)).toEqual(['noSource']);
    expect(cardChecks(card({ sources: [{ label: { en: ' ' }, url: 'https://a.cz' }], verifiedOn: today }), today)).toEqual(['noSource']);
  });

  it('flags a card never verified, or verified more than 12 months ago', () => {
    expect(cardChecks(card({ sources: [handbook] }), today)).toEqual(['notVerified']);
    expect(cardChecks(card({ sources: [handbook], verifiedOn: '2025-10-10' }), today)).toEqual(['notVerified']);
    expect(cardChecks(card({ sources: [], verifiedOn: null }), today)).toEqual(['noSource', 'notVerified']);
  });

  it('counts 12 months by the calendar, from a leap day too', () => {
    expect(cardChecks(card({ sources: [handbook], verifiedOn: '2024-02-29' }), '2025-02-28')).toEqual([]);
    expect(cardChecks(card({ sources: [handbook], verifiedOn: '2024-02-29' }), '2025-03-02')).toEqual(['notVerified']);
  });

  it('dates today by the local calendar', () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});

describe('the tree filtered to the cards to check', () => {
  const leaf = (id: string, checks: CardCheck[]): TreeNode => ({
    kind: 'card',
    id,
    title: id,
    missing: [],
    checks,
  });

  it('keeps only cards with a check, and the folders leading to them', () => {
    const tree: TreeNode[] = [
      { kind: 'folder', id: 'f1', name: 'Water', children: [leaf('boil', ['noSource']), leaf('store', [])] },
      { kind: 'folder', id: 'f2', name: 'Fire', children: [leaf('smoke', [])] },
      { kind: 'folder', id: 'f3', name: 'Food', children: [{ kind: 'folder', id: 'f4', name: 'Tins', children: [leaf('open', ['notVerified'])] }] },
      leaf('top', ['noSource', 'notVerified']),
    ];

    expect(cardsToCheck(tree)).toEqual([
      { kind: 'folder', id: 'f1', name: 'Water', children: [leaf('boil', ['noSource'])] },
      { kind: 'folder', id: 'f3', name: 'Food', children: [{ kind: 'folder', id: 'f4', name: 'Tins', children: [leaf('open', ['notVerified'])] }] },
      leaf('top', ['noSource', 'notVerified']),
    ]);
  });
});

describe('Sources and Verified on in a snapshot', () => {
  it('exports a card’s Sources in order, with blank labels and an empty address left out, and its Verified on date', async () => {
    const live = [
      instructions,
      item(
        'water',
        card({
          sources: [handbook, { label: { cs: 'Leták obce', en: '' }, url: ' ' }],
          verifiedOn: '2026-03-14',
        }),
      ),
    ];

    const [exported] = (await snapshotOf(live)).snapshot.cards;

    expect(exported.sources).toEqual([handbook, { label: { cs: 'Leták obce' } }]);
    expect(exported.verifiedOn).toBe('2026-03-14');
  });

  it('exports a card saved before Sources as one with none and not verified', async () => {
    const [exported] = (await snapshotOf([instructions, item('water', card())])).snapshot.cards;

    expect(exported.sources).toEqual([]);
    expect(exported.verifiedOn).toBeUndefined();
  });

  it('leaves out a Source with no label, and an address that is not http(s), and lists them', async () => {
    const live = [
      instructions,
      item('water', card({ sources: [{ label: {}, url: 'https://a.cz' }, { label: { en: 'Leaflet' }, url: 'ftp://a.cz' }] })),
    ];

    const { snapshot, leftOut } = await snapshotOf(live);

    expect(snapshot.cards[0].sources).toEqual([{ label: { en: 'Leaflet' } }]);
    expect(leftOut).toEqual(['Card "Water": Source "Leaflet" has no http(s) address', 'Card "Water": a Source with no label']);
  });
});

describe('the cards to check before a Release', () => {
  it('lists each released card with no Source or not verified for 12 months, by title in the Fallback Language', async () => {
    const live = [
      instructions,
      item('settings:languages', { type: 'languages', languages: ['cs', 'en'], fallback: 'en' }),
      item('water', card({ versions: { cs: { title: 'Voda', body: 'b', keywords: [] }, en: { title: 'Water', body: 'b', keywords: [] } } })),
      item('fire', card({ versions: { cs: { title: 'Oheň', body: 'b', keywords: [] } }, sources: [handbook], verifiedOn: '2024-01-01' })),
      item('food', card({ versions: { en: { title: 'Food', body: 'b', keywords: [] } }, sources: [handbook], verifiedOn: '2026-09-01' })),
    ];
    const { snapshot } = await snapshotOf(live, 1);

    expect(releaseChecks(snapshot, '2026-10-11')).toEqual([
      { id: 'fire', title: 'Oheň', checks: ['notVerified'], verifiedOn: '2024-01-01' },
      { id: 'water', title: 'Water', checks: ['noSource', 'notVerified'] },
    ]);
  });
});

describe('Sources and Verified on in history', () => {
  it('shows each Source on a line, and the Verified on date', () => {
    const older = card({ sources: [handbook] });
    const newer = card({ sources: [handbook, { label: { en: 'Leaflet' }, url: '' }], verifiedOn: '2026-10-11' });

    expect(diffVersions(older, newer)).toEqual([
      {
        field: 'Sources',
        lines: [
          { kind: 'same', text: 'cs: Příručka HZS ČR · en: HZS ČR handbook · https://www.hzscr.cz/72h' },
          { kind: 'added', text: 'en: Leaflet' },
        ],
      },
      { field: 'Verified on', lines: [{ kind: 'added', text: '2026-10-11' }] },
    ]);
  });

  it('shows no change for a card saved before Sources and the same card with none', () => {
    expect(diffVersions(card(), card({ sources: [] }))).toEqual([]);
  });
});
