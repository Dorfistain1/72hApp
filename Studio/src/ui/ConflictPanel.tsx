import { diffVersions, type ItemContent, type SaveConflict } from '../core';
import { DiffView } from './DiffView';
import { when } from './format';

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
  const { theirs } = conflict;
  const changes = diffVersions(theirs.content, mine, folderName);
  return (
    <section className="conflict" aria-labelledby="conflict-title">
      <h2 id="conflict-title">
        {theirs.author} {theirs.deleted ? 'deleted' : 'saved'} this after you opened it
      </h2>
      <p className="conflict-when">
        {when.format(theirs.savedAt)}, version {theirs.version}. Your changes are not saved yet.
      </p>
      {combining ? (
        <p>
          Edit your version above until it holds what you want from both, then save it.
          {theirs.deleted && ' Saving brings the item back.'}
        </p>
      ) : (
        <p>Choose which version to keep, or combine them by hand.</p>
      )}
      <p className="conflict-legend">
        <span className="diff-removed">Only in their version</span>
        <span className="diff-added">Only in yours</span>
      </p>
      {changes.length === 0 ? (
        <p className="hint">Your version and theirs are now the same.</p>
      ) : (
        <DiffView changes={changes} removed="theirs" added="yours" />
      )}
      {!combining && (
        <div className="conflict-actions">
          <button type="button" disabled={busy} onClick={() => onResolve('mine')}>
            {theirs.deleted ? 'Keep mine (bring it back)' : 'Keep mine'}
          </button>
          <button type="button" disabled={busy} onClick={() => onResolve('theirs')}>
            {theirs.deleted ? 'Keep it deleted' : 'Keep theirs'}
          </button>
          <button type="button" disabled={busy} onClick={() => onResolve('combine')}>
            Combine by hand
          </button>
        </div>
      )}
    </section>
  );
}
