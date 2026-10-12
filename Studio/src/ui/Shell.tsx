import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addLanguage,
  allLanguages,
  loadKnowledgeBase,
  signOutOfStudio,
  startEditing,
  watchNewFeedback,
  watchPresence,
  type EditingMember,
  type KnowledgeBaseTree,
  type Language,
  type Member,
  type Presence,
  type TextScope,
  type TreeNode,
} from '../core';
import { studio } from '../firebase';
import { CardEditor } from './CardEditor';
import { DeletedPanel } from './DeletedPanel';
import { FeedbackButton, FeedbackPanel } from './Feedback';
import { DevAppPanel, DevAppStatus, useDraftForDevApp } from './DevApp';
import { ReleasesPanel } from './ReleasesPanel';
import { FolderPane } from './FolderPane';
import { HelpPanel } from './manual/HelpPanel';
import { ImageEditor } from './ImageEditor';
import type { FolderOption } from './FolderSelect';
import { languageName } from './format';
import { LanguagesPanel } from './LanguagesPanel';
import { NeedEditor, NeedsPanel } from './NeedsPanel';
import { Sidebar, useEditingPhrase, type ItemKind, type Selection } from './Sidebar';
import { TeamPanel } from './TeamPanel';
import { TestRunPanel } from './TestRunPanel';
import { cardOptions, PersonasPanel, TestSetPanel, TestsPanel } from './TestsPanel';
import { useStudioTexts } from './texts';
import { TextsEditor } from './TextsEditor';
import { TranslateTexts } from './TranslateTexts';

export type { ItemKind };

type Pane =
  | { kind: 'empty' }
  | { kind: 'team' }
  | { kind: 'deleted' }
  | { kind: 'devApp' }
  | { kind: 'releases' }
  | { kind: 'languages' }
  | { kind: 'needs' }
  | { kind: 'tests' }
  | { kind: 'testSet'; id: string }
  | { kind: 'testRun'; id: string }
  | { kind: 'personas' }
  | { kind: 'feedback' }
  | { kind: 'help' }
  | { kind: 'translateTexts'; scope: TextScope; language: Language }
  | { kind: 'item'; type: ItemKind; id: string };

/** VS Code–like shell: tree on the left, editor pane on the right. */
export function Shell({ member, onSignedOut }: { member: Member; onSignedOut: () => void }) {
  const { t, language: studioLanguage, setLanguage: setStudioLanguage, setTexts } = useStudioTexts();
  const [pane, setPane] = useState<Pane>({ kind: 'empty' });
  /** Changes when the open item must be reopened, e.g. after it was dragged into another folder. */
  const [paneRevision, setPaneRevision] = useState(0);
  const [tree, setTree] = useState<KnowledgeBaseTree | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  /** On a phone the tree is a drawer over the editor. */
  const [treeOpen, setTreeOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);

  // On a phone the places scroll sideways: keep the open one in sight.
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pane.kind]);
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
      loadKnowledgeBase(studio, studioLanguage)
        .then((loaded) => {
          setTree(loaded);
          setTexts(loaded.studioTexts);
          setTreeError(null);
          setChanges((n) => n + 1);
        })
        .catch((e: Error) => setTreeError(e.message)),
    [setTexts, studioLanguage],
  );

  useEffect(() => void reload(), [reload]);

  useEffect(() => watchPresence(studio, setPresence), []);

  /** Publishers: how much Feedback is still new. */
  const [newFeedback, setNewFeedback] = useState(0);
  const isPublisher = member.role === 'publisher';
  useEffect(() => (isPublisher ? watchNewFeedback(studio, setNewFeedback) : undefined), [isPublisher]);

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
  const cards = useMemo(() => cardOptions(tree?.cards ?? []), [tree]);
  const folderName = useCallback((id: string) => folders.find((f) => f.id === id)?.name, [folders]);

  function open(next: Pane) {
    if (sameView(next, pane)) return;
    if (dirty && !window.confirm(t.confirm('confirm.leaveUnsaved'))) return;
    setDirty(false);
    setPane(next);
    setTreeOpen(false);
  }

  /** A Publisher adds a language from the App Texts section; it opens for translating the app. */
  async function newLanguage() {
    const code = window.prompt(t('studio.publisher.newLanguagePrompt'));
    if (!code?.trim()) return;
    try {
      const language = await addLanguage(studio, code);
      await reload();
      open({ kind: 'translateTexts', scope: 'app', language });
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  function added(type: ItemKind, id: string) {
    reload();
    open({ kind: 'item', type, id });
  }

  /** Moving the open item saves it anew; unsaved changes would then only conflict with the move. */
  function mayMove(id: string) {
    return id !== openId || !dirty || window.confirm(t.confirm('confirm.leaveUnsaved'));
  }

  async function moved(id: string) {
    if (id === openId) {
      setDirty(false);
      setPaneRevision((r) => r + 1);
    }
    await reload();
  }

  /** After a deletion the item's pane closes. */
  function deleted() {
    setDirty(false);
    setPane({ kind: 'empty' });
    reload();
  }

  async function signOut() {
    if (dirty && !window.confirm(t.confirm('confirm.signOutUnsaved'))) return;
    await leaveItem.current?.();
    await signOutOfStudio(studio);
    onSignedOut();
  }

  const editing = (id: string) => presence.get(id) ?? [];
  const selection: Selection =
    pane.kind === 'item'
      ? { kind: 'item', id: pane.id }
      : pane.kind === 'translateTexts'
        ? { kind: 'translateTexts', scope: pane.scope, language: pane.language }
        : { kind: 'other' };
  const studioLanguages = allLanguages(tree?.languages.languages ?? [], ['en', studioLanguage]);
  const paneKey = `${pane.kind === 'item' ? pane.id : ''}-${paneRevision}`;

  return (
    <div className="shell">
      <header className="topbar">
        <button
          type="button"
          className="topbar-tree-toggle"
          aria-expanded={treeOpen}
          aria-controls="studio-tree"
          onClick={() => setTreeOpen(!treeOpen)}
        >
          <span className="burger" aria-hidden="true" />
          <span className="visually-hidden">{t('studio.topbar.tree')}</span>
        </button>
        <span className="topbar-brand">
          <img src="/icon-32.png" alt="" width={24} height={24} />
          {t('studio.common.name')}
        </span>
        <nav className="topbar-nav" ref={nav} aria-label={t('studio.topbar.nav')}>
          <button aria-current={pane.kind === 'devApp' ? 'page' : undefined} onClick={() => open({ kind: 'devApp' })}>
            <DevAppStatus draft={draftForDevApp} />
          </button>
          <button aria-current={pane.kind === 'languages' ? 'page' : undefined} onClick={() => open({ kind: 'languages' })}>
            {t('studio.topbar.languages')}
          </button>
          <button
            aria-current={pane.kind === 'needs' || (pane.kind === 'item' && pane.type === 'need') ? 'page' : undefined}
            onClick={() => open({ kind: 'needs' })}
          >
            {t('studio.topbar.needs')}
          </button>
          <button
            aria-current={pane.kind === 'tests' || pane.kind === 'testSet' || pane.kind === 'testRun' || pane.kind === 'personas'
                ? 'page'
                : undefined}
            onClick={() => open({ kind: 'tests' })}
          >
            {t('studio.topbar.tests')}
          </button>
          {member.role === 'publisher' && (
            <button aria-current={pane.kind === 'releases' ? 'page' : undefined} onClick={() => open({ kind: 'releases' })}>
              {t('studio.publisher.topbar.releases')}
            </button>
          )}
          {member.role === 'publisher' && (
            <button aria-current={pane.kind === 'team' ? 'page' : undefined} onClick={() => open({ kind: 'team' })}>
              {t('studio.publisher.topbar.team')}
            </button>
          )}
          {member.role === 'publisher' && (
            <button aria-current={pane.kind === 'feedback' ? 'page' : undefined} onClick={() => open({ kind: 'feedback' })}>
              {t('studio.publisher.topbar.feedback')}
              {newFeedback > 0 && <span className="count-badge">{newFeedback}</span>}
            </button>
          )}
          <button aria-current={pane.kind === 'help' ? 'page' : undefined} onClick={() => open({ kind: 'help' })}>
            {t('studio.topbar.help')}
          </button>
        </nav>
        <FeedbackButton page={pageName(pane)} />
        <AccountMenu
          member={member}
          studioLanguage={studioLanguage}
          studioLanguages={studioLanguages}
          onStudioLanguage={setStudioLanguage}
          onSignOut={signOut}
        />
      </header>
      {treeOpen && <div className="tree-scrim" aria-hidden="true" onClick={() => setTreeOpen(false)} />}
      <nav id="studio-tree" className={treeOpen ? 'tree open' : 'tree'} aria-label={t('studio.tree.label')}>
        <div className="tree-drawer-head">
          <strong>{t('studio.topbar.tree')}</strong>
          <button type="button" onClick={() => setTreeOpen(false)}>
            {t('studio.topbar.closeTree')}
          </button>
        </div>
        {treeError && <p className="error">{treeError}</p>}
        {tree && (
          <Sidebar
            tree={tree}
            selection={selection}
            editing={editing}
            actions={{
              open: (type, id) => open({ kind: 'item', type, id }),
              openTranslation: (scope, language) => open({ kind: 'translateTexts', scope, language }),
              added,
              moved,
              mayMove,
              newLanguage: member.role === 'publisher' ? () => void newLanguage() : undefined,
            }}
          />
        )}
        <div className="tree-toolbar">
          <button
            type="button"
            className="tree-add"
            aria-current={pane.kind === 'deleted' ? 'page' : undefined}
            onClick={() => open({ kind: 'deleted' })}
          >
            {t('studio.tree.deleted')}
          </button>
        </div>
      </nav>
      <main className="editor">
        {openId !== null && <EditingNotice editors={editing(openId)} />}
        {pane.kind === 'team' && <TeamPanel me={member} />}
        {pane.kind === 'feedback' && <FeedbackPanel />}
        {pane.kind === 'help' && <HelpPanel language={studioLanguage} isPublisher={isPublisher} />}
        {pane.kind === 'deleted' && <DeletedPanel onRestored={reload} />}
        {pane.kind === 'devApp' && <DevAppPanel draft={draftForDevApp} />}
        {pane.kind === 'releases' && <ReleasesPanel changes={changes} onRolledBack={reload} />}
        {pane.kind === 'languages' && (
          <LanguagesPanel settings={tree?.languages ?? null} isPublisher={member.role === 'publisher'} onChanged={reload} />
        )}
        {pane.kind === 'needs' && tree && (
          <NeedsPanel
            needs={tree.needs}
            languages={tree.languages}
            onOpen={(id) => open({ kind: 'item', type: 'need', id })}
            onAdded={(id) => added('need', id)}
          />
        )}
        {pane.kind === 'item' && pane.type === 'need' && tree && (
          <NeedEditor
            key={paneKey}
            id={pane.id}
            needs={tree.needs}
            languages={tree.languages}
            isPublisher={isPublisher}
            onBack={() => open({ kind: 'needs' })}
            onSaved={reload}
            onDeleted={() => {
              deleted();
              setPane({ kind: 'needs' });
            }}
            onDirtyChange={setDirty}
          />
        )}
        {pane.kind === 'tests' && (
          <TestsPanel
            onOpen={(id) => open({ kind: 'testSet', id })}
            onOpenRun={(id) => open({ kind: 'testRun', id })}
            onPersonas={() => open({ kind: 'personas' })}
          />
        )}
        {pane.kind === 'testSet' && tree && (
          <TestSetPanel
            key={pane.id}
            id={pane.id}
            languages={tree.languages.languages}
            cards={cards}
            onBack={() => open({ kind: 'tests' })}
            onDirtyChange={setDirty}
          />
        )}
        {pane.kind === 'testRun' && tree && (
          <TestRunPanel
            key={pane.id}
            id={pane.id}
            cards={cards}
            needs={tree.needs}
            onBack={() => open({ kind: 'tests' })}
            onDirtyChange={setDirty}
          />
        )}
        {pane.kind === 'personas' && <PersonasPanel onBack={() => open({ kind: 'tests' })} onDirtyChange={setDirty} />}
        {pane.kind === 'translateTexts' && tree && (
          <TranslateTexts
            key={`${pane.scope}-${pane.language}`}
            scope={pane.scope}
            isPublisher={member.role === 'publisher'}
            into={pane.language}
            settings={tree.languages}
            onSaved={reload}
            onDirtyChange={setDirty}
          />
        )}
        {pane.kind === 'item' && pane.type === 'card' && tree && (
          <CardEditor
            key={paneKey}
            id={pane.id}
            languages={tree.languages}
            folders={folders}
            folderName={folderName}
            images={tree.images}
            needs={tree.needs}
            onSaved={reload}
            onDeleted={deleted}
            onDirtyChange={setDirty}
            onImagesChanged={reload}
            onNeedsChanged={reload}
          />
        )}
        {pane.kind === 'item' && pane.type === 'image' && tree && (
          <ImageEditor
            key={paneKey}
            id={pane.id}
            languages={tree.languages}
            onSaved={reload}
            onDeleted={deleted}
            onDirtyChange={setDirty}
            onOpenCard={(id) => open({ kind: 'item', type: 'card', id })}
          />
        )}
        {pane.kind === 'item' && pane.type === 'folder' && (
          <FolderPane key={paneKey} id={pane.id} folders={folders} folderName={folderName} onSaved={reload} onDeleted={deleted} />
        )}
        {pane.kind === 'item' && (pane.type === 'assistantInstructions' || pane.type === 'appText') && tree && (
          <TextsEditor key={paneKey} id={pane.id} languages={tree.languages} onSaved={reload} onDeleted={deleted} onDirtyChange={setDirty} />
        )}
        {pane.kind === 'empty' && <p className="hint">{t('studio.shell.selectItem')}</p>}
      </main>
    </div>
  );
}

/** What the editor pane shows, for Feedback: where the sender was. */
function pageName(pane: Pane): string {
  if (pane.kind === 'item') return `${pane.type}: ${pane.id}`;
  if (pane.kind === 'translateTexts') return `${pane.scope} texts: ${pane.language}`;
  if (pane.kind === 'testSet') return `test set: ${pane.id}`;
  if (pane.kind === 'testRun') return `test run: ${pane.id}`;
  return pane.kind === 'empty' ? 'nothing open' : pane.kind;
}

/** Whether two views of the editor pane show the same thing. */
function sameView(a: Pane, b: Pane): boolean {
  if (a.kind === 'item' && b.kind === 'item') return a.id === b.id;
  if (a.kind === 'testSet' && b.kind === 'testSet') return a.id === b.id;
  if (a.kind === 'testRun' && b.kind === 'testRun') return a.id === b.id;
  if (a.kind === 'translateTexts' && b.kind === 'translateTexts') return a.scope === b.scope && a.language === b.language;
  return a.kind === b.kind;
}

/** Who else has the open item open, so two Authors do not edit the same thing unknowingly. */
function EditingNotice({ editors }: { editors: EditingMember[] }) {
  const { t } = useStudioTexts();
  const phrase = useEditingPhrase();
  if (editors.length === 0) return null;
  return (
    <p className="editing-notice" role="status">
      {t('studio.shell.editingToo', { editing: phrase(editors) })}
    </p>
  );
}

/** The signed-in member, the language the Studio is shown in, and signing out. */
function AccountMenu({
  member,
  studioLanguage,
  studioLanguages,
  onStudioLanguage,
  onSignOut,
}: {
  member: Member;
  studioLanguage: Language;
  studioLanguages: Language[];
  onStudioLanguage: (language: Language) => void;
  onSignOut: () => void;
}) {
  const { t } = useStudioTexts();
  const menu = useRef<HTMLDetailsElement>(null);
  const role = member.role === 'publisher' ? t('studio.common.publisher') : t('studio.common.author');

  // Closes on a click elsewhere or on Escape, like any menu.
  useEffect(() => {
    function close(e: Event) {
      const details = menu.current;
      if (!details?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !details.contains(e.target as Node)) details.open = false;
    }
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, []);

  return (
    <details className="account" ref={menu}>
      <summary title={t('studio.topbar.member', { name: member.name, role })}>
        <span className="account-initial" aria-hidden="true">
          {member.name.trim().charAt(0).toUpperCase() || '?'}
        </span>
        <span className="account-name">{member.name}</span>
      </summary>
      <div className="account-panel">
        <p className="account-who">
          <strong>{member.name}</strong>
          <span>{role}</span>
        </p>
        <label>
          {t('studio.topbar.studioLanguage')}
          <select value={studioLanguage} onChange={(e) => onStudioLanguage(e.target.value)}>
            {studioLanguages.map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={onSignOut}>
          {t('studio.topbar.signOut')}
        </button>
      </div>
    </details>
  );
}
