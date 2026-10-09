import { useState, type FormEvent } from 'react';
import { addLanguage, setFallbackLanguage, type LanguageSettings } from '../core';
import { studio } from '../firebase';
import { languageName } from './format';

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
      return `${languageName(added)} added. After the next Sync the app offers it; until it is translated, the app shows the Fallback Language.`;
    });
  }

  function fallBackTo(language: string) {
    void act(async () => {
      await setFallbackLanguage(studio, language);
      return `${languageName(language)} is now the Fallback Language.`;
    });
  }

  return (
    <section className="languages">
      <h1>Languages</h1>
      <p className="hint">
        The languages Citizens can pick in the app, in the order the app lists them. Whatever is not translated into a
        Citizen's language is shown in the Fallback Language.
      </p>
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
                {l === settings.fallback && <strong className="fallback-mark">Fallback Language</strong>}
              </li>
            ))}
          </ul>
          {isPublisher ? (
            <>
              <h2>Fallback Language</h2>
              <p className="item-row">
                <label htmlFor="fallback-language">Fall back to</label>
                <select id="fallback-language" value={settings.fallback} disabled={busy} onChange={(e) => fallBackTo(e.target.value)}>
                  {settings.languages.map((l) => (
                    <option key={l} value={l}>
                      {languageName(l)}
                    </option>
                  ))}
                </select>
              </p>
              <h2>Add a language</h2>
              <form className="item-row" onSubmit={add}>
                <label htmlFor="new-language">Code</label>
                <input
                  id="new-language"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="e.g. uk"
                  required
                  aria-describedby="new-language-hint"
                />
                <button type="submit" className="primary" disabled={busy}>
                  Add language
                </button>
              </form>
              <p id="new-language-hint" className="hint">
                A language code: uk for Ukrainian, de for German, vi for Vietnamese.
                {code.trim() && ` This is ${languageName(code.trim().toLowerCase())}.`}
              </p>
            </>
          ) : (
            <p className="hint">Only a Publisher adds languages and sets the Fallback Language.</p>
          )}
        </>
      )}
    </section>
  );
}
