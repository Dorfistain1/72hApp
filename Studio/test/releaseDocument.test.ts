import { describe, expect, it } from 'vitest';
import { BUILT_IN_STUDIO_TEXTS, releaseDocument, type Snapshot, type SnapshotCard, type StudioTextKey } from '../src/core';

/** The Studio's built-in wording in `language`, as the Releases page gives it. */
const wording =
  (language: string) =>
  (key: StudioTextKey, values: Record<string, string | number> = {}) =>
    (BUILT_IN_STUDIO_TEXTS[key][language] ?? BUILT_IN_STUDIO_TEXTS[key].en).replace(/\{(\w+)\}/g, (all, n: string) =>
      n in values ? String(values[n]) : all,
    );

const card = (change: Partial<SnapshotCard> = {}): SnapshotCard => ({
  id: 'water',
  folder: ['Supplies'],
  isTip: false,
  images: [],
  versions: {
    cs: { title: 'Voda', body: 'Převařte ji.', keywords: [], needTexts: {} },
    en: { title: 'Water', body: 'Boil it.', keywords: [], needTexts: {} },
  },
  sources: [{ label: { cs: 'Příručka HZS ČR', en: 'HZS ČR handbook' }, url: 'https://www.hzscr.cz/72h' }],
  verifiedOn: '2026-03-01',
  ...change,
});

const snapshot = (cards: SnapshotCard[], change: Partial<Snapshot> = {}): Snapshot => ({
  formatVersion: 2,
  kind: 'release',
  releaseNumber: 4,
  hash: `sha256:${'a'.repeat(64)}`,
  languages: ['cs', 'en'],
  fallbackLanguage: 'en',
  assistantInstructions: { en: 'Answer only from the cards.' },
  appTexts: {},
  images: [],
  needs: [],
  cards,
  ...change,
});

const cutAt = new Date('2026-10-01T10:00:00Z');
const exported = (s: Snapshot, language = 'en') => releaseDocument(s, { language, cutAt, wording: wording(language) });

/** The document's text without tags, spaces collapsed. */
const text = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

describe('Exporting a Release as a readable document', () => {
  it('is one HTML file naming the Release, its date and its language', () => {
    const html = exported(snapshot([card()]));

    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('<html lang="en">');
    expect(text(html)).toContain('Release 4');
    expect(text(html)).toContain('October 1, 2026');
  });

  it('lists the cards by folder, each with its title and body', () => {
    const html = exported(
      snapshot([
        card({ id: 'radio', folder: ['Power', 'Blackout'], versions: { en: { title: 'Radio', body: 'Use a **crank** radio.', keywords: [], needTexts: {} } } }),
        card(),
        card({ id: 'call', folder: [], versions: { en: { title: '112', body: 'Call it.', keywords: [], needTexts: {} } } }),
      ]),
    );

    const t = text(html);
    expect(t.indexOf('Knowledge Cards')).toBeLessThan(t.indexOf('112'));
    expect(t.indexOf('Power / Blackout')).toBeLessThan(t.indexOf('Radio'));
    expect(t.indexOf('Supplies')).toBeLessThan(t.indexOf('Water'));
    expect(t.indexOf('112')).toBeLessThan(t.indexOf('Power / Blackout'));
    expect(t.indexOf('Radio')).toBeLessThan(t.indexOf('Supplies'));
    expect(html).toContain('<strong>crank</strong>');
  });

  it('writes each card in the chosen language, else in the Fallback Language, saying so', () => {
    const s = snapshot([card(), card({ id: 'fire', versions: { en: { title: 'Fire', body: 'Get out.', keywords: [], needTexts: {} } } })]);

    const t = text(exported(s, 'cs'));

    expect(t).toContain('Voda');
    expect(t).toContain('Převařte ji.');
    expect(t).toContain('Příručka HZS ČR');
    expect(t).toMatch(/Fire.*angličtina \(en\)/);
    expect(t).not.toContain('Boil it.');
  });

  it('takes a blank text in the chosen language as missing', () => {
    const t = text(exported(snapshot([card({ sources: [{ label: { cs: ' ', en: 'Leaflet' } }] })]), 'cs'));

    expect(t).toContain('Leaflet');
  });

  it('gives each card its Sources with their addresses, its Verified on date and whether it is a Tip', () => {
    const html = exported(snapshot([card({ isTip: true, sources: [...card().sources, { label: { en: 'Leaflet' } }] })]));

    expect(html).toContain('<a href="https://www.hzscr.cz/72h">https://www.hzscr.cz/72h</a>');
    expect(text(html)).toContain('HZS ČR handbook');
    expect(text(html)).toContain('Leaflet');
    expect(text(html)).toContain('Verified on March 1, 2026');
    expect(text(html)).toContain('Tip');
  });

  it('marks cards with no Source or not verified for over 12 months before the Release', () => {
    const t = text(
      exported(
        snapshot([
          card({ id: 'a', versions: { en: { title: 'Fresh', body: 'x', keywords: [], needTexts: {} } } }),
          card({ id: 'b', sources: [], versions: { en: { title: 'Uncited', body: 'x', keywords: [], needTexts: {} } } }),
          card({ id: 'c', verifiedOn: '2025-09-30', versions: { en: { title: 'Old', body: 'x', keywords: [], needTexts: {} } } }),
          card({ id: 'd', verifiedOn: null, versions: { en: { title: 'Never', body: 'x', keywords: [], needTexts: {} } } }),
        ]),
      ),
    );

    expect(t).toMatch(/Fresh(?:(?!To check).)*Never/);
    expect(t).toMatch(/Never.*To check: not verified/);
    expect(t).toMatch(/Old.*To check: not verified/);
    expect(t).toMatch(/Uncited.*To check: no Source/);
  });

  it('shows the images with their descriptions', () => {
    const html = exported(
      snapshot([card({ images: ['kit'] })], {
        images: [{ id: 'kit', url: 'https://img.example.com/kit.png', sha256: 'b'.repeat(64), description: { en: 'A packed kit' } }],
      }),
    );

    expect(html).toContain('<img src="https://img.example.com/kit.png" alt="A packed kit">');
    expect(html).toContain('<figcaption>A packed kit</figcaption>');
  });

  it("puts each Need text under its card, labelled with the Need's name", () => {
    const t = text(
      exported(
        snapshot(
          [card({ versions: { en: { title: 'Water', body: 'Boil it.', keywords: [], needTexts: { mobility: 'Ask a neighbour to carry it.' } } } })],
          { needs: [{ id: 'mobility', name: { cs: 'Omezená pohyblivost', en: 'Limited mobility' }, description: {} }] },
        ),
      ),
    );

    expect(t).toMatch(/Boil it\..*Limited mobility.*Ask a neighbour to carry it\./);
  });

  it('never lets a card run script in the document', () => {
    const html = exported(
      snapshot([
        card({
          versions: { en: { title: '<b>Water</b>', body: '<script>alert(1)</script> [x](javascript:alert(1))', keywords: [], needTexts: {} } },
          sources: [{ label: { en: '"><script>' }, url: 'https://e.com/"onload="x' }],
        }),
      ]),
    );

    expect(html).not.toMatch(/<script|href="javascript|"onload/);
    expect(html).toContain('&lt;b&gt;Water&lt;/b&gt;');
  });

  it('is the same every time for the same Release', () => {
    const s = snapshot([card()]);

    expect(exported(s)).toEqual(exported(structuredClone(s)));
  });
});
