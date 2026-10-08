import type { AppTextContent, AssistantInstructionsContent, ItemContent } from '../core';
import { EDITING_LANGUAGE } from './CardEditor';
import { ConflictPanel } from './ConflictPanel';
import { HistoryPanel } from './HistoryPanel';
import { useItemEditor } from './useItemEditor';

type TextsContent = AssistantInstructionsContent | AppTextContent;

const isTexts = (c: ItemContent): c is TextsContent => c.type === 'assistantInstructions' || c.type === 'appText';

/** The Assistant Instructions or one App Text: a text per language, saved with history. */
export function TextsEditor({
  id,
  onSaved,
  onDeleted,
  onDirtyChange,
}: {
  id: string;
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const editor = useItemEditor({ id, accepts: isTexts, onSaved, onDeleted, onDirtyChange });
  const { item, content, dirty, status, conflict, combining, save, saveOnShortcut } = editor;

  if (!item || !content) {
    return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">Opening…</p>;
  }

  const isInstructions = content.type === 'assistantInstructions';
  const text = content.texts[EDITING_LANGUAGE] ?? '';

  return (
    <div className="card-editor" onKeyDown={saveOnShortcut}>
      <div className="card-column">
        <section className="card-sheet item-sheet" lang={EDITING_LANGUAGE}>
          {!isInstructions && <p className="card-place">App Text</p>}
          <h1 className="card-title">{isInstructions ? 'Assistant Instructions' : <code>{content.key}</code>}</h1>
          <label htmlFor="item-text" className="item-label">
            {isInstructions ? 'How the Assistant answers Citizens' : 'Wording shown in the app'}
          </label>
          <textarea
            id="item-text"
            className={isInstructions ? 'item-text long' : 'item-text'}
            value={text}
            onChange={(e) => {
              const value = e.target.value;
              editor.edit((c) => ({ ...c, texts: { ...c.texts, [EDITING_LANGUAGE]: value } }));
            }}
          />
        </section>
        {conflict && (
          <ConflictPanel
            conflict={conflict}
            mine={content}
            combining={combining}
            busy={status?.kind === 'saving'}
            folderName={() => undefined}
            onResolve={(choice) => void editor.resolve(choice)}
          />
        )}
        <div className="card-actions">
          <button type="button" className="primary" disabled={!editor.canSave} onClick={save}>
            Save
          </button>
          {content.type === 'appText' && (
            <button type="button" className="danger" onClick={() => editor.remove(`Delete the App Text "${content.key}"?`)}>
              Delete App Text
            </button>
          )}
          <span className={`save-status ${status?.kind ?? ''}`} role="status">
            {status?.text ?? (dirty ? 'Unsaved changes. Ctrl+S saves.' : '')}
          </span>
        </div>
      </div>
      <HistoryPanel id={id} version={item.version} folderName={() => undefined} dirty={dirty} onRestored={editor.restored} />
    </div>
  );
}
