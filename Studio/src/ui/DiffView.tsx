import type { FieldChange } from '../core';

/**
 * Fields that differ, line by line. `removed` and `added` name each side for screen readers,
 * e.g. "removed" and "added" in history, "theirs" and "yours" in a save conflict.
 */
export function DiffView({
  changes,
  removed = 'removed',
  added = 'added',
}: {
  changes: FieldChange[];
  removed?: string;
  added?: string;
}) {
  const label = { same: '', removed: `${removed}: `, added: `${added}: ` };
  return (
    <>
      {changes.map((change) => (
        <div key={change.field} className="diff">
          <h3>{change.field}</h3>
          <div className="diff-lines">
            {change.lines.map((line, n) => (
              <div key={n} className={`diff-${line.kind}`}>
                <span className="visually-hidden">{label[line.kind]}</span>
                {line.text || ' '}
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
