import { useEffect, useState } from 'react';
import { DraftNotReadyError, exportDraft, lastDraftExport, shortHash, type LastDraftExport } from '../core';
import { devAppUrl, studio } from '../firebase';
import { when } from './format';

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
  if (draft.exporting) return <>Dev app: sending the Draft…</>;
  if (draft.problems.length > 0) return <>Dev app: the Draft cannot be sent</>;
  if (draft.last) return <>Dev app: Draft {shortHash(draft.last.hash)}</>;
  return <>Dev app</>;
}

/** How to test the Draft on a phone: get the dev app, Sync, and check the Draft code matches. */
export function DevAppPanel({ draft }: { draft: DraftForDevApp }) {
  return (
    <section className="dev-app">
      <h1>Test on a phone</h1>
      <ol>
        <li>
          {devAppUrl ? (
            <>
              Install the <a href={devAppUrl}>dev app from Firebase App Distribution</a> (an Android phone; open the link on the
              phone).
            </>
          ) : (
            <>Install the dev app. (No App Distribution link is set up for this Studio yet: ask the developer.)</>
          )}
        </li>
        <li>Every change you save here is sent to the dev app a moment later.</li>
        <li>
          In the dev app, tap the Sync button at the top of the chat, then Sync. The phone shows the code of the Draft it has; it
          matches the one below once your change has arrived.
        </li>
      </ol>

      <h2>The Draft the dev app gets</h2>
      {draft.exporting && <p role="status">Sending the Draft…</p>}
      {draft.last ? (
        <p>
          Draft <code className="draft-code">{shortHash(draft.last.hash)}</code>, sent {when.format(draft.last.exportedAt)} by{' '}
          {draft.last.author}.
        </p>
      ) : (
        !draft.exporting && <p className="hint">Nothing has been sent yet.</p>
      )}

      {draft.problems.length > 0 && (
        <div className="error" role="alert">
          <p>The latest changes could not be sent, so the dev app still gets the Draft above:</p>
          <ul>
            {draft.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {draft.leftOut.length > 0 && (
        <>
          <h2>Not on the phone yet</h2>
          <p className="hint">These are unfinished, so the dev app does not get them until they are filled in:</p>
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
