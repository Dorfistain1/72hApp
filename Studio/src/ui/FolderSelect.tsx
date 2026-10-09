import { useT } from './texts';

/** A topic folder as the folder pickers list it. */
export interface FolderOption {
  id: string;
  name: string;
  /** Folder names from the outermost, joined with ` / `. */
  path: string;
  /** Ids of the folders holding this one, outermost first. */
  ancestors: string[];
}

/** Picks where an item goes: directly under Knowledge Cards or into a topic folder. `exclude` hides a folder and everything inside it. */
export function FolderSelect({
  id,
  folders,
  value,
  onChange,
  exclude,
}: {
  id: string;
  folders: FolderOption[];
  value: string | null;
  onChange: (folder: string | null) => void;
  exclude?: string;
}) {
  const t = useT();
  const root = t('studio.tree.cards');
  const choices = exclude === undefined ? folders : folders.filter((f) => f.id !== exclude && !f.ancestors.includes(exclude));
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}>
      <option value="">{root}</option>
      {choices.map((f) => (
        <option key={f.id} value={f.id}>
          {root} / {f.path}
        </option>
      ))}
    </select>
  );
}
