import { useCallback, useEffect, useState } from 'react';
import { deletedItems, restoreVersion, type DeletedItem } from '../core';
import { studio } from '../firebase';
import { when } from './format';

const TYPES: Record<DeletedItem['type'], string> = {
  folder: 'Topic folder',
  card: 'Knowledge Card',
  appText: 'App Text',
  assistantInstructions: 'Assistant Instructions',
  image: 'Image',
  languages: 'Languages',
};

/** Deleted items, most recently deleted first; each can be brought back. */
export function DeletedPanel({ onRestored }: { onRestored: () => void }) {
  const [items, setItems] = useState<DeletedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    deletedItems(studio)
      .then(setItems)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  async function restore(item: DeletedItem) {
    setError(null);
    try {
      await restoreVersion(studio, item.id, item.version);
      load();
      onRestored();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="deleted">
      <h1>Deleted items</h1>
      {error && <p className="error">{error}</p>}
      {items === null && !error && <p className="hint">Loading…</p>}
      {items?.length === 0 && <p className="hint">Nothing has been deleted.</p>}
      <ul>
        {items?.map((item) => (
          <li key={item.id}>
            <span className="deleted-what">
              <strong>{item.label}</strong> <span className="hint">{TYPES[item.type]}</span>
            </span>
            <span className="hint">
              Deleted by {item.deletedBy}, {when.format(item.deletedAt)}
            </span>
            <button type="button" onClick={() => restore(item)}>
              Restore
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
