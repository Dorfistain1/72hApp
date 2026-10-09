import { useEffect, useState } from 'react';
import { diffVersions, itemHistory, restoreVersion, type HistoryEntry } from '../core';
import { studio } from '../firebase';
import { DiffView } from './DiffView';
import { when } from './format';
import { useT } from './texts';

const ACTIONS = {
  create: 'studio.history.created',
  save: 'studio.history.saved',
  restore: 'studio.history.restored',
  delete: 'studio.history.deleted',
} as const satisfies Record<HistoryEntry['action'], string>;

/**
 * Every save of an item, newest first. Opening a version shows what it changed;
 * an older version can be restored. `version` is the item's current version: the list reloads when it moves.
 * `dirty`: the editor holds unsaved changes, which a restore would replace.
 */
export function HistoryPanel({
  id,
  version,
  folderName,
  dirty = false,
  onRestored,
}: {
  id: string;
  version: number;
  folderName: (id: string) => string | undefined;
  dirty?: boolean;
  onRestored: () => void;
}) {
  const t = useT();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    itemHistory(studio, id)
      .then((h) => current && setEntries(h))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [id, version]);

  async function restore(v: number) {
    if (dirty && !window.confirm(t.confirm('confirm.restoreVersion', { version: v }))) return;
    setError(null);
    try {
      await restoreVersion(studio, id, v);
      setOpen(null);
      onRestored();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <aside className="history" aria-label={t('studio.history.title')}>
      <h2>{t('studio.history.title')}</h2>
      {error && <p className="error">{error}</p>}
      {entries === null && !error && <p className="hint">{t('studio.history.loading')}</p>}
      {entries?.length === 0 && <p className="hint">{t('studio.history.notSaved')}</p>}
      <ol>
        {entries?.map((entry, i) => {
          const older = entries[i + 1];
          const isOpen = open === entry.version;
          return (
            <li key={entry.version} className={isOpen ? 'open' : undefined}>
              <button
                type="button"
                className="history-entry"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : entry.version)}
              >
                <span className="history-what">
                  {entry.restoredFrom !== undefined
                    ? t('studio.history.restoredVersion', { version: entry.restoredFrom })
                    : t(ACTIONS[entry.action])}
                </span>
                <span className="history-who">
                  {entry.author}, {when.format(entry.savedAt)}
                </span>
                <span className="history-version">{t('studio.history.version', { version: entry.version })}</span>
              </button>
              {isOpen && (
                <div className="history-detail">
                  <Changes entry={entry} older={older} folderName={folderName} />
                  {i > 0 && (
                    <button type="button" onClick={() => restore(entry.version)}>
                      {t('studio.history.restore', { version: entry.version })}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

function Changes({
  entry,
  older,
  folderName,
}: {
  entry: HistoryEntry;
  older: HistoryEntry | undefined;
  folderName: (id: string) => string | undefined;
}) {
  const t = useT();
  if (!older) return <p className="hint">{t('studio.history.first')}</p>;
  const changes = diffVersions(older.content, entry.content, folderName);
  if (changes.length === 0) return <p className="hint">{t('studio.history.noChanges')}</p>;
  return <DiffView changes={changes} />;
}
