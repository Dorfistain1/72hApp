import { useCallback, useEffect, useState } from 'react';
import { deletedItems, restoreVersion, type DeletedItem } from '../core';
import { studio } from '../firebase';
import { when } from './format';
import { useStudioTexts, useT } from './texts';

const TYPES = {
  folder: 'studio.add.folder',
  card: 'studio.add.card',
  appText: 'studio.add.appText',
  assistantInstructions: 'studio.tree.instructions',
  image: 'studio.deleted.image',
  need: 'studio.deleted.need',
  languages: 'studio.topbar.languages',
} as const satisfies Record<DeletedItem['type'], string>;

/** Deleted items, most recently deleted first; each can be brought back. */
export function DeletedPanel({ onRestored }: { onRestored: () => void }) {
  const t = useT();
  const { language } = useStudioTexts();
  const [items, setItems] = useState<DeletedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    deletedItems(studio, language)
      .then(setItems)
      .catch((e: Error) => setError(e.message));
  }, [language]);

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
      <h1>{t('studio.tree.deleted')}</h1>
      {error && <p className="error">{error}</p>}
      {items === null && !error && <p className="hint">{t('studio.common.loading')}</p>}
      {items?.length === 0 && <p className="hint">{t('studio.deleted.none')}</p>}
      <ul>
        {items?.map((item) => (
          <li key={item.id}>
            <span className="deleted-what">
              <strong>{item.label}</strong> <span className="hint">{t(TYPES[item.type])}</span>
            </span>
            <span className="hint">
              {t('studio.deleted.by', { name: item.deletedBy, when: when.format(item.deletedAt) })}
            </span>
            <button type="button" onClick={() => restore(item)}>
              {t('studio.deleted.restore')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
