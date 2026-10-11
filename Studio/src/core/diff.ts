import type { CardSource, ItemContent } from './knowledgeBase';

/** One line of a field's difference between two versions. */
export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** A field that differs between two versions of an item, compared line by line. */
export interface FieldChange {
  /** The field as the editor labels it, e.g. `Body (cs)`. */
  field: string;
  lines: DiffLine[];
}

/**
 * The fields that differ between an older and a newer version of an item.
 * `folderName` names a topic folder id; without it, ids are shown.
 */
export function diffVersions(
  older: ItemContent,
  newer: ItemContent,
  folderName: (id: string) => string | undefined = () => undefined,
): FieldChange[] {
  const before = new Map(fields(older, folderName));
  const after = fields(newer, folderName);
  const labels = [...new Set([...before.keys(), ...after.map(([label]) => label)])];
  const afterMap = new Map(after);
  return labels.flatMap((field) => {
    const a = before.get(field) ?? '';
    const b = afterMap.get(field) ?? '';
    return a === b ? [] : [{ field, lines: diffLines(lines(a), lines(b)) }];
  });
}

/** An item's content as labelled text fields, in the order the editor shows them. */
function fields(content: ItemContent, folderName: (id: string) => string | undefined): [string, string][] {
  const folder = (id: string | null) => (id === null ? 'Knowledge Cards' : (folderName(id) ?? id));
  switch (content.type) {
    case 'folder':
      return [
        ['Name', content.name],
        ['Folder', folder(content.parent)],
      ];
    case 'card':
      return [
        ['Folder', folder(content.folder)],
        ['Tip', content.isTip ? 'yes' : 'no'],
        ['Images', content.images.join('\n')],
        // One line per Source, so adding, removing and reordering show line by line.
        ['Sources', (content.sources ?? []).map(sourceLine).join('\n')],
        ['Verified on', content.verifiedOn ?? ''],
        ...Object.entries(content.versions).flatMap(([language, v]): [string, string][] => [
          [`Title (${language})`, v.title],
          ...(v.workInProgress ? [[`Work in progress (${language})`, 'yes'] as [string, string]] : []),
          [`Keywords (${language})`, v.keywords.join('\n')],
          [`Body (${language})`, v.body],
          ...Object.entries(v.needTexts ?? {}).map(([need, text]): [string, string] => [`Need text "${need}" (${language})`, text]),
        ]),
      ];
    case 'appText':
      return [
        ['Key', content.key],
        ...Object.entries(content.texts).map(([language, text]): [string, string] => [`Text (${language})`, text]),
      ];
    case 'assistantInstructions':
      return Object.entries(content.texts).map(([language, text]): [string, string] => [`Text (${language})`, text]);
    case 'image':
      return [
        ['Name', content.name],
        ['File', content.url],
        ...Object.entries(content.description).map(([language, text]): [string, string] => [`Description (${language})`, text]),
      ];
    case 'need':
      return [
        ...Object.entries(content.name).map(([language, text]): [string, string] => [`Name (${language})`, text]),
        ...Object.entries(content.description).map(([language, text]): [string, string] => [`Description (${language})`, text]),
      ];
    case 'languages':
      return [
        ['Languages', content.languages.join('\n')],
        ['Fallback Language', content.fallback],
      ];
  }
}

/** A Source as one line: its label per language, then its web address. */
function sourceLine(source: CardSource): string {
  return [...Object.entries(source.label).map(([language, label]) => `${language}: ${label}`), ...(source.url ? [source.url] : [])].join(' · ');
}

function lines(text: string): string[] {
  return text === '' ? [] : text.split('\n');
}

/** Longest-common-subsequence line diff; where lines changed, the removed ones come first. */
function diffLines(a: string[], b: string[]): DiffLine[] {
  const common: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i++] });
      j++;
    } else if (j >= b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) {
      out.push({ kind: 'removed', text: a[i++] });
    } else {
      out.push({ kind: 'added', text: b[j++] });
    }
  }
  return out;
}
