import { describe, expect, it } from 'vitest';
import { BUILT_IN_APP_TEXTS, BUILT_IN_STUDIO_TEXTS, missingTexts } from '../src/core';
import { cs } from '../src/ui/manual/cs';
import { en } from '../src/ui/manual/en';
import type { Block, Manual } from '../src/ui/manual/types';

const kind = (block: Block) => {
  if ('img' in block) return `img ${block.img}`;
  if ('steps' in block) return `steps ${block.steps.length}`;
  if ('list' in block) return `list ${block.list.length}`;
  return Object.keys(block)[0];
};

/** What must match between the languages: the sections, who sees them, and the shape and pictures of their blocks. */
const outline = (manual: Manual) =>
  manual.sections.map((s) => ({ id: s.id, publisher: s.publisher ?? false, blocks: s.blocks.map(kind) }));

describe('the team manual', () => {
  it('starts with every App Text and Studio Text translated into Czech and English', () => {
    for (const texts of [BUILT_IN_APP_TEXTS, BUILT_IN_STUDIO_TEXTS]) {
      expect(Object.entries(texts).filter(([, wording]) => missingTexts(wording, ['cs', 'en']).length > 0)).toEqual([]);
    }
  });

  it('says the same in Czech as in English', () => {
    expect(outline(cs)).toEqual(outline(en));
  });

  it('explains what the Knowledge Base is made of before showing how to edit it', () => {
    const ids = en.sections.map((s) => s.id);
    expect(ids.indexOf('what')).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf('what')).toBeLessThan(ids.indexOf('write'));
  });

  it('names the Studio’s buttons in Czech as the Studio shows them in Czech', () => {
    const text = JSON.stringify(cs);
    const english = Object.values(BUILT_IN_STUDIO_TEXTS)
      .filter((t) => t.cs !== t.en)
      .map((t) => `**${t.en}**`)
      .filter((label) => text.includes(label));
    expect(english).toEqual([]);
  });
});
