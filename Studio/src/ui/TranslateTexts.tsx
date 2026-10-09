import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { loadAppTexts, missingTexts, translateAppText, type AppTextRow, type Language, type LanguageSettings } from '../core';
import { studio } from '../firebase';
import { languageName } from './format';

/**
 * Translating App Texts side by side: one row per App Text, the language translated from on the left,
 * the language translated into on the right. Saving saves only the rows changed, only in that language.
 */
export function TranslateTexts({
  settings,
  onSaved,
  onDirtyChange,
}: {
  settings: LanguageSettings;
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [rows, setRows] = useState<AppTextRow[] | null>(null);
  const [from, setFrom] = useState<Language>(settings.languages[0]);
  const [into, setInto] = useState<Language>(settings.languages.find((l) => l !== settings.languages[0]) ?? settings.languages[0]);
  /** Typed translations not saved yet, by App Text id. */
  const [typed, setTyped] = useState<Map<string, string>>(new Map());
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setRows(await loadAppTexts(studio));
    } catch (e) {
      setErrors([(e as Error).message]);
    }
  }, []);

  useEffect(() => void reload(), [reload]);

  const dirty = typed.size > 0;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  function type(row: AppTextRow, text: string) {
    setTyped((t) => {
      const next = new Map(t);
      // Typed back to how it is saved: nothing to save.
      if (text === (row.texts[into] ?? '')) next.delete(row.id);
      else next.set(row.id, text);
      return next;
    });
    setNotice(null);
  }

  async function save() {
    if (!rows || !dirty || busy) return;
    setBusy(true);
    setErrors([]);
    const sent = [...typed];
    // Each App Text is its own item, so they are saved side by side.
    const outcomes = await Promise.allSettled(
      sent.map(([id, text]) => translateAppText(studio, id, into, rows.find((r) => r.id === id)?.texts[into] ?? '', text)),
    );
    const failed: string[] = [];
    const left = new Map<string, string>();
    outcomes.forEach((o, i) => {
      if (o.status === 'fulfilled') return;
      left.set(...sent[i]);
      failed.push((o.reason as Error).message);
    });
    // Edits typed while saving stay unsaved.
    setTyped((now) => {
      const next = new Map(left);
      for (const [id, text] of now) if (text !== typed.get(id)) next.set(id, text);
      return next;
    });
    setErrors(failed);
    setNotice(failed.length === 0 ? 'Saved' : null);
    await reload();
    onSaved();
    setBusy(false);
  }

  function saveOnShortcut(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void save();
    }
  }

  const missing = (r: AppTextRow) => missingTexts(r.texts, [into]).length > 0;
  const shown = rows?.filter((r) => !onlyMissing || missing(r) || typed.has(r.id)) ?? [];
  const missingCount = rows?.filter(missing).length ?? 0;
  const languageOptions = settings.languages.map((l) => (
    <option key={l} value={l}>
      {languageName(l)}
    </option>
  ));

  return (
    <section className="translate-texts" onKeyDown={saveOnShortcut}>
      <h1>Translate App Texts</h1>
      <div className="item-row">
        <label htmlFor="translate-from">From</label>
        <select id="translate-from" value={from} disabled={dirty} onChange={(e) => setFrom(e.target.value)}>
          {languageOptions}
        </select>
        <label htmlFor="translate-into">Into</label>
        <select id="translate-into" value={into} disabled={dirty} onChange={(e) => setInto(e.target.value)}>
          {languageOptions}
        </select>
        <label className="only-missing">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
          Only those not translated yet
        </label>
      </div>
      {dirty && <p className="hint">Save or discard the translations before choosing other languages.</p>}
      {rows && rows.length > 0 && (
        <p className="hint">
          {missingCount === 0
            ? `Every App Text is translated into ${languageName(into)}.`
            : `${missingCount} of ${rows.length} App Texts not translated into ${languageName(into)} yet.`}
        </p>
      )}
      {errors.map((e) => (
        <p key={e} className="error" role="alert">
          {e}
        </p>
      ))}
      {rows === null && errors.length === 0 && <p className="hint">Opening App Texts…</p>}
      {rows && rows.length === 0 && <p className="hint">No App Texts yet.</p>}
      {shown.length > 0 && (
        <table className="translate-table">
          <thead>
            <tr>
              <th scope="col">Key</th>
              <th scope="col">{languageName(from)}</th>
              <th scope="col">{languageName(into)}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className={missing(r) ? 'missing' : undefined}>
                <th scope="row">
                  <code>{r.key}</code>
                </th>
                <td lang={from}>
                  {r.texts[from]?.trim() ? r.texts[from] : <span className="hint">Not written in {languageName(from)}</span>}
                </td>
                <td>
                  <textarea
                    lang={into}
                    aria-label={`${r.key} in ${languageName(into)}`}
                    value={typed.get(r.id) ?? r.texts[into] ?? ''}
                    placeholder={missing(r) ? 'Not translated yet' : undefined}
                    onChange={(e) => type(r, e.target.value)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="card-actions">
        <button type="button" className="primary" disabled={!dirty || busy} onClick={() => void save()}>
          Save translations
        </button>
        <button type="button" disabled={!dirty || busy} onClick={() => setTyped(new Map())}>
          Discard
        </button>
        <span className="save-status" role="status">
          {busy ? 'Saving…' : (notice ?? (dirty ? `${typed.size} unsaved. Ctrl+S saves.` : ''))}
        </span>
      </div>
    </section>
  );
}
