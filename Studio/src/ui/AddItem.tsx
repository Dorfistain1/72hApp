import { useState, type FormEvent } from 'react';
import { addItem, ItemExistsError, STUDIO_TEXT_PREFIX, type Language, type NewItem } from '../core';
import { studio } from '../firebase';
import { FolderSelect, type FolderOption } from './FolderSelect';
import type { ItemKind } from './Shell';
import { useT } from './texts';

type AddType = NewItem['type'];

const TYPES = [
  { type: 'card', label: 'studio.add.card', field: 'studio.add.title' },
  { type: 'folder', label: 'studio.add.folder', field: 'studio.add.name' },
  { type: 'appText', label: 'studio.add.appText', field: 'studio.add.key' },
] as const satisfies { type: AddType; label: string; field: string }[];

/** The Add action: choose a type, name the item; it lands in its own section. A new card is written in `language`. */
export function AddItem({
  language,
  folders,
  onAdded,
  onCancel,
}: {
  language: Language;
  folders: FolderOption[];
  onAdded: (type: ItemKind, id: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [type, setType] = useState<AddType>('card');
  const [name, setName] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = name.trim();
    if (!text) return;
    // Such a key would be one of the Studio's own texts, which never reach the phone.
    if (type === 'appText' && text.startsWith(STUDIO_TEXT_PREFIX)) {
      setError(t('studio.add.studioKey', { prefix: STUDIO_TEXT_PREFIX }));
      return;
    }
    const item: NewItem =
      type === 'card'
        ? { type, folder, language, title: text }
        : type === 'folder'
          ? { type, name: text, parent: folder }
          : { type, key: text };
    setBusy(true);
    setError(null);
    try {
      onAdded(type, await addItem(studio, item));
    } catch (e) {
      setError(e instanceof ItemExistsError ? t('studio.add.exists', { key: text }) : (e as Error).message);
      setBusy(false);
    }
  }

  const field = t(TYPES.find((each) => each.type === type)!.field);

  return (
    <form className="tree-new" onSubmit={submit}>
      <fieldset>
        <legend>{t('studio.add.legend')}</legend>
        {TYPES.map((each) => (
          <label key={each.type} className="tree-new-type">
            <input type="radio" name="type" value={each.type} checked={type === each.type} onChange={() => setType(each.type)} />
            {t(each.label)}
          </label>
        ))}
      </fieldset>
      <label htmlFor="new-item-name">{field}</label>
      <input
        id="new-item-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus
        required
        pattern={type === 'appText' ? '[A-Za-z0-9_.\\-]+' : undefined}
        title={type === 'appText' ? t('studio.add.keyPattern') : undefined}
      />
      {type !== 'appText' && (
        <>
          <label htmlFor="new-item-folder">{t('studio.add.putIn')}</label>
          <FolderSelect id="new-item-folder" folders={folders} value={folder} onChange={setFolder} />
        </>
      )}
      {error && <p className="error">{error}</p>}
      <div className="tree-new-actions">
        <button type="submit" disabled={busy}>
          {t('studio.add.create')}
        </button>
        <button type="button" onClick={onCancel}>
          {t('studio.common.cancel')}
        </button>
      </div>
    </form>
  );
}
