import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  deleteItem,
  ItemChangedError,
  loadItem,
  resolveConflict,
  saveItem,
  type Item,
  type ItemContent,
  type SaveConflict,
} from '../core';
import { studio } from '../firebase';
import { useT } from './texts';

export type SaveStatus = { kind: 'saving' | 'saved' | 'error'; text: string } | null;

/**
 * Editing one item of the Draft: open it, edit a working copy, save it, delete it, and reload it after a restore.
 * A save refused because someone else saved first becomes a `conflict`, settled with `resolve`;
 * while `combining`, saving settles it with the working copy. `revision` changes whenever the working copy is replaced from the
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
  const t = useT();
  const [item, setItem] = useState<Item<C> | null>(null);
  const [content, setContent] = useState<C | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<SaveStatus>(null);
  const [revision, setRevision] = useState(0);
  const [conflict, setConflict] = useState<SaveConflict | null>(null);
  const [combining, setCombining] = useState(false);
  const latest = useRef<C | null>(null);
  const saving = useRef(false);
  latest.current = content;

  const open = useCallback(async () => {
    const loaded = await loadItem(studio, id);
    if (!accepts(loaded.content)) throw new Error(t('studio.editor.cannotOpen', { id }));
    return loaded as Item<C>;
  }, [id, accepts]); // Not on `t`: switching the Studio language must not reopen the item and drop unsaved edits.

  /** Replaces the working copy with the item as saved. */
  const show = useCallback((loaded: Item<C>) => {
    setItem(loaded);
    setContent(loaded.content);
    setDirty(false);
    setRevision((r) => r + 1);
    setConflict(null);
    setCombining(false);
  }, []);

  const reload = useCallback(async () => {
    try {
      show(await open());
    } catch (e) {
      setStatus({ kind: 'error', text: (e as Error).message });
    }
  }, [open, show]);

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

  /** A reason not to save the working copy, shown to the Author; null when it may be saved. */
  const refuse = useCallback(
    (c: C) => {
      const problem = validate?.(c) ?? null;
      if (problem) setStatus({ kind: 'error', text: problem });
      return problem;
    },
    [validate],
  );

  /** While a conflict is undecided, saving waits for the Author's choice. */
  const canSave = dirty && status?.kind !== 'saving' && (conflict === null || combining);

  const save = useCallback(async () => {
    if (!item || !content || !canSave || saving.current || refuse(content)) return;
    saving.current = true;
    setStatus({ kind: 'saving', text: t('studio.common.saving') });
    const sent = content;
    try {
      if (conflict && combining) await resolveConflict(studio, conflict, { combined: sent });
      else await saveItem(studio, id, sent, item.version);
      const saved = await open();
      setItem(saved);
      // Edits made while the save ran stay in the working copy, still unsaved.
      if (latest.current === sent) setDirty(false);
      setConflict(null);
      setCombining(false);
      setStatus({ kind: 'saved', text: t('studio.common.saved') });
      onSaved();
    } catch (e) {
      showSaveError(e);
    } finally {
      saving.current = false;
    }
  }, [item, content, canSave, refuse, id, open, onSaved, conflict, combining, t]);

  /** A refused save: someone else saved first, which opens a conflict. Anything else is an error. */
  function showSaveError(e: unknown) {
    if (e instanceof ItemChangedError) {
      setConflict(e.conflict);
      setCombining(false);
      setStatus({ kind: 'error', text: t('studio.editor.savedAfter', { author: e.conflict.theirs.author }) });
    } else {
      setStatus({ kind: 'error', text: t('studio.common.notSaved', { reason: (e as Error).message }) });
    }
  }

  /** Settles the conflict: mine saves the working copy over theirs, theirs replaces it, combine lets the Author edit first. */
  const resolve = useCallback(
    async (choice: 'mine' | 'theirs' | 'combine') => {
      if (!conflict || !content || saving.current) return;
      if (choice === 'mine' && refuse(content)) return;
      if (choice === 'combine') {
        setCombining(true);
        setStatus(null);
        return;
      }
      saving.current = true;
      setStatus({ kind: 'saving', text: choice === 'mine' ? t('studio.common.saving') : t('studio.editor.openingTheirs') });
      try {
        if (choice === 'theirs') {
          if (conflict.theirs.deleted) {
            setDirty(false);
            onDeleted();
            return;
          }
          // Their version, or whatever was saved since.
          show(await open());
          setStatus({ kind: 'saved', text: t('studio.editor.showingTheirs', { author: conflict.theirs.author }) });
        } else {
          // Edits made since the save was refused are part of mine.
          await resolveConflict(studio, { ...conflict, mine: content }, { keep: 'mine' });
          show(await open());
          setStatus({ kind: 'saved', text: t('studio.editor.savedYours') });
        }
        onSaved();
      } catch (e) {
        if (choice === 'mine') showSaveError(e);
        else setStatus({ kind: 'error', text: (e as Error).message });
      } finally {
        saving.current = false;
      }
    },
    [conflict, content, refuse, open, show, onSaved, onDeleted, t],
  );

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
      if (!window.confirm(t.confirm('confirm.restorable', { question }))) return;
      try {
        await deleteItem(studio, id);
        setDirty(false);
        onDeleted();
      } catch (e) {
        setStatus({ kind: 'error', text: (e as Error).message });
      }
    },
    [id, onDeleted, t],
  );

  const restored = useCallback(() => {
    void reload();
    onSaved();
  }, [reload, onSaved]);

  return {
    item,
    content,
    dirty,
    status,
    revision,
    conflict,
    combining,
    canSave,
    edit,
    save,
    saveOnShortcut,
    remove,
    restored,
    reload,
    resolve,
  };
}
