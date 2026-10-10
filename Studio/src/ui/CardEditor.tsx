import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { allLanguages, missingVersions, type CardContent, type CardVersion, type ImageNode, type ItemContent, type Language, type LanguageSettings } from '../core';
import { BodyEditor, BodyView } from './BodyEditor';
import { CardImages } from './CardImages';
import { FolderSelect, type FolderOption } from './FolderSelect';
import { ConflictPanel } from './ConflictPanel';
import { HistoryPanel } from './HistoryPanel';
import { languageName } from './format';
import { LanguageBar } from './LanguageBar';
import { useT, type T } from './texts';
import { useItemEditor } from './useItemEditor';

const isCard = (c: ItemContent): c is CardContent => c.type === 'card';

function needsTitle(card: CardContent, t: T): string | null {
  const untitled = Object.entries(card.versions).find(([, v]) => v.title.trim() === '');
  return untitled ? t('studio.card.needsTitle', { language: languageName(untitled[0]) }) : null;
}

const EMPTY_VERSION: CardVersion = { title: '', body: '', keywords: [] };

/**
 * A Knowledge Card: header form (title, keywords, Tip, images) above the body editor, its history beside them.
 * One language is edited at a time; another can be shown beside it to translate from.
 */
export function CardEditor({
  id,
  languages,
  folders,
  folderName,
  images,
  onSaved,
  onDeleted,
  onDirtyChange,
  onImagesChanged,
}: {
  id: string;
  languages: LanguageSettings;
  folders: FolderOption[];
  folderName: (id: string) => string | undefined;
  /** The Images section, to attach from; null until it has loaded. */
  images: ImageNode[] | null;
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onImagesChanged: () => Promise<void>;
}) {
  const t = useT();
  const validate = useCallback((card: CardContent) => needsTitle(card, t), [t]);
  const editor = useItemEditor({ id, accepts: isCard, validate, onSaved, onDeleted, onDirtyChange });
  const { item, content: card, dirty, status, revision, conflict, combining, save, saveOnShortcut } = editor;
  const [chosen, setChosen] = useState<Language | null>(null);
  const [reference, setReference] = useState<Language | null>(null);

  if (!item || !card) {
    return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">{t('studio.card.opening')}</p>;
  }

  const shown = allLanguages(languages.languages, Object.keys(card.versions));
  // Until the Author picks one: the first language the card was saved in, so emptying that version does not switch away.
  const language = chosen ?? shown.find((l) => l in item.content.versions) ?? shown[0];
  const version = card.versions[language] ?? EMPTY_VERSION;
  const beside = reference !== null && reference !== language ? reference : null;

  function edit(change: Partial<CardContent>) {
    editor.edit((c) => ({ ...c, ...change }));
  }

  function editVersion(change: Partial<CardVersion>) {
    editor.edit((c) => {
      const { [language]: was, ...others } = c.versions;
      const { workInProgress, ...next } = { ...EMPTY_VERSION, ...was, ...change };
      // A translation started and wiped out again is no version at all, unless it is marked: rewriting it keeps the mark.
      const empty = !next.title.trim() && !next.body.trim() && next.keywords.length === 0 && !workInProgress;
      // Only a marked version carries the mark, so unmarking gives back the version as it was.
      const version = workInProgress ? { ...next, workInProgress } : next;
      return { ...c, versions: empty ? others : { ...others, [language]: version } };
    });
  }

  return (
    <div className={beside ? 'card-editor side-by-side' : 'card-editor'} onKeyDown={saveOnShortcut}>
      <LanguageBar
        languages={shown}
        current={language}
        missing={missingVersions(card, shown)}
        onChange={setChosen}
        reference={{ language: beside, onChange: setReference }}
      />
      {beside && <ReferenceSheet language={beside} version={card.versions[beside]} />}
      <div className="card-column">
        <article className={card.isTip ? 'card-sheet is-tip' : 'card-sheet'} lang={language}>
          <header className="card-head">
            <p className="card-place">
              <label htmlFor="card-folder">{t('studio.card.in')}</label>
              <FolderSelect id="card-folder" folders={folders} value={card.folder} onChange={(folder) => edit({ folder })} />
            </p>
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
            <Keywords key={language} keywords={version.keywords} onChange={(keywords) => editVersion({ keywords })} />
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
            <button
              type="button"
              role="switch"
              aria-checked={card.isTip}
              className="switch tip-switch"
              onClick={() => edit({ isTip: !card.isTip })}
            >
              <span className="switch-knob" aria-hidden="true" />
              {t('studio.card.tip')}
              <span className="switch-explain">
                {card.isTip ? t('studio.card.tipOn') : t('studio.card.tipOff')}
              </span>
            </button>
            <CardImages
              attached={card.images}
              images={images}
              language={language}
              onChange={(attached) => edit({ images: attached })}
              onImagesChanged={onImagesChanged}
            />
          </header>
          <BodyEditor key={`${revision}-${language}`} markdown={version.body} onChange={(body) => editVersion({ body })} />
        </article>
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
        <div className="card-actions">
          <button type="button" className="primary" disabled={!editor.canSave} onClick={save}>
            {t('studio.card.save')}
          </button>
          <button type="button" className="danger" onClick={() => editor.remove(t.confirm('confirm.deleteCard', { title: version.title || id }))}>
            {t('studio.card.delete')}
          </button>
          <span className={`save-status ${status?.kind ?? ''}`} role="status">
            {status?.text ?? (dirty ? t('studio.common.unsaved') : '')}
          </span>
        </div>
      </div>
      <HistoryPanel
        id={id}
        version={item.version}
        folderName={folderName}
        dirty={dirty}
        onRestored={editor.restored}
      />
    </div>
  );
}

/** A card's version in the language translated from, beside the one being edited; read only. */
function ReferenceSheet({ language, version }: { language: Language; version: CardVersion | undefined }) {
  const t = useT();
  return (
    <section className="card-sheet reference-sheet" lang={language} aria-label={t('studio.card.inLanguage', { language: languageName(language) })}>
      <p className="card-place">{languageName(language)}</p>
      {version ? (
        <>
          <h2 className="card-title">{version.title}</h2>
          {version.keywords.length > 0 && <p className="reference-keywords">{version.keywords.join(', ')}</p>}
          {version.workInProgress && <p className="hint">{t('studio.card.workInProgressOn')}</p>}
          <BodyView key={version.body} markdown={version.body} />
        </>
      ) : (
        <p className="hint">{t('studio.card.notWrittenIn', { language: languageName(language) })}</p>
      )}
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
