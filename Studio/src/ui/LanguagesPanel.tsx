import { useState, type FormEvent } from 'react';
import { addLanguage, setFallbackLanguage, type LanguageSettings } from '../core';
import { studio } from '../firebase';
import { languageName } from './format';
import { useT } from './texts';

/** The languages the app offers Citizens and the Fallback Language; Publishers change them, Authors see them. */
export function LanguagesPanel({
  settings,
  isPublisher,
  onChanged,
}: {
  settings: LanguageSettings | null;
  isPublisher: boolean;
  onChanged: () => void;
}) {
  const t = useT();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function act(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  function add(e: FormEvent) {
    e.preventDefault();
    void act(async () => {
      const added = await addLanguage(studio, code);
      setCode('');
      return t('studio.publisher.languages.added', { language: languageName(added) });
    });
  }

  function fallBackTo(language: string) {
    void act(async () => {
      await setFallbackLanguage(studio, language);
      return t('studio.publisher.languages.nowFallback', { language: languageName(language) });
    });
  }

  return (
    <section className="languages">
      <h1>{t('studio.topbar.languages')}</h1>
      <p className="hint">{t('studio.languages.intro')}</p>
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {settings && (
        <>
          <ul className="language-list">
            {settings.languages.map((l) => (
              <li key={l}>
                {languageName(l)}
                {l === settings.fallback && <strong className="fallback-mark">{t('studio.languages.fallback')}</strong>}
              </li>
            ))}
          </ul>
          {isPublisher ? (
            <>
              <h2>{t('studio.languages.fallback')}</h2>
              <p className="item-row">
                <label htmlFor="fallback-language">{t('studio.publisher.languages.fallBackTo')}</label>
                <select id="fallback-language" value={settings.fallback} disabled={busy} onChange={(e) => fallBackTo(e.target.value)}>
                  {settings.languages.map((l) => (
                    <option key={l} value={l}>
                      {languageName(l)}
                    </option>
                  ))}
                </select>
              </p>
              <h2>{t('studio.publisher.languages.addTitle')}</h2>
              <form className="item-row" onSubmit={add}>
                <label htmlFor="new-language">{t('studio.publisher.languages.code')}</label>
                <input
                  id="new-language"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={t('studio.publisher.languages.codeExample')}
                  required
                  aria-describedby="new-language-hint"
                />
                <button type="submit" className="primary" disabled={busy}>
                  {t('studio.publisher.languages.add')}
                </button>
              </form>
              <p id="new-language-hint" className="hint">
                {t('studio.publisher.languages.codeHint')}
                {code.trim() && ` ${t('studio.publisher.languages.thisIs', { language: languageName(code.trim().toLowerCase()) })}`}
              </p>
            </>
          ) : (
            <p className="hint">{t('studio.languages.onlyPublisher')}</p>
          )}
        </>
      )}
    </section>
  );
}
