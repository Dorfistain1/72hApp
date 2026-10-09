import { useRef, useState, type KeyboardEvent } from 'react';
import type { CardContent, CardVersion, ImageNode, ItemContent } from '../core';
import { BodyEditor } from './BodyEditor';
import { CardImages } from './CardImages';
import { FolderSelect, type FolderOption } from './FolderSelect';
import { ConflictPanel } from './ConflictPanel';
import { HistoryPanel } from './HistoryPanel';
import { useItemEditor } from './useItemEditor';

/** The language cards are written in until the Studio has a language list (#19). */
export const EDITING_LANGUAGE = 'cs';

const isCard = (c: ItemContent): c is CardContent => c.type === 'card';

function needsTitle(card: CardContent): string | null {
  return Object.values(card.versions).some((v) => v.title.trim() === '') ? 'Give the card a title before saving.' : null;
}

/** A Knowledge Card: header form (title, keywords, Tip, images) above the body editor, its history beside them. */
export function CardEditor({
  id,
  folders,
  folderName,
  images,
  onSaved,
  onDeleted,
  onDirtyChange,
  onImagesChanged,
}: {
  id: string;
  folders: FolderOption[];
  folderName: (id: string) => string | undefined;
  /** The Images section, to attach from; null until it has loaded. */
  images: ImageNode[] | null;
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onImagesChanged: () => Promise<void>;
}) {
  const editor = useItemEditor({ id, accepts: isCard, validate: needsTitle, onSaved, onDeleted, onDirtyChange });
  const { item, content: card, dirty, status, revision, conflict, combining, save, saveOnShortcut } = editor;

  const language = card && !(EDITING_LANGUAGE in card.versions) ? (Object.keys(card.versions)[0] ?? EDITING_LANGUAGE) : EDITING_LANGUAGE;
  const version: CardVersion = card?.versions[language] ?? { title: '', body: '', keywords: [] };

  function edit(change: Partial<CardContent>) {
    editor.edit((c) => ({ ...c, ...change }));
  }

  function editVersion(change: Partial<CardVersion>) {
    editor.edit((c) => ({ ...c, versions: { ...c.versions, [language]: { ...version, ...c.versions[language], ...change } } }));
  }

  if (!item || !card) {
    return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">Opening card…</p>;
  }

  return (
    <div className="card-editor" onKeyDown={saveOnShortcut}>
      <div className="card-column">
        <article className={card.isTip ? 'card-sheet is-tip' : 'card-sheet'} lang={language}>
          <header className="card-head">
            <p className="card-place">
              <label htmlFor="card-folder">In</label>
              <FolderSelect id="card-folder" folders={folders} value={card.folder} onChange={(folder) => edit({ folder })} />
            </p>
            <label className="visually-hidden" htmlFor="card-title">
              Title
            </label>
            {/* A textarea so a long title wraps; it stays one line of text. */}
            <textarea
              id="card-title"
              className="card-title"
              rows={1}
              value={version.title}
              placeholder="Card title"
              onChange={(e) => editVersion({ title: e.target.value.replace(/\s*\n\s*/g, ' ') })}
              onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            />
            <Keywords keywords={version.keywords} onChange={(keywords) => editVersion({ keywords })} />
            <button
              type="button"
              role="switch"
              aria-checked={card.isTip}
              className="tip-switch"
              onClick={() => edit({ isTip: !card.isTip })}
            >
              <span className="tip-knob" aria-hidden="true" />
              Show as a Tip
              <span className="tip-explain">
                {card.isTip ? 'Shown on its own while the Assistant loads' : 'Only used by the Assistant'}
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
          <BodyEditor key={revision} markdown={version.body} onChange={(body) => editVersion({ body })} />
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
            Save card
          </button>
          <button type="button" className="danger" onClick={() => editor.remove(`Delete the card "${version.title || id}"?`)}>
            Delete card
          </button>
          <span className={`save-status ${status?.kind ?? ''}`} role="status">
            {status?.text ?? (dirty ? 'Unsaved changes. Ctrl+S saves.' : '')}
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

/** Keywords and synonyms the Assistant matches questions against. Enter or comma adds one; a pasted list is split at its commas. */
function Keywords({ keywords, onChange }: { keywords: string[]; onChange: (keywords: string[]) => void }) {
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
      <label htmlFor="card-keywords">Keywords and synonyms</label>
      <ul>
        {keywords.map((word) => (
          <li key={word}>
            {word}
            <button
              type="button"
              aria-label={`Remove keyword ${word}`}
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
            placeholder={keywords.length === 0 ? 'e.g. blackout, power cut' : 'Add another'}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={add}
          />
        </li>
      </ul>
    </div>
  );
}
