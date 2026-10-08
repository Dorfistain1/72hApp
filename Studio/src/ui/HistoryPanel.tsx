import { useEffect, useState } from 'react';
import { diffVersions, itemHistory, restoreVersion, type HistoryEntry } from '../core';
import { studio } from '../firebase';
import { when } from './format';

const ACTIONS: Record<HistoryEntry['action'], string> = {
  create: 'Created',
  save: 'Saved',
  restore: 'Restored',
  delete: 'Deleted',
};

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
    if (dirty && !window.confirm(`Restoring version ${v} replaces your unsaved changes. Restore anyway?`)) return;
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
    <aside className="history" aria-label="History">
      <h2>History</h2>
      {error && <p className="error">{error}</p>}
      {entries === null && !error && <p className="hint">Loading history…</p>}
      {entries?.length === 0 && <p className="hint">Not saved yet.</p>}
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
                  {ACTIONS[entry.action]}
                  {entry.restoredFrom !== undefined && ` version ${entry.restoredFrom}`}
                </span>
                <span className="history-who">
                  {entry.author}, {when.format(entry.savedAt)}
                </span>
                <span className="history-version">Version {entry.version}</span>
              </button>
              {isOpen && (
                <div className="history-detail">
                  <Changes entry={entry} older={older} folderName={folderName} />
                  {i > 0 && (
                    <button type="button" onClick={() => restore(entry.version)}>
                      Restore version {entry.version}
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
  if (!older) return <p className="hint">First version.</p>;
  const changes = diffVersions(older.content, entry.content, folderName);
  if (changes.length === 0) return <p className="hint">No changes to the content.</p>;
  return (
    <>
      {changes.map((change) => (
        <div key={change.field} className="diff">
          <h3>{change.field}</h3>
          <div className="diff-lines">
            {change.lines.map((line, n) => (
              <div key={n} className={`diff-${line.kind}`}>
                <span className="visually-hidden">{line.kind === 'same' ? '' : `${line.kind}: `}</span>
                {line.text || ' '}
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
