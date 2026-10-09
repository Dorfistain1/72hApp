import { useEffect, useState } from 'react';
import { allLanguages, imageIdOf, imageUsage, withText, type ImageContent, type ItemContent, type LanguageSettings } from '../core';
import { studio } from '../firebase';
import { ConflictPanel } from './ConflictPanel';
import { HistoryPanel } from './HistoryPanel';
import { TextsPerLanguage } from './TextsPerLanguage';
import { useItemEditor } from './useItemEditor';

const isImage = (c: ItemContent): c is ImageContent => c.type === 'image';

function needsName(image: ImageContent): string | null {
  return image.name.trim() === '' ? 'Give the image a name before saving.' : null;
}

/** An image of the Images section: its name, what it shows, and the cards showing it. */
export function ImageEditor({
  id,
  languages,
  onSaved,
  onDeleted,
  onDirtyChange,
  onOpenCard,
}: {
  id: string;
  languages: LanguageSettings;
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onOpenCard: (id: string) => void;
}) {
  const editor = useItemEditor({ id, accepts: isImage, validate: needsName, onSaved, onDeleted, onDirtyChange });
  const { item, content: image, dirty, status, conflict, combining, save, saveOnShortcut } = editor;
  const [usedBy, setUsedBy] = useState<{ id: string; title: string }[] | null>(null);

  useEffect(() => {
    imageUsage(studio, imageIdOf(id)).then(setUsedBy, () => setUsedBy(null));
  }, [id, item]);

  if (!item || !image) {
    return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">Opening image…</p>;
  }

  const shown = allLanguages(languages.languages, Object.keys(image.description));
  const description = image.description[languages.fallback] ?? Object.values(image.description)[0] ?? '';

  return (
    <div className="card-editor" onKeyDown={saveOnShortcut}>
      <div className="card-column">
        <section className="card-sheet item-sheet">
          <p className="card-place">Image</p>
          <img className="image-preview" src={image.url} alt={description} />
          <label htmlFor="image-name" className="item-label">
            Name in the Studio
          </label>
          <input
            id="image-name"
            className="image-name"
            value={image.name}
            onChange={(e) => {
              const name = e.target.value;
              editor.edit((c) => ({ ...c, name }));
            }}
          />
          <p className="item-label">What the image shows, read out to Citizens who cannot see it</p>
          <TextsPerLanguage
            id="image-description"
            texts={image.description}
            languages={shown}
            onChange={(language, text) => editor.edit((c) => ({ ...c, description: withText(c.description, language, text) }))}
          />
          <p className="item-label">Shown on</p>
          {usedBy && usedBy.length === 0 && <p className="hint">No card shows this image yet. Attach it in a card's Images.</p>}
          {usedBy && usedBy.length > 0 && (
            <ul className="image-usage">
              {usedBy.map((c) => (
                <li key={c.id}>
                  <button type="button" className="tree-add" onClick={() => onOpenCard(c.id)}>
                    {c.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {conflict && (
          <ConflictPanel
            conflict={conflict}
            mine={image}
            combining={combining}
            busy={status?.kind === 'saving'}
            folderName={() => undefined}
            onResolve={(choice) => void editor.resolve(choice)}
          />
        )}
        <div className="card-actions">
          <button type="button" className="primary" disabled={!editor.canSave} onClick={save}>
            Save image
          </button>
          <button type="button" className="danger" onClick={() => editor.remove(`Delete the image "${image.name}"?`)}>
            Delete image
          </button>
          <span className={`save-status ${status?.kind ?? ''}`} role="status">
            {status?.text ?? (dirty ? 'Unsaved changes. Ctrl+S saves.' : '')}
          </span>
        </div>
      </div>
      <HistoryPanel id={id} version={item.version} folderName={() => undefined} dirty={dirty} onRestored={editor.restored} />
    </div>
  );
}
