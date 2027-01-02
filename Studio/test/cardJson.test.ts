import { describe, expect, it } from 'vitest';
import { applyCardJson, CardJsonError, cardJsonPrompt, type CardContent, type CardJsonContext } from '../src/core';

const context: CardJsonContext = {
  languages: ['cs', 'en'],
  folders: [{ id: 'f1', name: 'Blackout', path: 'Power / Blackout' }],
  needs: [{ needId: 'wheelchair', title: 'Wheelchair' }],
};
const empty: CardContent = { type: 'card', folder: null, isTip: false, images: [], versions: {} };

describe('applyCardJson', () => {
  it('fills a card from JSON wrapped in a code block', () => {
    const json = JSON.stringify({
      folder: 'power / blackout',
      isTip: true,
      versions: { cs: { title: 'Výpadek', body: '## Hned\n\n- Zhasněte', keywords: ['proud', 'proud'], needTexts: { Wheelchair: 'Pozor.' } } },
      sources: [{ label: { cs: 'HZS' }, url: 'https://hzscr.cz' }],
    });
    const { card, languages, skipped } = applyCardJson(empty, `Here:\n\`\`\`json\n${json}\n\`\`\``, context);
    expect(languages).toEqual(['cs']);
    expect(skipped).toEqual([]);
    expect(card.folder).toBe('f1');
    expect(card.isTip).toBe(true);
    expect(card.versions.cs).toEqual({ title: 'Výpadek', body: '## Hned\n\n- Zhasněte', keywords: ['proud'], needTexts: { wheelchair: 'Pozor.' } });
    expect(card.sources).toEqual([{ label: { cs: 'HZS' }, url: 'https://hzscr.cz' }]);
  });

  it('keeps what the JSON does not name', () => {
    const card: CardContent = { ...empty, versions: { en: { title: 'Old', body: 'x', keywords: ['k'] } } };
    const result = applyCardJson(card, '{"versions":{"en":{"title":"New"}}}', context);
    expect(result.card.versions.en).toEqual({ title: 'New', body: 'x', keywords: ['k'] });
  });

  it('skips an unknown folder and Need, rejects the rest', () => {
    const { skipped } = applyCardJson(empty, '{"folder":"Nope","versions":{"cs":{"title":"T","needTexts":{"zzz":"a"}}}}', context);
    expect(skipped).toHaveLength(2);
    expect(() => applyCardJson(empty, 'nope', context)).toThrow(CardJsonError);
    expect(() => applyCardJson(empty, '{"titel":"x"}', context)).toThrow(/Unknown field/);
    expect(() => applyCardJson(empty, '{"versions":{"de":{"title":"x"}}}', context)).toThrow(/not a language/);
    expect(() => applyCardJson(empty, '{"sources":[{"label":{"cs":"a"},"url":"ftp://x"}]}', context)).toThrow(/http/);
  });

  it('lists the languages, folders and Needs in the prompt', () => {
    const prompt = cardJsonPrompt(context);
    expect(prompt).toContain('"cs"');
    expect(prompt).toContain('Power / Blackout');
    expect(prompt).toContain('wheelchair: Wheelchair');
  });
});
