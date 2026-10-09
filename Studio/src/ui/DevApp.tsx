import { useEffect, useState } from 'react';
import { DraftNotReadyError, exportDraft, lastDraftExport, shortHash, type LastDraftExport } from '../core';
import { devAppUrl, studio } from '../firebase';
import { when } from './format';
import { useT } from './texts';

/** Where the Draft the dev app Syncs stands. */
export interface DraftForDevApp {
  /** The Draft as last exported; null before the first export. */
  last: LastDraftExport | null;
  /** An export is under way. */
  exporting: boolean;
  /** Unfinished items the last export left out. */
  leftOut: string[];
  /** Why the last export failed; empty when it did not. */
  problems: string[];
}

/** Once the Draft has stopped changing for this long, it is exported. */
const EXPORT_DELAY_MS = 1500;

/**
 * Keeps the Draft the dev app Syncs equal to the Studio's: exports it a moment after each change
 * (`changes` counts them), so an Author can tap Sync on the phone right after saving.
 */
export function useDraftForDevApp(changes: number): DraftForDevApp {
  const [state, setState] = useState<DraftForDevApp>({ last: null, exporting: false, leftOut: [], problems: [] });

  useEffect(() => {
    if (changes === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setState((s) => ({ ...s, exporting: true }));
      let leftOut: string[] = [];
      let problems: string[] = [];
      try {
        ({ leftOut } = await exportDraft(studio));
      } catch (e) {
        problems = e instanceof DraftNotReadyError ? e.problems : [(e as Error).message];
      }
      const last = await lastDraftExport(studio).catch(() => null);
      if (!cancelled) setState({ last, exporting: false, leftOut, problems });
    }, EXPORT_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [changes]);

  return state;
}

/** The top bar's short word on the dev app's Draft, e.g. "Dev app: Draft 9f86d081". */
export function DevAppStatus({ draft }: { draft: DraftForDevApp }) {
  const t = useT();
  if (draft.exporting) return <>{t('studio.topbar.devAppSending')}</>;
  if (draft.problems.length > 0) return <>{t('studio.topbar.devAppFailed')}</>;
  if (draft.last) return <>{t('studio.topbar.devAppDraft', { code: shortHash(draft.last.hash) })}</>;
  return <>{t('studio.topbar.devApp')}</>;
}

/** How to test the Draft on a phone: get the dev app, Sync, and check the Draft code matches. */
export function DevAppPanel({ draft }: { draft: DraftForDevApp }) {
  const t = useT();
  return (
    <section className="dev-app">
      <h1>{t('studio.devApp.title')}</h1>
      <ol>
        <li>
          {devAppUrl ? (
            t.rich('studio.devApp.install', { link: <a href={devAppUrl}>{t('studio.devApp.installLink')}</a> })
          ) : (
            t('studio.devApp.installNoLink')
          )}
        </li>
        <li>{t('studio.devApp.sentOnSave')}</li>
        <li>{t('studio.devApp.sync')}</li>
      </ol>

      <h2>{t('studio.devApp.gets')}</h2>
      {draft.exporting && <p role="status">{t('studio.devApp.sending')}</p>}
      {draft.last ? (
        <p>
          {t.rich('studio.devApp.sent', {
            code: <code className="draft-code">{shortHash(draft.last.hash)}</code>,
            when: when.format(draft.last.exportedAt),
            author: draft.last.author,
          })}
        </p>
      ) : (
        !draft.exporting && <p className="hint">{t('studio.devApp.nothingSent')}</p>
      )}

      {draft.problems.length > 0 && (
        <div className="error" role="alert">
          <p>{t('studio.devApp.failed')}</p>
          <ul>
            {draft.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {draft.leftOut.length > 0 && (
        <>
          <h2>{t('studio.devApp.notOnPhone')}</h2>
          <p className="hint">{t('studio.devApp.unfinished')}</p>
          <ul>
            {draft.leftOut.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
