import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  addLanguage,
  appTextsFile,
  checkImport,
  loadAppTexts,
  missingTexts,
  readAppTextsFile,
  translateAppText,
  type AppTextRow,
  type Language,
  type LanguageSettings,
} from '../core';
import { studio } from '../firebase';
import { languageName } from './format';

/** What the last import brought, for the Author to review before saving. */
interface ImportReport {
  file: string;
  taken: number;
  leftOut: string[];
  placeholders: string[];
}

/**
 * Translating App Texts side by side: every text the app shows, one row each, the language translated
 * from on the left, the language translated into on the right. A translation can also be exported as a
 * file, translated outside the Studio (e.g. by an LLM) and imported back. Saving saves only the rows
 * changed, only in that language.
 */
export function TranslateTexts({
  settings,
  isPublisher,
  onSaved,
  onLanguagesChanged,
  onDirtyChange,
}: {
  settings: LanguageSettings;
  isPublisher: boolean;
  onSaved: () => void;
  onLanguagesChanged: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [rows, setRows] = useState<AppTextRow[] | null>(null);
  const [from, setFrom] = useState<Language>(settings.languages[0]);
  const [into, setInto] = useState<Language>(settings.languages.find((l) => l !== settings.languages[0]) ?? settings.languages[0]);
  /** Typed or imported translations not saved yet, by key. */
  const [typed, setTyped] = useState<Map<string, string>>(new Map());
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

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

  const saved = (key: string) => rows?.find((r) => r.key === key)?.texts[into] ?? '';

  function type(key: string, text: string) {
    setTyped((t) => {
      const next = new Map(t);
      // Typed back to how it is saved: nothing to save.
      if (text === saved(key)) next.delete(key);
      else next.set(key, text);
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
    const outcomes = await Promise.allSettled(sent.map(([key, text]) => translateAppText(studio, key, into, saved(key), text)));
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
      for (const [key, text] of now) if (text !== typed.get(key)) next.set(key, text);
      return next;
    });
    setErrors(failed);
    setNotice(failed.length === 0 ? `Saved ${sent.length} ${sent.length === 1 ? 'translation' : 'translations'}.` : null);
    setReport(null);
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

  function exportFile() {
    if (!rows) return;
    const url = URL.createObjectURL(new Blob([appTextsFile(rows, from)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `app-texts-${from}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !rows) return;
    setErrors([]);
    setNotice(null);
    try {
      const check = checkImport(rows, from, readAppTextsFile(await file.text()));
      setTyped((t) => {
        const next = new Map(t);
        for (const [key, text] of check.texts) {
          if (text === saved(key)) next.delete(key);
          else next.set(key, text);
        }
        return next;
      });
      setReport({ file: file.name, taken: check.texts.size, leftOut: check.unknown, placeholders: check.placeholders });
    } catch (error) {
      setReport(null);
      setErrors([`${file.name}: ${(error as Error).message}`]);
    }
  }

  async function newLanguage() {
    const code = window.prompt('Code of the new language, e.g. uk for Ukrainian, de for German:');
    if (!code?.trim()) return;
    try {
      const added = await addLanguage(studio, code);
      onLanguagesChanged();
      setInto(added);
      setNotice(`${languageName(added)} added. Translate the texts below, or import a file.`);
    } catch (e) {
      setErrors([(e as Error).message]);
    }
  }

  const missing = (r: AppTextRow) => missingTexts(r.texts, [into]).length > 0;
  const shown = rows?.filter((r) => !onlyMissing || missing(r) || typed.has(r.key)) ?? [];
  const missingCount = rows?.filter(missing).length ?? 0;
  const languageOptions = settings.languages.map((l) => (
    <option key={l} value={l}>
      {languageName(l)}
    </option>
  ));

  return (
    <section className="translate-texts" onKeyDown={saveOnShortcut}>
      <h1>Translate App Texts</h1>
      <p className="hint">
        Every text the app shows: buttons, menus, messages. Knowledge Cards and the Assistant Instructions are translated in
        their own editors. Write each text in the right column and save, or export the left column as a file, have it
        translated (e.g. by an LLM, keeping every key and every {'{placeholder}'}), and import the result.
      </p>

      <div className="translate-toolbar">
        <label>
          From
          <select value={from} disabled={dirty} onChange={(e) => setFrom(e.target.value)}>
            {languageOptions}
          </select>
        </label>
        <label>
          Into
          <select value={into} disabled={dirty} onChange={(e) => setInto(e.target.value)}>
            {languageOptions}
          </select>
        </label>
        {isPublisher && (
          <button type="button" disabled={dirty} onClick={() => void newLanguage()}>
            New language…
          </button>
        )}
        <span className="spacer" />
        <button type="button" disabled={!rows} onClick={exportFile}>
          Export {from} as file
        </button>
        <button type="button" disabled={!rows || busy} onClick={() => fileInput.current?.click()}>
          Import {into} from file…
        </button>
        <input ref={fileInput} type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={(e) => void importFile(e)} />
      </div>

      <div className="translate-toolbar">
        <label>
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
          Only those not translated yet
        </label>
        {rows && (
          <span className="hint">
            {missingCount === 0
              ? `All ${rows.length} texts are translated into ${languageName(into)}.`
              : `${missingCount} of ${rows.length} texts not translated into ${languageName(into)} yet.`}
          </span>
        )}
      </div>
      {dirty && <p className="hint">Save or discard the translations before choosing other languages.</p>}

      {report && (
        <div className="import-report" role="status">
          <p>
            {report.file}: {report.taken} {report.taken === 1 ? 'text' : 'texts'} taken into {languageName(into)}. Review them,
            then Save translations.
          </p>
          {report.placeholders.length > 0 && (
            <p className="error">
              Check the {'{placeholders}'} of {report.placeholders.join(', ')}: they differ from {languageName(from)}.
            </p>
          )}
          {report.leftOut.length > 0 && <p>Left out (unknown key or empty): {report.leftOut.join(', ')}.</p>}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {errors.map((e) => (
        <p key={e} className="error" role="alert">
          {e}
        </p>
      ))}
      {rows === null && errors.length === 0 && <p className="hint">Opening App Texts…</p>}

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
            {shown.map((r) => {
              const warn = report?.placeholders.includes(r.key) && typed.has(r.key);
              return (
                <tr key={r.key} className={[missing(r) ? 'missing' : '', warn ? 'warn' : ''].join(' ').trim() || undefined}>
                  <th scope="row">
                    <code>{r.key}</code>
                    {!r.inStudio && <span className="built-in">built into the app</span>}
                  </th>
                  <td lang={from} className="translate-source">
                    {r.texts[from]?.trim() ? r.texts[from] : <span className="hint">Not written in {languageName(from)}</span>}
                  </td>
                  <td>
                    <textarea
                      lang={into}
                      aria-label={`${r.key} in ${languageName(into)}`}
                      value={typed.get(r.key) ?? r.texts[into] ?? ''}
                      placeholder={missing(r) ? 'Not translated yet' : undefined}
                      onChange={(e) => type(r.key, e.target.value)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="card-actions translate-actions">
        <button type="button" className="primary" disabled={!dirty || busy} onClick={() => void save()}>
          Save translations
        </button>
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={() => {
            setTyped(new Map());
            setReport(null);
          }}
        >
          Discard
        </button>
        <span className="save-status" role="status">
          {busy ? 'Saving…' : dirty ? `${typed.size} unsaved. Ctrl+S saves.` : ''}
        </span>
      </div>
    </section>
  );
}
