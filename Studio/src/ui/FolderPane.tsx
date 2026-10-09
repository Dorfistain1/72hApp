import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { deleteItem, loadItem, moveItem, renameFolder, type FolderContent, type Item } from '../core';
import { studio } from '../firebase';
import { FolderSelect, type FolderOption } from './FolderSelect';
import { HistoryPanel } from './HistoryPanel';
import { useT } from './texts';

/** A topic folder: rename it, move it, delete it once empty. */
export function FolderPane({
  id,
  folders,
  folderName,
  onSaved,
  onDeleted,
}: {
  id: string;
  folders: FolderOption[];
  folderName: (id: string) => string | undefined;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const t = useT();
  const [item, setItem] = useState<Item<FolderContent> | null>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState<{ kind: 'saved' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    const loaded = await loadItem(studio, id);
    if (loaded.content.type !== 'folder') throw new Error(`"${id}" is not a topic folder.`);
    setItem(loaded as Item<FolderContent>);
    setName(loaded.content.name);
  }, [id]);

  useEffect(() => {
    load().catch((e: Error) => setStatus({ kind: 'error', text: e.message }));
  }, [load]);

  async function run(action: () => Promise<void>, done: string) {
    setStatus(null);
    try {
      await action();
      await load();
      setStatus({ kind: 'saved', text: done });
      onSaved();
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message });
      // Shows what someone else saved, if that is why it failed.
      void load().catch(() => {});
    }
  }

  function rename(e: FormEvent) {
    e.preventDefault();
    const next = name.trim();
    if (next && next !== item?.content.name) void run(() => renameFolder(studio, id, next), t('studio.folder.renamed'));
  }

  async function remove() {
    if (!item || !window.confirm(t.confirm('confirm.restorable', { question: t.confirm('confirm.deleteFolder', { name: item.content.name }) }))) return;
    setStatus(null);
    try {
      await deleteItem(studio, id);
      onDeleted();
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message });
    }
  }

  if (!item) return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">{t('studio.folder.opening')}</p>;

  return (
    <div className="card-editor">
      <div className="card-column">
        <section className="card-sheet item-sheet">
          <p className="card-place">{t('studio.folder.place')}</p>
          <form className="item-row" onSubmit={rename}>
            <label htmlFor="folder-name">{t('studio.folder.name')}</label>
            <input id="folder-name" value={name} onChange={(e) => setName(e.target.value)} required />
            <button type="submit" disabled={name.trim() === '' || name.trim() === item.content.name}>
              {t('studio.folder.rename')}
            </button>
          </form>
          <div className="item-row">
            <label htmlFor="folder-parent">{t('studio.folder.inside')}</label>
            <FolderSelect
              id="folder-parent"
              folders={folders}
              value={item.content.parent}
              exclude={id}
              onChange={(parent) => void run(() => moveItem(studio, id, parent), t('studio.folder.moved'))}
            />
          </div>
          <div className="item-row">
            <button type="button" className="danger" onClick={remove}>
              {t('studio.folder.delete')}
            </button>
            <span className="hint">{t('studio.folder.deleteHint')}</span>
          </div>
          <p className={`save-status ${status?.kind ?? ''}`} role="status">
            {status?.text}
          </p>
        </section>
      </div>
      <HistoryPanel
        id={id}
        version={item.version}
        folderName={folderName}
        dirty={name.trim() !== item.content.name}
        onRestored={() => {
          load().catch((e: Error) => setStatus({ kind: 'error', text: e.message }));
          onSaved();
        }}
      />
    </div>
  );
}
