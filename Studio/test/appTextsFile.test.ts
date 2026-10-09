import { describe, expect, it } from 'vitest';
import { AppTextsFileError, appTextsFile, checkImport, readAppTextsFile, type AppTextRow } from '../src/core';

const rows: AppTextRow[] = [
  { key: 'common.cancel', texts: { cs: 'Zrušit', en: 'Cancel' }, inStudio: false },
  { key: 'battery.low', texts: { cs: 'Baterie má {percent} %.\nŠetřete ji.' }, inStudio: true },
];

describe('the App Texts file, for translating outside the Studio', () => {
  it('lists every App Text in one language, by key, as JSON', () => {
    expect(JSON.parse(appTextsFile(rows, 'cs'))).toEqual({ 'battery.low': 'Baterie má {percent} %.\nŠetřete ji.', 'common.cancel': 'Zrušit' });
    expect(Object.keys(JSON.parse(appTextsFile(rows, 'cs')))).toEqual(['battery.low', 'common.cancel']);
    expect(JSON.parse(appTextsFile(rows, 'en'))).toEqual({ 'battery.low': '', 'common.cancel': 'Cancel' });
  });

  it('reads JSON back', () => {
    expect(readAppTextsFile('{ "common.cancel": "Скасувати" }')).toEqual({ 'common.cancel': 'Скасувати' });
  });

  it('reads a text file of key = text lines; \\n is a new line, # starts a comment', () => {
    const txt = '# Ukrainian\n\ncommon.cancel = Скасувати\nbattery.low=Батарея {percent} %.\\nЗбережіть її.\n';
    expect(readAppTextsFile(txt)).toEqual({ 'common.cancel': 'Скасувати', 'battery.low': 'Батарея {percent} %.\nЗбережіть її.' });
  });

  it('refuses anything else, saying where', () => {
    expect(() => readAppTextsFile('{ "common.cancel": 3 }')).toThrow(AppTextsFileError);
    expect(() => readAppTextsFile('[1, 2]')).toThrow(AppTextsFileError);
    expect(() => readAppTextsFile('common.cancel = ok\nnot a line')).toThrow(/line 2/);
  });
});

describe('checking an imported translation', () => {
  it('takes the known keys, and lists unknown keys, blank texts and changed placeholders', () => {
    const result = checkImport(rows, 'cs', {
      'common.cancel': 'Скасувати',
      'battery.low': 'Батарея {percnt} %.',
      'chat.unknown': 'x',
      'common.ok': ' ',
    });

    expect(result.texts).toEqual(
      new Map([
        ['common.cancel', 'Скасувати'],
        ['battery.low', 'Батарея {percnt} %.'],
      ]),
    );
    expect(result.unknown).toEqual(['chat.unknown', 'common.ok']);
    expect(result.placeholders).toEqual(['battery.low']);
  });
});
