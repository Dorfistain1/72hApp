import type { Language } from '../core';
import { languageName } from './format';
import { useT } from './texts';

/**
 * Which language an item is edited in, one tab per language; a language still to translate is marked.
 */
export function LanguageBar({
  languages,
  current,
  missing,
  onChange,
}: {
  languages: Language[];
  current: Language;
  missing: Language[];
  onChange: (language: Language) => void;
}) {
  const t = useT();
  return (
    <div className="language-bar">
      <div className="language-tabs" role="group" aria-label={t('studio.languageBar.label')}>
        {languages.map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={l === current}
            className={missing.includes(l) ? 'missing' : undefined}
            title={missing.includes(l) ? t('studio.languageBar.notTranslatedInto', { language: languageName(l) }) : languageName(l)}
            onClick={() => onChange(l)}
          >
            {languageName(l)}
            {missing.includes(l) && <span className="visually-hidden">{t('studio.languageBar.notTranslatedAfter')}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
