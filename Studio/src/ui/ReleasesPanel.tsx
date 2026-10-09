import { useCallback, useEffect, useState } from 'react';
import {
  cutRelease,
  DraftNotReadyError,
  listReleases,
  previewRelease,
  rollBackDraft,
  shortHash,
  type Release,
  type ReleasePreview,
} from '../core';
import { studio } from '../firebase';
import { when } from './format';

/**
 * Publisher only: what the next Release would change, cutting it, and rolling the Draft back to an
 * earlier Release. `changes` counts loads of the Draft, so the preview follows every save.
 */
export function ReleasesPanel({ changes, onRolledBack }: { changes: number; onRolledBack: () => void }) {
  const [preview, setPreview] = useState<ReleasePreview | null>(null);
  const [notReady, setNotReady] = useState<string[]>([]);
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Why the Releases or the preview could not be read; cleared by the next successful read. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [list, next] = await Promise.all([listReleases(studio), previewRelease(studio).catch((e: unknown) => e)]);
      setReleases(list);
      if (next instanceof Error) throw next;
      setPreview(next as ReleasePreview);
      setNotReady([]);
      setLoadError(null);
    } catch (e) {
      setPreview(null);
      if (e instanceof DraftNotReadyError) {
        setNotReady(e.problems);
        setLoadError(null);
      } else setLoadError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, changes]);

  async function act(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
    await reload();
  }

  function cut(p: ReleasePreview) {
    if (!window.confirm(`Cut Release ${p.number}? Citizens' apps will be offered it, and it can never be changed.`)) return;
    void act(async () => `Release ${(await cutRelease(studio, p)).number} is cut. Citizens' apps are offered it from now on.`);
  }

  function rollBack(r: Release) {
    const message =
      `Roll the whole Draft back to Release ${r.number}? Every item becomes as it was then; items added since are deleted. ` +
      'Each change is kept in the item’s history.';
    if (!window.confirm(message)) return;
    void act(async () => {
      const changed = await rollBackDraft(studio, r.number);
      onRolledBack();
      return changed === 0
        ? `The Draft was already as in Release ${r.number}.`
        : `The Draft is back to Release ${r.number}: ${changed} ${changed === 1 ? 'item' : 'items'} changed.`;
    });
  }

  const latest = releases?.[0];
  return (
    <section className="releases">
      <h1>Releases</h1>
      <p className="hint">
        A Release is a numbered, frozen copy of the Draft. Citizens’ apps are offered the latest one, and every new app build
        contains it.
      </p>
      {notice && <p role="status">{notice}</p>}
      {[error, loadError].map(
        (e) =>
          e && (
            <p key={e} className="error" role="alert">
              {e}
            </p>
          ),
      )}

      <h2>{preview ? `Release ${preview.number}` : 'The next Release'}</h2>
      {notReady.length > 0 && (
        <div className="error" role="alert">
          <p>The Draft cannot be released yet:</p>
          <ul>
            {notReady.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {preview && preview.changes.length === 0 && <p>Nothing changed since Release {latest?.number ?? preview.number - 1}.</p>}
      {preview && preview.changes.length > 0 && (
        <>
          <p>{latest ? `Changes since Release ${latest.number}:` : 'What it holds:'}</p>
          <ul className="release-changes">
            {preview.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
          {preview.leftOut.length > 0 && (
            <>
              <p className="hint">Unfinished, so not in the Release:</p>
              <ul>
                {preview.leftOut.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
          <button className="primary" disabled={busy} onClick={() => cut(preview)}>
            Cut Release {preview.number}
          </button>
        </>
      )}

      <h2>Earlier Releases</h2>
      {releases?.length === 0 && <p className="hint">No Release has been cut yet.</p>}
      <ol className="release-list" reversed>
        {releases?.map((r) => (
          <li key={r.number}>
            <p>
              <strong>Release {r.number}</strong> <code className="draft-code">{shortHash(r.hash)}</code>, cut{' '}
              {when.format(r.cutAt)} by {r.author}.{' '}
              <button disabled={busy} onClick={() => rollBack(r)}>
                Roll the Draft back to this
              </button>
            </p>
            <ul>
              {r.changes.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
