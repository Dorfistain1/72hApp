import { useCallback, useEffect, useState } from 'react';
import {
  cutRelease,
  DraftNotReadyError,
  listReleases,
  previewRelease,
  rollBackDraft,
  shortHash,
  type Release,
  type ReleaseCheck,
  type ReleasePreview,
} from '../core';
import { studio } from '../firebase';
import { formatDay, when } from './format';
import { useT } from './texts';

/**
 * Publisher only: what the next Release would change, cutting it, and rolling the Draft back to an
 * earlier Release. `changes` counts loads of the Draft, so the preview follows every save.
 */
export function ReleasesPanel({ changes, onRolledBack }: { changes: number; onRolledBack: () => void }) {
  const t = useT();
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
    if (!window.confirm(t.confirm('confirm.cutRelease', { number: p.number }))) return;
    void act(async () => t('studio.publisher.releases.cutDone', { number: (await cutRelease(studio, p)).number }));
  }

  function rollBack(r: Release) {
    if (!window.confirm(t.confirm('confirm.rollBack', { number: r.number }))) return;
    void act(async () => {
      const changed = await rollBackDraft(studio, r.number);
      onRolledBack();
      return changed === 0
        ? t('studio.publisher.releases.alreadyThere', { number: r.number })
        : t.count('studio.publisher.releases.rolledBack', changed, { number: r.number });
    });
  }

  const latest = releases?.[0];
  return (
    <section className="releases">
      <h1>{t('studio.publisher.topbar.releases')}</h1>
      <p className="hint">{t('studio.publisher.releases.intro')}</p>
      {notice && <p role="status">{notice}</p>}
      {[error, loadError].map(
        (e) =>
          e && (
            <p key={e} className="error" role="alert">
              {e}
            </p>
          ),
      )}

      <h2>{preview ? t('studio.publisher.releases.release', { number: preview.number }) : t('studio.publisher.releases.next')}</h2>
      {notReady.length > 0 && (
        <div className="error" role="alert">
          <p>{t('studio.publisher.releases.notReady')}</p>
          <ul>
            {notReady.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {preview && preview.changes.length === 0 && <p>{t('studio.publisher.releases.nothingChanged', { number: latest?.number ?? preview.number - 1 })}</p>}
      {preview && preview.changes.length > 0 && (
        <>
          <p>{latest ? t('studio.publisher.releases.changesSince', { number: latest.number }) : t('studio.publisher.releases.holds')}</p>
          <ul className="release-changes">
            {preview.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
          {preview.leftOut.length > 0 && (
            <>
              <p className="hint">{t('studio.publisher.releases.unfinished')}</p>
              <ul>
                {preview.leftOut.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
          {preview.checks.length > 0 && (
            <>
              <p className="hint">{t('studio.publisher.releases.checks')}</p>
              <ul>
                {preview.checks.map((c) => (
                  <li key={c.id}>
                    <CheckLine check={c} />
                  </li>
                ))}
              </ul>
            </>
          )}
          <button className="primary" disabled={busy} onClick={() => cut(preview)}>
            {t('studio.publisher.releases.cut', { number: preview.number })}
          </button>
        </>
      )}

      <h2>{t('studio.publisher.releases.earlier')}</h2>
      {releases?.length === 0 && <p className="hint">{t('studio.publisher.releases.none')}</p>}
      <ol className="release-list" reversed>
        {releases?.map((r) => (
          <li key={r.number}>
            <p>
              <strong>{t('studio.publisher.releases.release', { number: r.number })}</strong> <code className="draft-code">{shortHash(r.hash)}</code>,{' '}
              {t('studio.publisher.releases.cutBy', { when: when.format(r.cutAt), author: r.author })}{' '}
              <button disabled={busy} onClick={() => rollBack(r)}>
                {t('studio.publisher.releases.rollBack')}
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

/** A card to check, e.g. `Water: no Source, last verified 1 Mar 2024`. */
function CheckLine({ check }: { check: ReleaseCheck }) {
  const t = useT();
  const what = check.checks.map((c) =>
    c === 'noSource'
      ? t('studio.tree.checkNoSource')
      : check.verifiedOn
        ? t('studio.publisher.releases.lastVerified', { date: formatDay(check.verifiedOn) })
        : t('studio.tree.checkNotVerified'),
  );
  return (
    <>
      <strong>{check.title}</strong>: {what.join(', ')}
    </>
  );
}
