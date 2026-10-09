/** When something was saved or deleted, as history and the deleted-items list show it. */
export const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** A language as the Studio names it, e.g. `Czech (cs)`; an unknown code as itself. */
export function languageName(code: string): string {
  let name: string | undefined;
  try {
    name = languageNames.of(code);
  } catch {
    name = undefined;
  }
  return name && name !== code ? `${name} (${code})` : code;
}
