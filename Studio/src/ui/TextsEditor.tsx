import { allLanguages, textScope, withText, type AppTextContent, type AssistantInstructionsContent, type ItemContent, type LanguageSettings } from '../core';
import { ConflictPanel } from './ConflictPanel';
import { HistoryPanel } from './HistoryPanel';
import { useT } from './texts';
import { TextsPerLanguage } from './TextsPerLanguage';
import { useItemEditor } from './useItemEditor';

type TextsContent = AssistantInstructionsContent | AppTextContent;

const isTexts = (c: ItemContent): c is TextsContent => c.type === 'assistantInstructions' || c.type === 'appText';

/** The Assistant Instructions or one App Text: a text per language, saved with history. */
export function TextsEditor({
  id,
  languages,
  onSaved,
  onDeleted,
  onDirtyChange,
}: {
  id: string;
  languages: LanguageSettings;
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const editor = useItemEditor({ id, accepts: isTexts, onSaved, onDeleted, onDirtyChange });
  const { item, content, dirty, status, conflict, combining, save, saveOnShortcut } = editor;

  if (!item || !content) {
    return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">{t('studio.common.opening')}</p>;
  }

  const isInstructions = content.type === 'assistantInstructions';
  const shown = allLanguages(languages.languages, Object.keys(content.texts));

  return (
    <div className="card-editor" onKeyDown={saveOnShortcut}>
      <div className="card-column">
        <section className="card-sheet item-sheet">
          {!isInstructions && <p className="card-place">{t('studio.add.appText')}</p>}
          <h1 className="card-title">{isInstructions ? t('studio.tree.instructions') : <code>{content.key}</code>}</h1>
          <p className="item-label">{isInstructions
              ? t('studio.textsEditor.howAnswers')
              : t(textScope(content.key) === 'studio' ? 'studio.textsEditor.wordingStudio' : 'studio.textsEditor.wordingApp')}</p>
          <TextsPerLanguage
            id="item-text"
            texts={content.texts}
            languages={shown}
            long={isInstructions}
            onChange={(language, text) => editor.edit((c) => ({ ...c, texts: withText(c.texts, language, text) }))}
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
        <div className={dirty ? 'card-actions pending' : 'card-actions'}>
          <button type="button" className="primary" disabled={!editor.canSave} onClick={save}>
            {t('studio.common.save')}
          </button>
          {content.type === 'appText' && (
            <button type="button" className="danger" onClick={() => editor.remove(t.confirm('confirm.deleteAppText', { key: content.key }))}>
              {t('studio.textsEditor.delete')}
            </button>
          )}
          <span className={`save-status ${status?.kind ?? ''}`} role="status">
            {status?.text ?? (dirty ? t('studio.common.unsaved') : '')}
          </span>
        </div>
      </div>
      <HistoryPanel id={id} version={item.version} folderName={() => undefined} dirty={dirty} onRestored={editor.restored} />
    </div>
  );
}
