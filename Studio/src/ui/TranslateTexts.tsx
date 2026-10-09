import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  appTextsFile,
  isPublisherText,
  checkImport,
  loadAppTexts,
  missingTexts,
  readAppTextsFile,
  translateAppText,
  type AppTextRow,
  type Language,
  type LanguageSettings,
  type TextScope,
} from '../core';
import { studio } from '../firebase';
import { languageName } from './format';
import { useT } from './texts';

/** What the last import brought, for the Author to review before saving. */
interface ImportReport {
  file: string;
  taken: number;
  leftOut: string[];
  placeholders: string[];
}

/**
 * The App Texts of the app or of the Studio (`scope`) in one language, `into`: every text it shows, one row each, beside the same text in
 * a language to translate from. Also for fixing the wording of a language already there. A translation
 * can be exported as a file (keys included), translated outside the Studio (e.g. by an LLM) and imported
 * back. Saving saves only the rows changed, only in `into`.
 */
export function TranslateTexts({
  scope,
  isPublisher,
  into,
  settings,
  onSaved,
  onDirtyChange,
}: {
  scope: TextScope;
  /** Only a Publisher words the Studio Texts only Publishers see. */
  isPublisher: boolean;
  into: Language;
  settings: LanguageSettings;
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const [rows, setRows] = useState<AppTextRow[] | null>(null);
  const [from, setFrom] = useState<Language>(settings.languages.find((l) => l !== into) ?? into);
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
      setRows(await loadAppTexts(studio, scope));
    } catch (e) {
      setErrors([(e as Error).message]);
    }
  }, [scope]);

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
    setNotice(failed.length === 0 ? t.count('studio.translate.savedCount', sent.length) : null);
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
    link.download = `${scope}-texts-${from}.json`;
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
      const check = checkImport(rows.filter(mayWord), from, readAppTextsFile(await file.text()));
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

  const mayWord = (r: AppTextRow) => isPublisher || !isPublisherText(r.key);
  const missing = (r: AppTextRow) => missingTexts(r.texts, [into]).length > 0;
  const shown = rows?.filter((r) => !onlyMissing || missing(r) || typed.has(r.key)) ?? [];
  const missingCount = rows?.filter(missing).length ?? 0;
  const fromOptions = settings.languages
    .filter((l) => l !== into)
    .map((l) => (
      <option key={l} value={l}>
        {languageName(l)}
      </option>
    ));

  return (
    <section className="translate-texts" onKeyDown={saveOnShortcut}>
      <p className="card-place">
        {t('studio.tree.appTexts')} / {t(scope === 'studio' ? 'studio.tree.textsOfStudio' : 'studio.tree.textsOfApp')}
      </p>
      <h1>{languageName(into)}</h1>
      <p className="hint">
        {t(scope === 'studio' ? 'studio.translate.introStudio' : 'studio.translate.introApp', { language: languageName(into) })}
        {rows &&
          ` ${
            missingCount === 0
              ? t('studio.translate.allWritten', { total: rows.length, language: languageName(into) })
              : t('studio.translate.toTranslate', { missing: missingCount, total: rows.length })
          }`}
      </p>

      <div className="translate-toolbar">
        <label>
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
          {t('studio.translate.onlyMissing')}
        </label>
        <span className="spacer" />
        <button type="button" disabled={!rows} onClick={exportFile}>
          {t('studio.translate.export', { language: languageName(from) })}
        </button>
        <button type="button" disabled={!rows || busy} onClick={() => fileInput.current?.click()}>
          {t('studio.translate.import', { language: languageName(into) })}
        </button>
        <input ref={fileInput} type="file" accept=".json,.txt,application/json,text/plain" hidden onChange={(e) => void importFile(e)} />
      </div>
      <details className="hint translate-file-help">
        <summary>{t('studio.translate.fileHelpTitle')}</summary>
        {t('studio.translate.fileHelp', { language: languageName(from) })}
      </details>

      {report && (
        <div className="import-report" role="status">
          <p>{t.count('studio.translate.imported', report.taken, { file: report.file, language: languageName(into) })}</p>
          {report.placeholders.length > 0 && (
            <p className="error">
              {t('studio.translate.placeholders', { keys: report.placeholders.join(', '), language: languageName(from) })}
            </p>
          )}
          {report.leftOut.length > 0 && <p>{t('studio.translate.leftOut', { keys: report.leftOut.join(', ') })}</p>}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {errors.map((e) => (
        <p key={e} className="error" role="alert">
          {e}
        </p>
      ))}
      {rows === null && errors.length === 0 && <p className="hint">{t('studio.translate.opening')}</p>}

      {rows && (
        <table className="translate-table">
          <thead>
            <tr>
              <th scope="col" className="translate-source">
                <label>
                  <span className="visually-hidden">{t('studio.translate.from')}</span>
                  <select value={from} disabled={dirty} onChange={(e) => setFrom(e.target.value)} title={t('studio.translate.fromTitle')}>
                    {fromOptions}
                  </select>
                </label>
              </th>
              <th scope="col" className="translate-target">
                {languageName(into)}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const warn = report?.placeholders.includes(r.key) && typed.has(r.key);
              return (
                <tr
                  key={r.key}
                  title={r.key}
                  className={[missing(r) ? 'missing' : '', warn ? 'warn' : ''].join(' ').trim() || undefined}
                >
                  <td lang={from} className="translate-source">
                    {r.texts[from]?.trim() ? r.texts[from] : <span className="hint">{t('studio.translate.notWrittenIn', { language: languageName(from) })}</span>}
                  </td>
                  <td className="translate-target">
                    <textarea
                      lang={into}
                      aria-label={t('studio.translate.inLanguage', { text: r.texts[from] || r.key, language: languageName(into) })}
                      value={typed.get(r.key) ?? r.texts[into] ?? ''}
                      readOnly={!mayWord(r)}
                      title={mayWord(r) ? undefined : t('studio.translate.publisherOnly')}
                      placeholder={missing(r) ? t('studio.texts.notTranslated') : undefined}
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
          {t('studio.translate.save')}
        </button>
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={() => {
            setTyped(new Map());
            setReport(null);
          }}
        >
          {t('studio.translate.discard')}
        </button>
        <span className="save-status" role="status">
          {busy ? t('studio.common.saving') : dirty ? t('studio.translate.unsaved', { count: typed.size }) : ''}
        </span>
      </div>
    </section>
  );
}
