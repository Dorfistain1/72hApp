import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  addItem,
  cardsToCheck,
  imageItemId,
  IMAGES_ON_NO_CARD,
  moveItem,
  type CardCheck,
  type EditingMember,
  type ImageTreeNode,
  type KnowledgeBaseTree,
  type Language,
  type TextScope,
  type TranslationProgress,
  type TreeNode,
} from '../core';
import { studio } from '../firebase';
import { languageName } from './format';
import { useT, type T } from './texts';
import { UploadImage } from './UploadImage';

/** What the editor pane shows, as far as the tree marks it. */
export type Selection =
  | { kind: 'item'; id: string }
  | { kind: 'translateTexts'; scope: TextScope; language: Language }
  | { kind: 'other' };

export type ItemKind = 'folder' | 'card' | 'assistantInstructions' | 'appText' | 'image' | 'need';

/** Where the Shell is told what the Author does in the tree. */
export interface TreeActions {
  open: (type: ItemKind, id: string) => void;
  openTranslation: (scope: TextScope, language: Language) => void;
  /** A card or folder was made in the tree. */
  added: (type: ItemKind, id: string) => void;
  /** A card or folder was dragged into another folder; resolves once the tree has reloaded. */
  moved: (id: string) => Promise<void>;
  /** May the open item be moved? Asks first when it holds unsaved changes. */
  mayMove: (id: string) => boolean;
  newLanguage?: () => void;
}

/** A card or folder being made, by typing its name in the tree. */
type Creating = { kind: 'folder' | 'card'; parent: string | null };

const DRAGGED = 'application/x-72h-item';
const COLLAPSED = 'studio.tree.collapsed';

/** Which folders of the tree are closed; remembered in this browser only. New folders start open. */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const set = (id: string, closed: boolean) =>
    setCollapsed((now) => {
      if (now.has(id) === closed) return now;
      const next = new Set(now);
      if (closed) next.add(id);
      else next.delete(id);
      try {
        localStorage.setItem(COLLAPSED, JSON.stringify([...next]));
      } catch {
        // Not remembered; the tree still works.
      }
      return next;
    });
  return { isOpen: (id: string) => !collapsed.has(id), toggle: (id: string) => set(id, !collapsed.has(id)), expand: (id: string) => set(id, false) };
}

/** The Knowledge Base as a file explorer: folders open and close, cards and folders are made in place and dragged into folders. */
export function Sidebar({
  tree,
  selection,
  editing,
  actions,
}: {
  tree: KnowledgeBaseTree;
  selection: Selection;
  editing: (id: string) => EditingMember[];
  actions: TreeActions;
}) {
  const t = useT();
  const folders = useCollapsed();
  const [creating, setCreating] = useState<Creating | null>(null);
  /** Only the cards with no Source or not verified for long, every folder leading to them open. */
  const [toCheck, setToCheck] = useState(false);
  const selected = selection.kind === 'item' ? selection.id : null;

  /** New items go into the open folder, or beside the open card. */
  function startCreating(kind: Creating['kind']) {
    const parent = selected === null ? null : (placeOf(tree.cards, selected) ?? null);
    if (parent !== null) folders.expand(parent);
    folders.expand('section:cards');
    // The new item's folder may be filtered out of the tree.
    setToCheck(false);
    setCreating({ kind, parent });
  }

  async function create(name: string) {
    if (!creating) return;
    const { kind, parent } = creating;
    const id = await addItem(
      studio,
      kind === 'folder' ? { type: 'folder', name, parent } : { type: 'card', folder: parent, language: tree.languages.languages[0], title: name },
    );
    setCreating(null);
    actions.added(kind, id);
  }

  const cardNodes = toCheck ? cardsToCheck(tree.cards) : tree.cards;
  const cards = (
    <CardNodes
      nodes={cardNodes}
      parent={null}
      selected={selected}
      editing={editing}
      // Filtered, every folder stays open: opening and closing them would only change what the whole tree shows later.
      folders={toCheck ? { isOpen: () => true, toggle: () => {}, expand: () => {} } : folders}
      creating={creating}
      onCreate={create}
      onCancelCreate={() => setCreating(null)}
      actions={actions}
    />
  );

  return (
    <>
      <Section
        id="section:cards"
        title={t('studio.tree.cards')}
        folders={folders}
        dropInto={{ folder: null, actions }}
        tools={
          <>
            <button type="button" className="tree-add" onClick={() => startCreating('card')}>
              {t('studio.tree.newCard')}
            </button>
            <button type="button" className="tree-add" onClick={() => startCreating('folder')}>
              {t('studio.tree.newFolder')}
            </button>
          </>
        }
      >
        {(tree.cards.length > 0 || toCheck) && (
          <div className="tree-filter">
            <button type="button" className="tree-add" aria-pressed={toCheck} title={t('studio.tree.toCheckTitle')} onClick={() => setToCheck(!toCheck)}>
              {toCheck ? t('studio.tree.showAll') : t('studio.tree.toCheck')}
            </button>
          </div>
        )}
        {tree.cards.length === 0 && !creating && <p className="hint tree-empty">{t('studio.tree.noCards')}</p>}
        {toCheck && tree.cards.length > 0 && cardNodes.length === 0 && <p className="hint tree-empty">{t('studio.tree.nothingToCheck')}</p>}
        {cards}
      </Section>

      <Section
        id="section:images"
        title={t('studio.tree.images')}
        folders={folders}
        tools={<UploadImage className="tree-add" label={t('studio.tree.upload')} onUploaded={(imageId) => actions.added('image', imageItemId(imageId))} />}
      >
        {tree.images.length === 0 && <p className="hint tree-empty">{t('studio.tree.noImages')}</p>}
        <ImageNodes nodes={tree.imageTree} selected={selected} editing={editing} folders={folders} actions={actions} />
      </Section>

      <Section id="section:instructions" title={t('studio.tree.instructions')} folders={folders}>
        <ul>
          <li>
            <Row>
              <TreeLink
                id={tree.assistantInstructions.id}
                selected={selected}
                editors={editing(tree.assistantInstructions.id)}
                onOpen={(id) => actions.open('assistantInstructions', id)}
              >
                {t('studio.tree.instructions')}
              </TreeLink>
            </Row>
          </li>
        </ul>
      </Section>

      <Section
        id="section:texts"
        title={t('studio.tree.appTexts')}
        folders={folders}
        tools={
          actions.newLanguage && (
            <button type="button" className="tree-add" onClick={actions.newLanguage}>
              {t('studio.publisher.newLanguage')}
            </button>
          )
        }
      >
        <ul>
          <TextsFolder scope="app" name={t('studio.tree.textsOfApp')} progress={tree.translations.app} selection={selection} folders={folders} actions={actions} />
          <TextsFolder
            scope="studio"
            name={t('studio.tree.textsOfStudio')}
            progress={tree.translations.studio}
            selection={selection}
            folders={folders}
            actions={actions}
          />
        </ul>
      </Section>
    </>
  );
}

/** The topic folder `id` is in, or for a folder `id` itself; undefined when it is not in the tree. */
function placeOf(nodes: TreeNode[], id: string, parent: string | null = null): string | null | undefined {
  for (const n of nodes) {
    if (n.id === id) return n.kind === 'folder' ? n.id : parent;
    if (n.kind === 'folder') {
      const found = placeOf(n.children, id, n.id);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

type Folders = ReturnType<typeof useCollapsed>;

/** Where a dragged card or folder may be dropped: into `folder`, or directly under Knowledge Cards. */
interface DropInto {
  folder: string | null;
  actions: TreeActions;
}

/** Makes an element a drop target for cards and folders; `over` marks it while something hovers. */
function useDrop(into: DropInto | undefined) {
  const t = useT();
  const [over, setOver] = useState(false);
  if (!into) return { over: false, props: {} };
  const carries = (e: DragEvent) => e.dataTransfer.types.includes(DRAGGED);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!carries(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        if (!carries(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const dragged = JSON.parse(e.dataTransfer.getData(DRAGGED) || 'null') as Dragged | null;
        // Dropped where it already is, or onto itself: nothing to move.
        if (dragged && dragged.id !== into.folder && dragged.from !== into.folder) void move(dragged.id, into, t);
      },
    },
  };
}

/** A card or folder being dragged, and the folder it is in. */
interface Dragged {
  id: string;
  from: string | null;
}

async function move(id: string, { folder, actions }: DropInto, t: T) {
  if (!actions.mayMove(id)) return;
  try {
    await moveItem(studio, id, folder);
    await actions.moved(id);
  } catch (e) {
    window.alert(t('studio.tree.moveFailed', { reason: (e as Error).message }));
  }
}

function dragStart(dragged: Dragged) {
  return (e: DragEvent) => {
    e.dataTransfer.setData(DRAGGED, JSON.stringify(dragged));
    e.dataTransfer.effectAllowed = 'move';
  };
}

/** One of the tree's fixed sections; it opens and closes like a folder. */
function Section({
  id,
  title,
  folders,
  tools,
  dropInto,
  children,
}: {
  id: string;
  title: string;
  folders: Folders;
  tools?: ReactNode;
  dropInto?: DropInto;
  children: ReactNode;
}) {
  const t = useT();
  const open = folders.isOpen(id);
  const drop = useDrop(dropInto);
  return (
    <section className="tree-block">
      <div className={drop.over ? 'tree-section drop-target' : 'tree-section'} title={dropInto ? t('studio.tree.dropHere') : undefined} {...drop.props}>
        <h2>
          <button type="button" className="tree-section-toggle" aria-expanded={open} onClick={() => folders.toggle(id)}>
            <Twisty open={open} />
            {title}
          </button>
        </h2>
        {tools && <span className="tree-section-tools">{tools}</span>}
      </div>
      {open && children}
    </section>
  );
}

function Twisty({ open }: { open: boolean }) {
  return <span className={open ? 'tree-twisty open' : 'tree-twisty'} aria-hidden="true" />;
}

/** One line of the tree: the open-and-close arrow of a folder (or room for it), then the entry. */
function Row({ children, toggle, drop }: { children: ReactNode; toggle?: { open: boolean; label: string; onToggle: () => void }; drop?: ReturnType<typeof useDrop> }) {
  return (
    <div className={drop?.over ? 'tree-row drop-target' : 'tree-row'} {...drop?.props}>
      {toggle ? (
        <button type="button" className="tree-toggle" aria-expanded={toggle.open} aria-label={toggle.label} onClick={toggle.onToggle}>
          <Twisty open={toggle.open} />
        </button>
      ) : (
        <span className="tree-toggle" aria-hidden="true" />
      )}
      {children}
    </div>
  );
}

function CardNodes({
  nodes,
  parent,
  selected,
  editing,
  folders,
  creating,
  onCreate,
  onCancelCreate,
  actions,
}: {
  nodes: TreeNode[];
  parent: string | null;
  selected: string | null;
  editing: (id: string) => EditingMember[];
  folders: Folders;
  creating: Creating | null;
  onCreate: (name: string) => Promise<void>;
  onCancelCreate: () => void;
  actions: TreeActions;
}) {
  const shared = { selected, editing, folders, creating, onCreate, onCancelCreate, actions };
  return (
    <ul>
      {creating?.parent === parent && <NameInput kind={creating.kind} onCreate={onCreate} onCancel={onCancelCreate} />}
      {nodes.map((n) =>
        n.kind === 'folder' ? (
          <CardFolder key={n.id} node={n} parent={parent} {...shared} />
        ) : (
          <li key={n.id}>
            <Row>
              <TreeLink id={n.id} selected={selected} editors={editing(n.id)} onOpen={(id) => actions.open('card', id)} dragFrom={parent}>
                {n.title}
                <Missing languages={n.missing} />
                <Checks checks={n.checks} />
              </TreeLink>
            </Row>
          </li>
        ),
      )}
    </ul>
  );
}

function CardFolder({
  node,
  parent,
  ...shared
}: { node: Extract<TreeNode, { kind: 'folder' }> } & Omit<Parameters<typeof CardNodes>[0], 'nodes'>) {
  const { selected, editing, folders, actions } = shared;
  const open = folders.isOpen(node.id) || shared.creating?.parent === node.id;
  const drop = useDrop({ folder: node.id, actions });
  return (
    <li>
      <Row toggle={{ open, label: node.name, onToggle: () => folders.toggle(node.id) }} drop={drop}>
        <TreeLink
          id={node.id}
          selected={selected}
          editors={editing(node.id)}
          onOpen={(id) => {
            folders.expand(id);
            actions.open('folder', id);
          }}
          className="tree-card tree-folder"
          dragFrom={parent}
        >
          {node.name}
        </TreeLink>
      </Row>
      {open && <CardNodes nodes={node.children} parent={node.id} {...shared} />}
    </li>
  );
}

/** The name of a card or folder being made: Enter makes it, Escape (or leaving it empty) does not. */
function NameInput({ kind, onCreate, onCancel }: { kind: Creating['kind']; onCreate: (name: string) => Promise<void>; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const text = name.trim();
    if (!text) return onCancel();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate(text);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape') {
      onCancel();
    }
  }

  return (
    <li>
      <Row>
        <span className={kind === 'folder' ? 'tree-name-input tree-folder' : 'tree-name-input'}>
          <input
            autoFocus
            aria-label={t(kind === 'folder' ? 'studio.tree.newFolderName' : 'studio.tree.newCardTitle')}
            placeholder={t(kind === 'folder' ? 'studio.tree.newFolderName' : 'studio.tree.newCardTitle')}
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={() => !name.trim() && onCancel()}
          />
        </span>
      </Row>
      {error && <p className="error tree-empty">{error}</p>}
    </li>
  );
}

/** The Images section's folders, which follow the cards': an image is listed where the cards showing it are. */
function ImageNodes({
  nodes,
  selected,
  editing,
  folders,
  actions,
}: {
  nodes: ImageTreeNode[];
  selected: string | null;
  editing: (id: string) => EditingMember[];
  folders: Folders;
  actions: TreeActions;
}) {
  const t = useT();
  return (
    <ul>
      {nodes.map((n) => {
        if (n.kind === 'image') {
          return (
            <li key={n.id}>
              <Row>
                <TreeLink id={n.id} selected={selected} editors={editing(n.id)} onOpen={(id) => actions.open('image', id)} className="tree-card tree-image">
                  <img src={n.url} alt="" />
                  {n.name}
                </TreeLink>
              </Row>
            </li>
          );
        }
        return (
          <ToggleFolder key={n.id} id={`images:${n.id}`} name={n.id === IMAGES_ON_NO_CARD ? t('studio.tree.imagesOnNoCard') : n.name} folders={folders}>
            <ImageNodes nodes={n.children} selected={selected} editing={editing} folders={folders} actions={actions} />
          </ToggleFolder>
        );
      })}
    </ul>
  );
}

/** The App Texts of the app or of the Studio, one entry per language to translate into. */
function TextsFolder({
  scope,
  name,
  progress,
  selection,
  folders,
  actions,
}: {
  scope: TextScope;
  name: string;
  progress: TranslationProgress[];
  selection: Selection;
  folders: Folders;
  actions: TreeActions;
}) {
  const t = useT();
  return (
    <ToggleFolder id={`texts:${scope}`} name={name} folders={folders}>
      <ul>
        {progress.map((p) => (
          <li key={p.language}>
            <Row>
              <button
                type="button"
                className="tree-card"
                aria-current={selection.kind === 'translateTexts' && selection.scope === scope && selection.language === p.language ? 'page' : undefined}
                onClick={() => actions.openTranslation(scope, p.language)}
              >
                {languageName(p.language)}
                {p.missing > 0 && (
                  <span
                    className="tree-missing"
                    title={t('studio.tree.toTranslateTitle', { missing: p.missing, total: p.total, language: languageName(p.language) })}
                  >
                    {t('studio.tree.toTranslate', { count: p.missing })}
                  </span>
                )}
              </button>
            </Row>
          </li>
        ))}
      </ul>
    </ToggleFolder>
  );
}

/** A folder that only groups what is under it: clicking it opens or closes it. */
function ToggleFolder({ id, name, folders, children }: { id: string; name: string; folders: Folders; children: ReactNode }) {
  const open = folders.isOpen(id);
  return (
    <li>
      <Row toggle={{ open, label: name, onToggle: () => folders.toggle(id) }}>
        <button type="button" className="tree-card tree-folder" aria-expanded={open} onClick={() => folders.toggle(id)}>
          {name}
        </button>
      </Row>
      {open && children}
    </li>
  );
}

/** E.g. "Petr Novák is editing", "Petr Novák, Eva Malá are editing". */
export function useEditingPhrase() {
  const t = useT();
  return (editors: EditingMember[]) => t.count('studio.shell.editing', editors.length, { names: editors.map((e) => e.name).join(', ') });
}

/** After an item in the tree: the languages it is not translated into yet. */
function Missing({ languages }: { languages: Language[] }) {
  const t = useT();
  if (languages.length === 0) return null;
  const names = languages.map(languageName).join(', ');
  return (
    <span className="tree-missing" title={t('studio.shell.notTranslated', { languages: names })}>
      <span aria-hidden="true">{languages.join(' ')}</span>
      <span className="visually-hidden">{t('studio.shell.notTranslatedAfter', { languages: names })}</span>
    </span>
  );
}

/** After a card in the tree: what is left to check on it. */
function Checks({ checks }: { checks: CardCheck[] }) {
  const t = useT();
  const label = { noSource: t('studio.tree.checkNoSource'), notVerified: t('studio.tree.checkNotVerified') };
  const title = { noSource: t('studio.tree.checkNoSourceTitle'), notVerified: t('studio.tree.checkNotVerifiedTitle') };
  return checks.map((c) => (
    <span key={c} className="tree-check" title={title[c]}>
      <span aria-hidden="true">{label[c]}</span>
      <span className="visually-hidden">, {title[c]}</span>
    </span>
  ));
}

function TreeLink({
  id,
  selected,
  editors,
  onOpen,
  className = 'tree-card',
  dragFrom,
  children,
}: {
  id: string;
  selected: string | null;
  editors: EditingMember[];
  onOpen: (id: string) => void;
  className?: string;
  /** Cards and folders can be dragged into a folder: the folder they are in now. */
  dragFrom?: string | null;
  children: ReactNode;
}) {
  const phrase = useEditingPhrase();
  return (
    <button
      type="button"
      className={className}
      aria-current={id === selected ? 'page' : undefined}
      onClick={() => onOpen(id)}
      draggable={dragFrom !== undefined || undefined}
      onDragStart={dragFrom !== undefined ? dragStart({ id, from: dragFrom }) : undefined}
    >
      {children}
      {editors.length > 0 && (
        <span className="tree-editing" title={phrase(editors)}>
          <span className="visually-hidden">, {phrase(editors)}</span>
        </span>
      )}
    </button>
  );
}
