import { describe, expect, it } from 'vitest';
import { cs } from '../src/ui/manual/cs';
import { en } from '../src/ui/manual/en';
import type { Manual } from '../src/ui/manual/types';

/** What must match between the languages: the sections, who sees them, and the shape and pictures of their blocks. */
const outline = (manual: Manual) =>
  manual.sections.map((s) => ({
    id: s.id,
    publisher: s.publisher ?? false,
    blocks: s.blocks.map((b) => ('img' in b ? `img ${b.img}` : 'steps' in b ? `steps ${b.steps.length}` : 'list' in b ? `list ${b.list.length}` : Object.keys(b)[0])),
  }));

describe('the team manual', () => {
  it('says the same in Czech as in English', () => {
    expect(outline(cs)).toEqual(outline(en));
  });

  it('explains what the Knowledge Base is made of before showing how to edit it', () => {
    const ids = en.sections.map((s) => s.id);
    expect(ids.indexOf('what')).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf('what')).toBeLessThan(ids.indexOf('write'));
  });
});
