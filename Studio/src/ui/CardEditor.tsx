import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  allLanguages,
  cardChecks,
  isWebAddress,
  missingVersions,
  needIdOf,
  todayIso,
  withText,
  type CardContent,
  type CardSource,
  type CardVersion,
  type ImageNode,
  type ItemContent,
  type Language,
  type LanguageSettings,
  type NeedNode,
} from '../core';
import { BodyEditor, BodyView } from './BodyEditor';
import { CardImages } from './CardImages';
import { CardJsonFill } from './CardJsonFill';
import { FolderSelect, type FolderOption } from './FolderSelect';
import { ConflictPanel } from './ConflictPanel';
import { HistoryPanel } from './HistoryPanel';
import { formatDay, languageName } from './format';
import { LanguageBar } from './LanguageBar';
import { useAddNeed } from './NeedsPanel';
import { useScrollDock, useWidth } from './dock';
import { useT, type T } from './texts';
import { useItemEditor } from './useItemEditor';

const isCard = (c: ItemContent): c is CardContent => c.type === 'card';

/**
 * A version started (a body, keywords or the work-in-progress mark) must have a title. One holding only Need texts
 * may wait for it: its Need texts are often written before the translation, and it stays out of the app until it has one.
 */
function needsTitle(card: CardContent, t: T): string | null {
  const started = (v: CardVersion) => v.body.trim() !== '' || v.keywords.length > 0 || v.workInProgress === true;
  const untitled = Object.entries(card.versions).find(([, v]) => v.title.trim() === '' && started(v));
  return untitled ? t('studio.card.needsTitle', { language: languageName(untitled[0]) }) : null;
}

/** A Verified on date is a day that has been: not in the future, nor a year half typed. */
function verifiedOnProblem(card: CardContent, t: T): string | null {
  const day = card.verifiedOn;
  return day && (day > todayIso() || day < '2000-01-01') ? t('studio.card.verifiedOnInvalid') : null;
}

/** Each Source needs a label in some language; its web address, when there is one, must be http(s). */
function sourceProblem(card: CardContent, t: T): string | null {
  for (const [i, s] of (card.sources ?? []).entries()) {
    if (!Object.values(s.label).some((l) => l.trim())) return t('studio.card.sourceNeedsLabel', { number: i + 1 });
    if (s.url.trim() && !isWebAddress(s.url.trim())) return t('studio.card.sourceBadUrl', { number: i + 1 });
  }
  return null;
}

const EMPTY_VERSION: CardVersion = { title: '', body: '', keywords: [] };

/**
 * A Knowledge Card: the sheet holds only what the Citizen reads (title and body); the toolbar (language, Save) and the
 * settings (folder, keywords, Tip, images) sit in a rail right of it. The toolbar starts above the sheet and the
 * formatting tools above the text; as the page scrolls they move control by control into stacks, the toolbar into
 * the right rail's panel, the formatting tools into a rail left of the sheet.
 * On a narrow screen the settings are pulled down from under a sticky toolbar.
 * One language is edited at a time; another can be shown beside it to translate from.
 */
export function CardEditor({
  id,
  languages,
  folders,
  folderName,
  images,
  needs,
  onSaved,
  onDeleted,
  onDirtyChange,
  onImagesChanged,
  onNeedsChanged,
}: {
  id: string;
  languages: LanguageSettings;
  folders: FolderOption[];
  folderName: (id: string) => string | undefined;
  /** The Images section, to attach from; null until it has loaded. */
  images: ImageNode[] | null;
  /** Every Need, to write text for. */
  needs: NeedNode[];
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onImagesChanged: () => Promise<void>;
  onNeedsChanged: () => Promise<void>;
}) {
  const t = useT();
  const validate = useCallback((card: CardContent) => needsTitle(card, t) ?? sourceProblem(card, t) ?? verifiedOnProblem(card, t), [t]);
  const editor = useItemEditor({ id, accepts: isCard, validate, onSaved, onDeleted, onDirtyChange });
  const { item, content: card, dirty, status, revision, conflict, combining, save, saveOnShortcut } = editor;
  const [chosen, setChosen] = useState<Language | null>(null);
  const [reference, setReference] = useState<Language | null>(null);
  /** Counts cards filled in from JSON; the text editors remount to show the new text. */
  const [filled, setFilled] = useState(0);
  /** On a narrow screen the settings are pulled down from under the toolbar. */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const measure = useWidth();
  // The rail needs room beside the sheet, and beside both sheets when another language is shown.
  const wide = measure.width >= (reference === null ? 920 : 1080);
  // Beside another language each column scrolls on its own, so there is no page scroll to dock on.
  const docking = wide && reference === null;
  const dock = useScrollDock(docking);
  /** Where the formatting tools dock: a stack left of the sheet. */
  const [toolsHost, setToolsHost] = useState<HTMLElement | null>(null);

  if (!item || !card) {
    return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">{t('studio.card.opening')}</p>;
  }

  const shown = allLanguages(languages.languages, Object.keys(card.versions));
  // Until the Author picks one: the first language the card was saved in, so emptying that version does not switch away.
  const language = chosen ?? shown.find((l) => l in item.content.versions) ?? shown[0];
  const version = card.versions[language] ?? EMPTY_VERSION;
  const beside = reference !== null && reference !== language ? reference : null;

  /** Opening the language shown beside swaps the two, so the one edited until now moves beside. */
  function choose(next: Language) {
    if (next === beside) setReference(language);
    setChosen(next);
  }

  function edit(change: Partial<CardContent>) {
    editor.edit((c) => ({ ...c, ...change }));
  }

  /** `change`: the fields to set, or a function of the version as it is now (for edits that finish after a wait). */
  function editVersion(change: Partial<CardVersion> | ((version: CardVersion) => Partial<CardVersion>)) {
    editor.edit((c) => {
      const { [language]: was, ...others } = c.versions;
      const current = { ...EMPTY_VERSION, ...was };
      const { workInProgress, needTexts, ...next } = { ...current, ...(typeof change === 'function' ? change(current) : change) };
      const hasNeedTexts = needTexts !== undefined && Object.keys(needTexts).length > 0;
      // A translation started and wiped out again is no version at all, unless it is marked: rewriting it keeps the mark.
      const empty = !next.title.trim() && !next.body.trim() && next.keywords.length === 0 && !workInProgress && !hasNeedTexts;
      // Only a marked version carries the mark, so unmarking gives back the version as it was; likewise Need texts.
      const version = { ...next, ...(workInProgress ? { workInProgress } : {}), ...(hasNeedTexts ? { needTexts } : {}) };
      return { ...c, versions: empty ? others : { ...others, [language]: version } };
    });
  }

  const besideSelect = (
    <label className="language-reference">
      {t('studio.languageBar.beside')}
      <select value={beside ?? ''} onChange={(e) => setReference(e.target.value === '' ? null : e.target.value)}>
        <option value="">{t('studio.languageBar.nothing')}</option>
        {shown
          .filter((l) => l !== language)
          .map((l) => (
            <option key={l} value={l}>
              {languageName(l)}
            </option>
          ))}
      </select>
    </label>
  );

  const saveStatus = (
    <span className={`save-status ${status?.kind ?? ''}`} role="status">
      {status?.text ?? (dirty ? t('studio.common.unsaved') : '')}
    </span>
  );
  const saveButton = (
    <button type="button" className="primary" disabled={!editor.canSave} onClick={save}>
      {t('studio.card.save')}
    </button>
  );
  const languageBar = <LanguageBar languages={shown} current={language} missing={missingVersions(card, shown)} onChange={choose} />;
  /** The toolbar's controls, left to right; docked, top to bottom. */
  const controls: [string, ReactNode][] = [
    ['languages', languageBar],
    ['beside', besideSelect],
    ['status', saveStatus],
    ['save', saveButton],
  ];

  const settings = (
    <div className="card-settings" id="card-settings">
      <CardJsonFill
        card={card}
        context={{
          languages: shown,
          folders: folders.map((f) => ({ id: f.id, name: f.name, path: f.path })),
          needs,
        }}
        onApply={(filledCard, written) => {
          editor.edit(() => filledCard);
          setFilled((n) => n + 1);
          if (written.length > 0 && !written.includes(language)) choose(written[0]);
        }}
      />
      <div className="card-setting">
        <label className="item-label" htmlFor="card-folder">
          {t('studio.card.in')}
        </label>
        <FolderSelect id="card-folder" folders={folders} value={card.folder} onChange={(folder) => edit({ folder })} />
      </div>
      {!wide && <div className="card-setting">{besideSelect}</div>}
      <Keywords key={language} keywords={version.keywords} onChange={(keywords) => editVersion({ keywords })} />
      <div className="card-setting">
        {/* Per language; a version not started yet has nothing to hold back. */}
        <button
          type="button"
          role="switch"
          aria-checked={version.workInProgress === true}
          className="switch"
          disabled={!(language in card.versions)}
          onClick={() => editVersion({ workInProgress: !version.workInProgress })}
        >
          <span className="switch-knob" aria-hidden="true" />
          {t('studio.card.workInProgress')}
          <span className="switch-explain">
            {version.workInProgress ? t('studio.card.workInProgressOn') : t('studio.card.workInProgressOff')}
          </span>
        </button>
        <button type="button" role="switch" aria-checked={card.isTip} className="switch tip-switch" onClick={() => edit({ isTip: !card.isTip })}>
          <span className="switch-knob" aria-hidden="true" />
          {t('studio.card.tip')}
          <span className="switch-explain">{card.isTip ? t('studio.card.tipOn') : t('studio.card.tipOff')}</span>
        </button>
      </div>
      <CardImages
        attached={card.images}
        images={images}
        language={language}
        onChange={(attached) => edit({ images: attached })}
        onImagesChanged={onImagesChanged}
      />
      <Sources sources={card.sources ?? []} language={language} onChange={(sources) => edit({ sources })} />
      <VerifiedOn card={card} onChange={(verifiedOn) => edit({ verifiedOn })} />
      <button
        type="button"
        className="danger card-delete"
        onClick={() => editor.remove(t.confirm('confirm.deleteCard', { title: version.title || id }))}
      >
        {t('studio.card.delete')}
      </button>
    </div>
  );

  const history = <HistoryPanel id={id} version={item.version} folderName={folderName} dirty={dirty} onRestored={editor.restored} />;
  const layout = ['card-layout', wide ? 'with-rail' : 'narrow', beside ? 'side-by-side' : ''].join(' ').trim();
  const besideWide = wide && !docking;

  return (
    <div className="card-workspace" ref={measure.ref} onKeyDown={saveOnShortcut}>
      <div className={layout} ref={dock}>
        {besideWide ? (
          <div className="card-slot">
            <div className="card-toolbar">
              {controls.map(([name, control]) => (
                <div key={name} className={`card-control-${name}`}>
                  {control}
                </div>
              ))}
            </div>
          </div>
        ) : wide ? (
          <div className="card-slot" data-dock-slot>
            <div className="card-toolbar dock-ghost" inert aria-hidden="true">
              {controls.map(([name, control]) => (
                <div key={name} data-dock-ghost={name}>
                  {control}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className={settingsOpen ? 'card-pull open' : 'card-pull'}>
            <div className="card-toolbar">
              {languageBar}
              <div className="card-save">
                {saveStatus}
                {saveButton}
              </div>
            </div>
            <div className="card-pull-panel" inert={!settingsOpen}>
              <div>{settings}</div>
            </div>
            <Grip open={settingsOpen} onOpen={setSettingsOpen} />
          </div>
        )}
        {docking && (
          <div className="tools-rail">
            <div className="dock-stack" data-dock-stack data-dock-from="start" ref={setToolsHost} />
          </div>
        )}
        <div className="card-main">
          <article className={card.isTip ? 'card-sheet is-tip' : 'card-sheet'} lang={language}>
            <label className="visually-hidden" htmlFor="card-title">
              {t('studio.card.title')}
            </label>
            {/* A textarea so a long title wraps; it stays one line of text. */}
            <textarea
              id="card-title"
              className="card-title"
              rows={1}
              value={version.title}
              placeholder={t('studio.card.titlePlaceholder')}
              onChange={(e) => editVersion({ title: e.target.value.replace(/\s*\n\s*/g, ' ') })}
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            />
            <BodyEditor
              key={`${revision}-${filled}-${language}`}
              markdown={version.body}
              onChange={(body) => editVersion({ body })}
              dockTools={docking ? { into: toolsHost } : undefined}
            />
          </article>
          <NeedTexts
            key={`${revision}-${filled}-${language}`}
            texts={version.needTexts ?? {}}
            needs={needs}
            language={language}
            onChange={(change) => editVersion((v) => ({ needTexts: change(v.needTexts ?? {}) }))}
            onNeedsChanged={onNeedsChanged}
          />
          {conflict && (
            <ConflictPanel
              conflict={conflict}
              mine={card}
              combining={combining}
              busy={status?.kind === 'saving'}
              folderName={folderName}
              onResolve={(choice) => void editor.resolve(choice)}
            />
          )}
        </div>
        {beside && (
          <ReferenceSheet language={beside} version={card.versions[beside]} needs={needs} onSwap={() => choose(beside)} onHide={() => setReference(null)} />
        )}
        {wide ? (
          <aside className="card-rail">
            <div className="card-panel">
              {docking && (
                <div className="dock-stack" data-dock-stack data-dock-grow>
                  {controls.map(([name, control]) => (
                    <div key={name} data-dock-item={name}>
                      <div className="dock-move">{control}</div>
                    </div>
                  ))}
                </div>
              )}
              {/* Only the settings scroll; the controls docking above them must not be cut off on their way. */}
              <div className="card-panel-scroll">{settings}</div>
            </div>
            {history}
          </aside>
        ) : (
          history
        )}
      </div>
    </div>
  );
}

/** Opens and closes the card settings on a narrow screen: tapped, or pulled down and pushed back up like a sheet. */
function Grip({ open, onOpen }: { open: boolean; onOpen: (open: boolean) => void }) {
  const t = useT();
  const start = useRef<number | null>(null);
  const pulled = useRef(false);
  return (
    <button
      type="button"
      className="card-grip"
      aria-expanded={open}
      aria-controls="card-settings"
      onPointerDown={(e) => {
        start.current = e.clientY;
        pulled.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerUp={(e) => {
        if (start.current === null) return;
        const by = e.clientY - start.current;
        start.current = null;
        if (Math.abs(by) < 24) return;
        pulled.current = true;
        onOpen(by > 0);
      }}
      onClick={() => {
        if (pulled.current) pulled.current = false;
        else onOpen(!open);
      }}
    >
      <span className="grip-lines" aria-hidden="true" />
      {t('studio.card.settings')}
    </button>
  );
}

/** A card's version in the language translated from, beside the one being edited; read only. */
function ReferenceSheet({
  language,
  version,
  needs,
  onSwap,
  onHide,
}: {
  language: Language;
  version: CardVersion | undefined;
  needs: NeedNode[];
  onSwap: () => void;
  onHide: () => void;
}) {
  const t = useT();
  return (
    <section className="reference-sheet" lang={language} aria-label={t('studio.card.inLanguage', { language: languageName(language) })}>
      <header className="reference-bar">
        <span className="reference-name">
          <strong>{languageName(language)}</strong>
          <span>{t('studio.card.source')}</span>
        </span>
        <button type="button" className="quiet" onClick={onSwap}>
          {t('studio.languageBar.swap')}
        </button>
        <button type="button" className="quiet" onClick={onHide}>
          {t('studio.languageBar.hide')}
        </button>
      </header>
      <div className="reference-body">
        {version ? (
          <>
            <h2 className="card-title">{version.title}</h2>
            {version.keywords.length > 0 && <p className="reference-keywords">{version.keywords.join(', ')}</p>}
            {version.workInProgress && <p className="hint">{t('studio.card.workInProgressOn')}</p>}
            <BodyView key={version.body} markdown={version.body} />
            {needs
              .filter((n) => version.needTexts?.[n.needId]?.trim())
              .map((n) => (
                <section key={n.needId} className="need-text">
                  <h3>{t('studio.card.needTextFor', { need: n.title })}</h3>
                  <BodyView key={version.needTexts![n.needId]} markdown={version.needTexts![n.needId]} />
                </section>
              ))}
          </>
        ) : (
          <p className="hint">{t('studio.card.notWrittenIn', { language: languageName(language) })}</p>
        )}
      </div>
    </section>
  );
}

/**
 * What the card means for someone with a Need, in the language being edited: one text per Need, written like the body.
 * A text for a deleted Need is not shown, but stays in the card for when the Need comes back.
 */
function NeedTexts({
  texts,
  needs,
  language,
  onChange,
  onNeedsChanged,
}: {
  texts: Record<string, string>;
  needs: NeedNode[];
  language: Language;
  /** Changes the texts as they are when it applies. */
  onChange: (change: (texts: Record<string, string>) => Record<string, string>) => void;
  onNeedsChanged: () => Promise<void>;
}) {
  const t = useT();
  const addNeed = useAddNeed();
  const [error, setError] = useState<string | null>(null);
  const written = needs.filter((n) => n.needId in texts);
  const unwritten = needs.filter((n) => !(n.needId in texts));
  const NEW = ':new';

  async function add(choice: string) {
    setError(null);
    if (choice !== NEW) {
      onChange((now) => ({ ...now, [choice]: '' }));
      return;
    }
    try {
      const id = await addNeed();
      if (!id) return;
      await onNeedsChanged();
      onChange((now) => ({ ...now, [needIdOf(id)]: '' }));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function remove(needId: string) {
    onChange(({ [needId]: _removed, ...others }) => others);
  }

  return (
    <section className="card-sheet need-texts" lang={language}>
      <h2 className="item-label">{t('studio.card.needTexts')}</h2>
      <p className="hint">{t('studio.card.needTextsHint', { language: languageName(language) })}</p>
      {written.map((n) => (
        <section key={n.needId} className="need-text">
          <header>
            <h3>{t('studio.card.needTextFor', { need: n.title })}</h3>
            <button type="button" className="quiet" aria-label={t('studio.card.removeNeedText', { need: n.title })} onClick={() => remove(n.needId)}>
              ×
            </button>
          </header>
          <BodyEditor
            markdown={texts[n.needId]}
            label={t('studio.card.needTextFor', { need: n.title })}
            onChange={(text) => onChange((now) => ({ ...now, [n.needId]: text }))}
          />
        </section>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <label className="item-row">
        <span>{t('studio.card.addNeedText')}</span>
        <select value="" onChange={(e) => void add(e.target.value)}>
          <option value="">{t('studio.card.chooseNeed')}</option>
          {unwritten.map((n) => (
            <option key={n.needId} value={n.needId}>
              {n.title}
            </option>
          ))}
          <option value={NEW}>{t('studio.card.newNeed')}</option>
        </select>
      </label>
    </section>
  );
}

/** Keywords and synonyms the Assistant matches questions against. Enter or comma adds one; a pasted list is split at its commas. */
function Keywords({ keywords, onChange }: { keywords: string[]; onChange: (keywords: string[]) => void }) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const input = useRef<HTMLInputElement>(null);

  function add() {
    const words = typed.split(',').map((w) => w.trim()).filter((w) => w);
    const added = [...new Set(words)].filter((w) => !keywords.includes(w));
    if (added.length > 0) onChange([...keywords, ...added]);
    setTyped('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && typed === '' && keywords.length > 0) {
      onChange(keywords.slice(0, -1));
    }
  }

  return (
    <div className="keywords" onClick={() => input.current?.focus()}>
      <label htmlFor="card-keywords">{t('studio.card.keywords')}</label>
      <ul>
        {keywords.map((word) => (
          <li key={word}>
            {word}
            <button
              type="button"
              aria-label={t('studio.card.removeKeyword', { word })}
              onClick={() => onChange(keywords.filter((k) => k !== word))}
            >
              ×
            </button>
          </li>
        ))}
        <li className="keywords-input">
          <input
            id="card-keywords"
            ref={input}
            value={typed}
            placeholder={keywords.length === 0 ? t('studio.card.keywordsExample') : t('studio.card.keywordsAnother')}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={add}
          />
        </li>
      </ul>
    </div>
  );
}

/** Where the card's guidance comes from: a label per language, edited in the card's language, and an optional web address. */
function Sources({ sources, language, onChange }: { sources: CardSource[]; language: Language; onChange: (sources: CardSource[]) => void }) {
  const t = useT();
  // A key per row that moves with its Source, so focus stays with the Source when rows move or go.
  const keys = useRef<number[]>([]);
  const nextKey = useRef(0);
  while (keys.current.length < sources.length) keys.current.push(nextKey.current++);
  keys.current.length = sources.length;
  const change = (i: number, source: CardSource) => onChange(sources.map((s, j) => (j === i ? source : s)));
  const swap = (i: number, j: number) => {
    const next = [...sources];
    [next[i], next[j]] = [next[j], next[i]];
    [keys.current[i], keys.current[j]] = [keys.current[j], keys.current[i]];
    onChange(next);
  };
  const remove = (i: number) => {
    keys.current.splice(i, 1);
    onChange(sources.filter((_, j) => j !== i));
  };
  return (
    <fieldset className="card-setting card-sources">
      <legend className="item-label">{t('studio.card.sources')}</legend>
      <p className="hint">{t('studio.card.sourcesHint')}</p>
      {sources.length === 0 ? (
        <p className="card-check">{t('studio.card.noSources')}</p>
      ) : (
        <ol>
          {sources.map((s, i) => {
            const number = i + 1;
            // The label in the card's other languages, to translate from.
            const others = Object.entries(s.label).filter(([l, text]) => l !== language && text.trim());
            return (
              <li key={keys.current[i]} className="card-source">
                <label>
                  <span>{t('studio.card.sourceLabel', { language: languageName(language) })}</span>
                  <input
                    lang={language}
                    value={s.label[language] ?? ''}
                    placeholder={others[0]?.[1]}
                    onChange={(e) => change(i, { ...s, label: withText(s.label, language, e.target.value) })}
                  />
                </label>
                {others.length > 0 && <p className="card-source-others">{others.map(([l, text]) => `${l}: ${text}`).join(' · ')}</p>}
                <label>
                  <span>{t('studio.card.sourceUrl')}</span>
                  <input type="url" value={s.url} placeholder="https://" onChange={(e) => change(i, { ...s, url: e.target.value })} />
                </label>
                <div className="card-image-actions">
                  <button type="button" aria-label={t('studio.card.moveSourceUp', { number })} disabled={i === 0} onClick={() => swap(i, i - 1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={t('studio.card.moveSourceDown', { number })}
                    disabled={i === sources.length - 1}
                    onClick={() => swap(i, i + 1)}
                  >
                    ↓
                  </button>
                  <button type="button" aria-label={t('studio.card.removeSource', { number })} onClick={() => remove(i)}>
                    ×
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div>
        <button type="button" onClick={() => onChange([...sources, { label: {}, url: '' }])}>
          {t('studio.card.addSource')}
        </button>
      </div>
    </fieldset>
  );
}

/** The day the card's facts were last checked against its Sources: set by the Author, never by saving. */
function VerifiedOn({ card, onChange }: { card: CardContent; onChange: (verifiedOn: string | null) => void }) {
  const t = useT();
  const today = todayIso();
  const verifiedOn = card.verifiedOn ?? null;
  const stale = verifiedOn !== null && cardChecks(card, today).includes('notVerified');
  return (
    <div className="card-setting card-verified">
      <label className="item-label" htmlFor="card-verified-on">
        {t('studio.card.verifiedOn')}
      </label>
      <div className="card-verified-row">
        <input id="card-verified-on" type="date" value={verifiedOn ?? ''} max={today} onChange={(e) => onChange(e.target.value || null)} />
        <button type="button" disabled={verifiedOn === today} onClick={() => onChange(today)}>
          {t('studio.card.verifiedToday')}
        </button>
      </div>
      {verifiedOn === null && <p className="card-check">{t('studio.card.neverVerified')}</p>}
      {stale && (
        <p className="card-check">
          {formatDay(verifiedOn)}: {t('studio.card.verifiedLongAgo')}
        </p>
      )}
      <p className="hint">{t('studio.card.verifiedOnHint')}</p>
    </div>
  );
}
