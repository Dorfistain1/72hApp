import { useCallback, useState } from 'react';
import { addItem, allLanguages, mergeNeed, withText, type ItemContent, type Language, type LanguageSettings, type NeedContent, type NeedNode } from '../core';
import { studio } from '../firebase';
import { ConflictPanel } from './ConflictPanel';
import { languageName } from './format';
import { HistoryPanel } from './HistoryPanel';
import { useStudioTexts, useT } from './texts';
import { TextsPerLanguage } from './TextsPerLanguage';
import { useItemEditor } from './useItemEditor';

/** The Needs page: every Need with its name and example profiles per language, and how many cards have text for it. */
export function NeedsPanel({
  needs,
  languages,
  onOpen,
  onAdded,
}: {
  needs: NeedNode[];
  languages: LanguageSettings;
  onOpen: (id: string) => void;
  onAdded: (id: string) => void;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const add = useAddNeed();

  async function addNeed() {
    setError(null);
    try {
      const id = await add();
      if (id) onAdded(id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="needs">
      <h1>{t('studio.topbar.needs')}</h1>
      <p className="hint">{t('studio.needs.intro')}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p>
        <button type="button" className="primary" onClick={() => void addNeed()}>
          {t('studio.needs.add')}
        </button>
      </p>
      {needs.length === 0 ? (
        <p className="hint">{t('studio.needs.none')}</p>
      ) : (
        <ul className="need-list">
          {needs.map((need) => (
            <li key={need.id}>
              <button type="button" className="need-open" onClick={() => onOpen(need.id)}>
                <strong>{need.title}</strong>
                <span className="hint">{t.count('studio.needs.cards', need.cards)}</span>
              </button>
              <dl>
                {allLanguages(languages.languages, [...Object.keys(need.name), ...Object.keys(need.description)]).map((l) => (
                  <div key={l} lang={l}>
                    <dt>
                      {languageName(l)}: {need.name[l]?.trim() || '—'}
                    </dt>
                    <dd className={need.description[l]?.trim() ? 'need-examples' : 'need-examples hint'}>
                      {need.description[l]?.trim() || t('studio.needs.noExamples')}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Asks for a name in the Studio language and adds a Need by it; the new Need's item id, or null when no name was given. */
export function useAddNeed(): () => Promise<string | null> {
  const { t, language } = useStudioTexts();
  return async () => {
    const name = window.prompt(t('studio.needs.addPrompt', { language: languageName(language) }))?.trim();
    if (!name) return null;
    return addItem(studio, { type: 'need', language, name });
  };
}

const isNeed = (c: ItemContent): c is NeedContent => c.type === 'need';

/**
 * One Need: its name and example profiles per language, saved with history. Any Author adds a name in a language
 * that has none yet; only Publishers rename a Need, merge it into another or delete it.
 */
export function NeedEditor({
  id,
  needs,
  languages,
  isPublisher,
  onBack,
  onSaved,
  onDeleted,
  onDirtyChange,
}: {
  id: string;
  needs: NeedNode[];
  languages: LanguageSettings;
  isPublisher: boolean;
  onBack: () => void;
  onSaved: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const validate = useCallback(
    (need: NeedContent) => (Object.values(need.name).some((n) => n.trim()) ? null : t('studio.needs.needsName')),
    [t],
  );
  const editor = useItemEditor({ id, accepts: isNeed, validate, onSaved, onDeleted, onDirtyChange });
  const { item, content, dirty, status, conflict, combining, save, saveOnShortcut } = editor;
  const [into, setInto] = useState('');
  const [mergeError, setMergeError] = useState<string | null>(null);

  if (!item || !content) {
    return status?.kind === 'error' ? <p className="error">{status.text}</p> : <p className="hint">{t('studio.common.opening')}</p>;
  }

  const shown = allLanguages(languages.languages, [...Object.keys(content.name), ...Object.keys(content.description)]);
  const node = needs.find((n) => n.id === id);
  const cards = node?.cards ?? 0;
  // A Need just added is listed only once the Draft has reloaded.
  const title = node?.title ?? Object.values(item.content.name).find((n) => n.trim()) ?? id;
  /** A name once saved is changed only by a Publisher; the rules refuse changing any saved one, even a blank. */
  const locked = (l: Language) => !isPublisher && l in item.content.name;
  const others = needs.filter((n) => n.id !== id);

  async function merge() {
    const target = others.find((n) => n.id === into);
    if (!target || !window.confirm(t.confirm('confirm.mergeNeed', { from: title, into: target.title, count: cards }))) return;
    setMergeError(null);
    try {
      await mergeNeed(studio, id, target.id);
      onDeleted();
    } catch (e) {
      setMergeError((e as Error).message);
    }
  }

  return (
    <div className="card-editor" onKeyDown={saveOnShortcut}>
      <div className="card-column">
        <p>
          <button type="button" className="quiet" onClick={onBack}>
            ← {t('studio.needs.back')}
          </button>
        </p>
        <section className="card-sheet item-sheet">
          <p className="card-place">
            {t('studio.needs.place')} · {t.count('studio.needs.cards', cards)}
          </p>
          <h1 className="card-title">{title}</h1>
          <fieldset className="need-names">
            <legend className="item-label">{t('studio.needs.name')}</legend>
            <p className="hint">{t('studio.needs.nameHint')}</p>
            {shown.map((l) => (
              <label key={l} className="item-row">
                <span>{languageName(l)}</span>
                <input
                  lang={l}
                  value={content.name[l] ?? ''}
                  readOnly={locked(l)}
                  title={locked(l) ? t('studio.needs.nameLocked') : undefined}
                  onChange={(e) => editor.edit((c) => ({ ...c, name: withText(c.name, l, e.target.value) }))}
                />
              </label>
            ))}
          </fieldset>
          <p className="item-label">{t('studio.needs.description')}</p>
          <p className="hint">{t('studio.needs.descriptionHint')}</p>
          <TextsPerLanguage
            id="need-description"
            texts={content.description}
            languages={shown}
            onChange={(language, text) => editor.edit((c) => ({ ...c, description: withText(c.description, language, text) }))}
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
          {isPublisher && (
            <button type="button" className="danger" onClick={() => editor.remove(t.confirm('confirm.deleteNeed', { name: title, count: cards }))}>
              {t('studio.publisher.needs.delete')}
            </button>
          )}
          <span className={`save-status ${status?.kind ?? ''}`} role="status">
            {status?.text ?? (dirty ? t('studio.common.unsaved') : '')}
          </span>
        </div>
        {isPublisher && others.length > 0 && (
          <section className="need-merge">
            <h2 className="item-label">{t('studio.publisher.needs.mergeInto')}</h2>
            <p className="hint">{t('studio.publisher.needs.mergeHint')}</p>
            {mergeError && (
              <p className="error" role="alert">
                {mergeError}
              </p>
            )}
            <div className="item-row">
              <select aria-label={t('studio.publisher.needs.mergeInto')} value={into} onChange={(e) => setInto(e.target.value)}>
                <option value="">{t('studio.card.chooseNeed')}</option>
                {others.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>
              {/* Unsaved edits would be lost with the merged Need. */}
              <button type="button" disabled={into === '' || dirty} onClick={() => void merge()}>
                {t('studio.publisher.needs.merge')}
              </button>
            </div>
          </section>
        )}
      </div>
      <HistoryPanel id={id} version={item.version} folderName={() => undefined} dirty={dirty} onRestored={editor.restored} />
    </div>
  );
}
