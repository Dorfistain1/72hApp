import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadKnowledgeBase, signOutOfStudio, type KnowledgeBaseTree, type Member, type TreeNode } from '../core';
import { studio } from '../firebase';
import { AddItem } from './AddItem';
import { CardEditor } from './CardEditor';
import { DeletedPanel } from './DeletedPanel';
import { FolderPane } from './FolderPane';
import type { FolderOption } from './FolderSelect';
import { TeamPanel } from './TeamPanel';
import { TextsEditor } from './TextsEditor';

export type ItemKind = 'folder' | 'card' | 'assistantInstructions' | 'appText';

type Pane =
  | { kind: 'empty' }
  | { kind: 'team' }
  | { kind: 'deleted' }
  | { kind: 'item'; type: ItemKind; id: string };

/** VS Code–like shell: tree on the left, editor pane on the right. */
export function Shell({ member, onSignedOut }: { member: Member; onSignedOut: () => void }) {
  const [pane, setPane] = useState<Pane>({ kind: 'empty' });
  const [tree, setTree] = useState<KnowledgeBaseTree | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState(false);

  const reload = useCallback(() => {
    loadKnowledgeBase(studio)
      .then((t) => {
        setTree(t);
        setTreeError(null);
      })
      .catch((e: Error) => setTreeError(e.message));
  }, []);

  useEffect(reload, [reload]);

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
    if (next.kind === pane.kind && (next.kind !== 'item' || (pane.kind === 'item' && next.id === pane.id))) return;
    if (dirty && !window.confirm('This item has unsaved changes. Leave without saving?')) return;
    setDirty(false);
    setPane(next);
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
    await signOutOfStudio(studio);
    onSignedOut();
  }

  const selected = pane.kind === 'item' ? pane.id : null;
  const openItem = (type: ItemKind) => (id: string) => open({ kind: 'item', type, id });

  return (
    <div className="shell">
      <header className="topbar">
        <strong>72h Studio</strong>
        <span className="spacer" />
        {member.role === 'publisher' && (
          <button aria-current={pane.kind === 'team' ? 'page' : undefined} onClick={() => open({ kind: 'team' })}>
            Team
          </button>
        )}
        <span className="topbar-member">
          {member.name} {member.surname} ({member.role === 'publisher' ? 'Publisher' : 'Author'})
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
        {adding && <AddItem folders={folders} onAdded={added} onCancel={() => setAdding(false)} />}
        {treeError && <p className="error">{treeError}</p>}

        <div className="tree-section">
          <h2>Knowledge Cards</h2>
        </div>
        {tree && tree.cards.length === 0 && <p className="hint tree-empty">No cards yet. Use Add… to make the first one.</p>}
        {tree && <Nodes nodes={tree.cards} selected={selected} onOpen={(type, id) => open({ kind: 'item', type, id })} />}

        <div className="tree-section muted">
          <h2>Images</h2>
        </div>

        <div className="tree-section">
          <h2>Assistant Instructions</h2>
        </div>
        {tree && (
          <ul>
            <li>
              <TreeLink id={tree.assistantInstructions.id} selected={selected} onOpen={openItem('assistantInstructions')}>
                Assistant Instructions
              </TreeLink>
            </li>
          </ul>
        )}

        <div className="tree-section">
          <h2>App Texts</h2>
        </div>
        {tree && tree.appTexts.length === 0 && <p className="hint tree-empty">No App Texts yet.</p>}
        {tree && (
          <ul>
            {tree.appTexts.map((t) => (
              <li key={t.id}>
                <TreeLink id={t.id} selected={selected} onOpen={openItem('appText')}>
                  <code>{t.key}</code>
                </TreeLink>
              </li>
            ))}
          </ul>
        )}
      </nav>
      <main className="editor">
        {pane.kind === 'team' && <TeamPanel me={member} />}
        {pane.kind === 'deleted' && <DeletedPanel onRestored={reload} />}
        {pane.kind === 'item' && pane.type === 'card' && (
          <CardEditor
            key={pane.id}
            id={pane.id}
            folders={folders}
            folderName={folderName}
            onSaved={reload}
            onDeleted={deleted}
            onDirtyChange={setDirty}
          />
        )}
        {pane.kind === 'item' && pane.type === 'folder' && (
          <FolderPane key={pane.id} id={pane.id} folders={folders} folderName={folderName} onSaved={reload} onDeleted={deleted} />
        )}
        {pane.kind === 'item' && (pane.type === 'assistantInstructions' || pane.type === 'appText') && (
          <TextsEditor key={pane.id} id={pane.id} onSaved={reload} onDeleted={deleted} onDirtyChange={setDirty} />
        )}
        {pane.kind === 'empty' && <p className="hint">Select an item in the tree.</p>}
      </main>
    </div>
  );
}

function TreeLink({
  id,
  selected,
  onOpen,
  className = 'tree-card',
  children,
}: {
  id: string;
  selected: string | null;
  onOpen: (id: string) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button type="button" className={className} aria-current={id === selected ? 'page' : undefined} onClick={() => onOpen(id)}>
      {children}
    </button>
  );
}

function Nodes({
  nodes,
  selected,
  onOpen,
}: {
  nodes: TreeNode[];
  selected: string | null;
  onOpen: (type: ItemKind, id: string) => void;
}) {
  return (
    <ul>
      {nodes.map((n) =>
        n.kind === 'folder' ? (
          <li key={n.id}>
            <TreeLink id={n.id} selected={selected} onOpen={(id) => onOpen('folder', id)} className="tree-card tree-folder">
              {n.name}
            </TreeLink>
            <Nodes nodes={n.children} selected={selected} onOpen={onOpen} />
          </li>
        ) : (
          <li key={n.id}>
            <TreeLink id={n.id} selected={selected} onOpen={(id) => onOpen('card', id)}>
              {n.title}
            </TreeLink>
          </li>
        ),
      )}
    </ul>
  );
}
