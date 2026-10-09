import { missingTexts, type Language } from '../core';
import { languageName } from './format';
import { useT } from './texts';

/** One text per language, stacked; a language with no text yet is marked as still to translate. */
export function TextsPerLanguage({
  id,
  texts,
  languages,
  long = false,
  onChange,
}: {
  /** Prefix of the fields' ids. */
  id: string;
  texts: Record<Language, string>;
  languages: Language[];
  long?: boolean;
  onChange: (language: Language, text: string) => void;
}) {
  const t = useT();
  return (
    <div className="language-texts">
      {languages.map((l) => {
        const missing = missingTexts(texts, [l]).length > 0;
        return (
          <div key={l} className={missing ? 'language-text missing' : 'language-text'}>
            <label htmlFor={`${id}-${l}`}>
              {languageName(l)}
              {missing && <span className="missing-note">{t('studio.texts.notTranslated')}</span>}
            </label>
            <textarea
              id={`${id}-${l}`}
              lang={l}
              className={long ? 'item-text long' : 'item-text'}
              value={texts[l] ?? ''}
              onChange={(e) => onChange(l, e.target.value)}
            />
          </div>
        );
      })}
    </div>
  );
}
