import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { deleteItem, loadItem, saveItem, type Item, type ItemContent } from '../core';
import { studio } from '../firebase';

export type SaveStatus = { kind: 'saving' | 'saved' | 'error'; text: string } | null;

/**
 * Editing one item of the Draft: open it, edit a working copy, save it (refused if someone else saved since),
 * delete it, and reload it after a restore. `revision` changes whenever the working copy is replaced from the
 * Draft, so editors holding their own state (the body editor) can remount.
 */
export function useItemEditor<C extends ItemContent>({
  id,
  accepts,
  validate,
  onSaved,
  onDeleted,
  onDirtyChange,
}: {
  id: string;
  accepts: (content: ItemContent) => content is C;
  /** A reason not to save, or null. */
  validate?: (content: C) => string | null;
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [item, setItem] = useState<Item<C> | null>(null);
  const [content, setContent] = useState<C | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<SaveStatus>(null);
  const [revision, setRevision] = useState(0);
  const latest = useRef<C | null>(null);
  const saving = useRef(false);
  latest.current = content;

  const open = useCallback(async () => {
    const loaded = await loadItem(studio, id);
    if (!accepts(loaded.content)) throw new Error(`"${id}" cannot be opened here.`);
    return loaded as Item<C>;
  }, [id, accepts]);

  const reload = useCallback(async () => {
    try {
      const loaded = await open();
      setItem(loaded);
      setContent(loaded.content);
      setDirty(false);
      setRevision((r) => r + 1);
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message });
    }
  }, [open]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = useCallback((change: (c: C) => C) => {
    setContent((c) => c && change(c));
    setDirty(true);
    setStatus(null);
  }, []);

  const save = useCallback(async () => {
    if (!item || !content || !dirty || saving.current) return;
    const problem = validate?.(content);
    if (problem) {
      setStatus({ kind: 'error', text: problem });
      return;
    }
    saving.current = true;
    setStatus({ kind: 'saving', text: 'Saving…' });
    const sent = content;
    try {
      await saveItem(studio, id, sent, item.version);
      const saved = await open();
      setItem(saved);
      // Edits made while the save ran stay in the working copy, still unsaved.
      if (latest.current === sent) setDirty(false);
      setStatus({ kind: 'saved', text: 'Saved' });
      onSaved();
    } catch (e) {
      setStatus({ kind: 'error', text: `Not saved: ${(e as Error).message}` });
    } finally {
      saving.current = false;
    }
  }, [item, content, dirty, validate, id, open, onSaved]);

  const saveOnShortcut = useCallback(
    (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    },
    [save],
  );

  const remove = useCallback(
    async (question: string) => {
      if (!window.confirm(`${question} It can be restored from Deleted items.`)) return;
      try {
        await deleteItem(studio, id);
        setDirty(false);
        onDeleted();
      } catch (e) {
        setStatus({ kind: 'error', text: (e as Error).message });
      }
    },
    [id, onDeleted],
  );

  const restored = useCallback(() => {
    void reload();
    onSaved();
  }, [reload, onSaved]);

  return { item, content, dirty, status, revision, edit, save, saveOnShortcut, remove, restored, reload };
}
