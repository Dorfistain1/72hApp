import { diffVersions, type ItemContent, type SaveConflict } from '../core';
import { DiffView } from './DiffView';
import { when } from './format';
import { useT } from './texts';

/**
 * A save refused because someone else saved the same item first: how their version and the Author's differ,
 * and the choice of keeping theirs, keeping one's own, or combining the two by hand in the editor.
 * `mine` is the working copy, so while combining the differences shrink as the Author brings in their changes.
 */
export function ConflictPanel({
  conflict,
  mine,
  combining,
  busy,
  folderName,
  onResolve,
}: {
  conflict: SaveConflict;
  mine: ItemContent;
  combining: boolean;
  busy: boolean;
  folderName: (id: string) => string | undefined;
  onResolve: (choice: 'mine' | 'theirs' | 'combine') => void;
}) {
  const t = useT();
  const { theirs } = conflict;
  const changes = diffVersions(theirs.content, mine, folderName);
  return (
    <section className="conflict" aria-labelledby="conflict-title">
      <h2 id="conflict-title">
        {t(theirs.deleted ? 'studio.conflict.deleted' : 'studio.conflict.saved', { author: theirs.author })}
      </h2>
      <p className="conflict-when">
        {t('studio.conflict.when', { when: when.format(theirs.savedAt), version: theirs.version })}
      </p>
      {combining ? (
        <p>{t(theirs.deleted ? 'studio.conflict.combiningDeleted' : 'studio.conflict.combining')}</p>
      ) : (
        <p>{t('studio.conflict.choose')}</p>
      )}
      <p className="conflict-legend">
        <span className="diff-removed">{t('studio.conflict.onlyTheirs')}</span>
        <span className="diff-added">{t('studio.conflict.onlyYours')}</span>
      </p>
      {changes.length === 0 ? (
        <p className="hint">{t('studio.conflict.same')}</p>
      ) : (
        <DiffView changes={changes} removed={t('studio.conflict.theirs')} added={t('studio.conflict.yours')} />
      )}
      {!combining && (
        <div className="conflict-actions">
          <button type="button" disabled={busy} onClick={() => onResolve('mine')}>
            {theirs.deleted ? t('studio.conflict.keepMineBack') : t('studio.conflict.keepMine')}
          </button>
          <button type="button" disabled={busy} onClick={() => onResolve('theirs')}>
            {theirs.deleted ? t('studio.conflict.keepDeleted') : t('studio.conflict.keepTheirs')}
          </button>
          <button type="button" disabled={busy} onClick={() => onResolve('combine')}>
            {t('studio.conflict.combine')}
          </button>
        </div>
      )}
    </section>
  );
}
