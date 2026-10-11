/** When something was saved or deleted, as history and the deleted-items list show it. */
export const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** A calendar day, e.g. a card's Verified on date. */
const days = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

/** `YYYY-MM-DD` as the Studio shows a day. */
export function formatDay(day: string): string {
  return days.format(new Date(`${day}T00:00:00Z`));
}

let languageNames = displayNames('en');

function displayNames(language: string): Intl.DisplayNames {
  try {
    return new Intl.DisplayNames([language, 'en'], { type: 'language' });
  } catch {
    return new Intl.DisplayNames(['en'], { type: 'language' });
  }
}

/** Languages are named in the Studio language; set by the Studio's texts. */
export function setDisplayLanguage(language: string) {
  languageNames = displayNames(language);
}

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
