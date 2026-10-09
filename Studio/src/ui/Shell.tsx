import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  addLanguage,
  imageItemId,
  loadKnowledgeBase,
  signOutOfStudio,
  startEditing,
  watchPresence,
  type EditingMember,
  type KnowledgeBaseTree,
  type Language,
  type Member,
  type Presence,
  type TreeNode,
} from '../core';
import { studio } from '../firebase';
import { AddItem } from './AddItem';
import { CardEditor } from './CardEditor';
import { DeletedPanel } from './DeletedPanel';
import { DevAppPanel, DevAppStatus, useDraftForDevApp } from './DevApp';
import { ReleasesPanel } from './ReleasesPanel';
import { FolderPane } from './FolderPane';
import { ImageEditor } from './ImageEditor';
import type { FolderOption } from './FolderSelect';
import { languageName } from './format';
import { LanguagesPanel } from './LanguagesPanel';
import { TeamPanel } from './TeamPanel';
import { TextsEditor } from './TextsEditor';
import { TranslateTexts } from './TranslateTexts';
import { UploadImage } from './UploadImage';

export type ItemKind = 'folder' | 'card' | 'assistantInstructions' | 'appText' | 'image';

type Pane =
  | { kind: 'empty' }
  | { kind: 'team' }
  | { kind: 'deleted' }
  | { kind: 'devApp' }
  | { kind: 'releases' }
  | { kind: 'languages' }
  | { kind: 'translateTexts'; language: Language }
  | { kind: 'item'; type: ItemKind; id: string };

/** VS Code–like shell: tree on the left, editor pane on the right. */
export function Shell({ member, onSignedOut }: { member: Member; onSignedOut: () => void }) {
  const [pane, setPane] = useState<Pane>({ kind: 'empty' });
  const [tree, setTree] = useState<KnowledgeBaseTree | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState(false);
  const [presence, setPresence] = useState<Presence>(new Map());
  /** Counts loads of the Draft; each may follow a change, which the dev app should get. */
  const [changes, setChanges] = useState(0);
  const draftForDevApp = useDraftForDevApp(changes);
  /** Presence writes in order: an item is announced only once the previous one has been closed. */
  const presenceDone = useRef<Promise<unknown>>(Promise.resolve());
  /** Closes the open item for the team. */
  const leaveItem = useRef<(() => Promise<void>) | null>(null);

  const reload = useCallback(
    () =>
      loadKnowledgeBase(studio)
        .then((t) => {
          setTree(t);
          setTreeError(null);
          setChanges((n) => n + 1);
        })
        .catch((e: Error) => setTreeError(e.message)),
    [],
  );

  useEffect(() => void reload(), [reload]);

  useEffect(() => watchPresence(studio, setPresence), []);

  // The team sees which item is open here, until it is closed.
  const openId = pane.kind === 'item' ? pane.id : null;
  useEffect(() => {
    if (openId === null) return;
    const started = presenceDone.current.then(() => startEditing(studio, openId));
    const leave = () => started.then((stop) => stop()).catch(() => {});
    presenceDone.current = started.catch(() => {});
    leaveItem.current = leave;
    return () => {
      if (leaveItem.current === leave) leaveItem.current = null;
      presenceDone.current = leave();
    };
  }, [openId]);

  /** Every topic folder with its path, in tree order. */
  const folders = useMemo(() => {
    const out: FolderOption[] = [];
    const walk = (nodes: TreeNode[], above: string[], ancestors: string[]) =>
      nodes.forEach((n) => {
        if (n.kind !== 'folder') return;
        const path = [...above, n.name];
        out.push({ id: n.id, name: n.name, path: path.join(' / '), ancestors });
        walk(n.children, path, [...ancestors, n.id]);
      });
    walk(tree?.cards ?? [], [], []);
    return out;
  }, [tree]);
  const folderName = useCallback((id: string) => folders.find((f) => f.id === id)?.name, [folders]);

  function open(next: Pane) {
    if (sameView(next, pane)) return;
    if (dirty && !window.confirm('This item has unsaved changes. Leave without saving?')) return;
    setDirty(false);
    setPane(next);
  }

  /** A Publisher adds a language from the App Texts section; it opens for translating. */
  async function newLanguage() {
    const code = window.prompt('Code of the new language, e.g. uk for Ukrainian, de for German:');
    if (!code?.trim()) return;
    try {
      const language = await addLanguage(studio, code);
      await reload();
      open({ kind: 'translateTexts', language });
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  function added(type: ItemKind, id: string) {
    setAdding(false);
    reload();
    open({ kind: 'item', type, id });
  }

  /** After a deletion the item's pane closes. */
  function deleted() {
    setDirty(false);
    setPane({ kind: 'empty' });
    reload();
  }

  async function signOut() {
    if (dirty && !window.confirm('This item has unsaved changes. Sign out without saving?')) return;
    await leaveItem.current?.();
    await signOutOfStudio(studio);
    onSignedOut();
  }

  const selected = openId;
  const openItem = (type: ItemKind) => (id: string) => open({ kind: 'item', type, id });
  const editing = (id: string) => presence.get(id) ?? [];

  return (
    <div className="shell">
      <header className="topbar">
        <strong>72h Studio</strong>
        <span className="spacer" />
        <button aria-current={pane.kind === 'devApp' ? 'page' : undefined} onClick={() => open({ kind: 'devApp' })}>
          <DevAppStatus draft={draftForDevApp} />
        </button>
        <button aria-current={pane.kind === 'languages' ? 'page' : undefined} onClick={() => open({ kind: 'languages' })}>
          Languages
        </button>
        {member.role === 'publisher' && (
          <button aria-current={pane.kind === 'releases' ? 'page' : undefined} onClick={() => open({ kind: 'releases' })}>
            Releases
          </button>
        )}
        {member.role === 'publisher' && (
          <button aria-current={pane.kind === 'team' ? 'page' : undefined} onClick={() => open({ kind: 'team' })}>
            Team
          </button>
        )}
        <span className="topbar-member">
          {member.name} ({member.role === 'publisher' ? 'Publisher' : 'Author'})
        </span>
        <button onClick={signOut}>Sign out</button>
      </header>
      <nav className="tree" aria-label="Knowledge Base">
        <div className="tree-toolbar">
          <button type="button" className="tree-add" onClick={() => setAdding(!adding)} aria-expanded={adding}>
            Add…
          </button>
          <button
            type="button"
            className="tree-add"
            aria-current={pane.kind === 'deleted' ? 'page' : undefined}
            onClick={() => open({ kind: 'deleted' })}
          >
            Deleted items
          </button>
        </div>
        {adding && tree && (
          <AddItem language={tree.languages.languages[0]} folders={folders} onAdded={added} onCancel={() => setAdding(false)} />
        )}
        {treeError && <p className="error">{treeError}</p>}

        <div className="tree-section">
          <h2>Knowledge Cards</h2>
        </div>
        {tree && tree.cards.length === 0 && <p className="hint tree-empty">No cards yet. Use Add… to make the first one.</p>}
        {tree && (
          <Nodes nodes={tree.cards} selected={selected} editing={editing} onOpen={(type, id) => open({ kind: 'item', type, id })} />
        )}

        <div className="tree-section">
          <h2>Images</h2>
          <UploadImage className="tree-add" label="Upload…" onUploaded={(imageId) => added('image', imageItemId(imageId))} />
        </div>
        {tree && tree.images.length === 0 && <p className="hint tree-empty">No images yet.</p>}
        {tree && (
          <ul>
            {tree.images.map((i) => (
              <li key={i.id}>
                <TreeLink id={i.id} selected={selected} editors={editing(i.id)} onOpen={openItem('image')} className="tree-card tree-image">
                  <img src={i.url} alt="" />
                  {i.name}
                </TreeLink>
              </li>
            ))}
          </ul>
        )}

        <div className="tree-section">
          <h2>Assistant Instructions</h2>
        </div>
        {tree && (
          <ul>
            <li>
              <TreeLink
                id={tree.assistantInstructions.id}
                selected={selected}
                editors={editing(tree.assistantInstructions.id)}
                onOpen={openItem('assistantInstructions')}
              >
                Assistant Instructions
              </TreeLink>
            </li>
          </ul>
        )}

        <div className="tree-section">
          <h2>App Texts</h2>
          {member.role === 'publisher' && (
            <button type="button" className="tree-add" onClick={() => void newLanguage()}>
              New language…
            </button>
          )}
        </div>
        {tree && (
          <ul>
            {tree.translations.map((t) => (
              <li key={t.language}>
                <button
                  type="button"
                  className="tree-card"
                  aria-current={pane.kind === 'translateTexts' && pane.language === t.language ? 'page' : undefined}
                  onClick={() => open({ kind: 'translateTexts', language: t.language })}
                >
                  {languageName(t.language)}
                  {t.missing > 0 && (
                    <span className="tree-missing" title={`${t.missing} of ${t.total} App Texts not in ${languageName(t.language)} yet`}>
                      {t.missing} to translate
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </nav>
      <main className="editor">
        {openId !== null && <EditingNotice editors={editing(openId)} />}
        {pane.kind === 'team' && <TeamPanel me={member} />}
        {pane.kind === 'deleted' && <DeletedPanel onRestored={reload} />}
        {pane.kind === 'devApp' && <DevAppPanel draft={draftForDevApp} />}
        {pane.kind === 'releases' && <ReleasesPanel changes={changes} onRolledBack={reload} />}
        {pane.kind === 'languages' && (
          <LanguagesPanel settings={tree?.languages ?? null} isPublisher={member.role === 'publisher'} onChanged={reload} />
        )}
        {pane.kind === 'translateTexts' && tree && (
          <TranslateTexts key={pane.language} into={pane.language} settings={tree.languages} onSaved={reload} onDirtyChange={setDirty} />
        )}
        {pane.kind === 'item' && pane.type === 'card' && tree && (
          <CardEditor
            key={pane.id}
            id={pane.id}
            languages={tree.languages}
            folders={folders}
            folderName={folderName}
            images={tree.images}
            onSaved={reload}
            onDeleted={deleted}
            onDirtyChange={setDirty}
            onImagesChanged={reload}
          />
        )}
        {pane.kind === 'item' && pane.type === 'image' && tree && (
          <ImageEditor
            key={pane.id}
            id={pane.id}
            languages={tree.languages}
            onSaved={reload}
            onDeleted={deleted}
            onDirtyChange={setDirty}
            onOpenCard={(id) => open({ kind: 'item', type: 'card', id })}
          />
        )}
        {pane.kind === 'item' && pane.type === 'folder' && (
          <FolderPane key={pane.id} id={pane.id} folders={folders} folderName={folderName} onSaved={reload} onDeleted={deleted} />
        )}
        {pane.kind === 'item' && (pane.type === 'assistantInstructions' || pane.type === 'appText') && tree && (
          <TextsEditor key={pane.id} id={pane.id} languages={tree.languages} onSaved={reload} onDeleted={deleted} onDirtyChange={setDirty} />
        )}
        {pane.kind === 'empty' && <p className="hint">Select an item in the tree.</p>}
      </main>
    </div>
  );
}

/** Whether two views of the editor pane show the same thing. */
function sameView(a: Pane, b: Pane): boolean {
  if (a.kind === 'item' && b.kind === 'item') return a.id === b.id;
  if (a.kind === 'translateTexts' && b.kind === 'translateTexts') return a.language === b.language;
  return a.kind === b.kind;
}

/** E.g. "Petr Novák is editing", "Petr Novák, Eva Malá are editing". */
function editingPhrase(editors: EditingMember[]): string {
  return `${editors.map((e) => e.name).join(', ')} ${editors.length === 1 ? 'is' : 'are'} editing`;
}

/** Who else has the open item open, so two Authors do not edit the same thing unknowingly. */
function EditingNotice({ editors }: { editors: EditingMember[] }) {
  if (editors.length === 0) return null;
  return (
    <p className="editing-notice" role="status">
      {editingPhrase(editors)} this too.
    </p>
  );
}

/** After an item in the tree: the languages it is not translated into yet. */
function Missing({ languages }: { languages: Language[] }) {
  if (languages.length === 0) return null;
  const names = languages.map(languageName).join(', ');
  return (
    <span className="tree-missing" title={`Not translated into ${names} yet`}>
      <span aria-hidden="true">{languages.join(' ')}</span>
      <span className="visually-hidden">, not translated into {names} yet</span>
    </span>
  );
}

function TreeLink({
  id,
  selected,
  editors,
  onOpen,
  className = 'tree-card',
  children,
}: {
  id: string;
  selected: string | null;
  editors: EditingMember[];
  onOpen: (id: string) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button type="button" className={className} aria-current={id === selected ? 'page' : undefined} onClick={() => onOpen(id)}>
      {children}
      {editors.length > 0 && (
        <span className="tree-editing" title={editingPhrase(editors)}>
          <span className="visually-hidden">, {editingPhrase(editors)}</span>
        </span>
      )}
    </button>
  );
}

function Nodes({
  nodes,
  selected,
  editing,
  onOpen,
}: {
  nodes: TreeNode[];
  selected: string | null;
  editing: (id: string) => EditingMember[];
  onOpen: (type: ItemKind, id: string) => void;
}) {
  return (
    <ul>
      {nodes.map((n) =>
        n.kind === 'folder' ? (
          <li key={n.id}>
            <TreeLink
              id={n.id}
              selected={selected}
              editors={editing(n.id)}
              onOpen={(id) => onOpen('folder', id)}
              className="tree-card tree-folder"
            >
              {n.name}
            </TreeLink>
            <Nodes nodes={n.children} selected={selected} editing={editing} onOpen={onOpen} />
          </li>
        ) : (
          <li key={n.id}>
            <TreeLink id={n.id} selected={selected} editors={editing(n.id)} onOpen={(id) => onOpen('card', id)}>
              {n.title}
              <Missing languages={n.missing} />
            </TreeLink>
          </li>
        ),
      )}
    </ul>
  );
}
