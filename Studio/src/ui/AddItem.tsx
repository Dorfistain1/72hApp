import { useState, type FormEvent } from 'react';
import { addItem, ItemExistsError, type Language, type NewItem } from '../core';
import { studio } from '../firebase';
import { FolderSelect, type FolderOption } from './FolderSelect';
import type { ItemKind } from './Shell';

type AddType = NewItem['type'];

const TYPES: { type: AddType; label: string; field: string }[] = [
  { type: 'card', label: 'Knowledge Card', field: 'Title' },
  { type: 'folder', label: 'Topic folder', field: 'Name' },
  { type: 'appText', label: 'App Text', field: 'Key' },
];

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
  const [type, setType] = useState<AddType>('card');
  const [name, setName] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = name.trim();
    if (!text) return;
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
      setError(e instanceof ItemExistsError ? `An App Text "${text}" already exists. If it was deleted, restore it from Deleted items.` : (e as Error).message);
      setBusy(false);
    }
  }

  const field = TYPES.find((t) => t.type === type)!.field;

  return (
    <form className="tree-new" onSubmit={submit}>
      <fieldset>
        <legend>Add</legend>
        {TYPES.map((t) => (
          <label key={t.type} className="tree-new-type">
            <input type="radio" name="type" value={t.type} checked={type === t.type} onChange={() => setType(t.type)} />
            {t.label}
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
        title={type === 'appText' ? 'Letters, digits, dots, hyphens and underscores, e.g. chat.placeholder' : undefined}
      />
      {type !== 'appText' && (
        <>
          <label htmlFor="new-item-folder">Put in</label>
          <FolderSelect id="new-item-folder" folders={folders} value={folder} onChange={setFolder} />
        </>
      )}
      {error && <p className="error">{error}</p>}
      <div className="tree-new-actions">
        <button type="submit" disabled={busy}>
          Create
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
