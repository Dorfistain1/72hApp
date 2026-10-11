// A Release as one readable HTML file, for the city or IZS: its cards by folder, with their Sources,
// Verified on dates and images. Built from the Release's snapshot only, so it never changes.
import { Marked, type Tokens } from 'marked';
import type { StudioTextKey } from './builtInStudioTexts';
import { cardChecks, todayIso, type CardCheck } from './cardChecks';
import type { Language } from './knowledgeBase';
import { isWebAddress, type Snapshot, type SnapshotCard } from './snapshot';

export interface ReleaseDocumentOptions {
  /** The language the document is in; a card without it is written in the Fallback Language. */
  language: Language;
  /** When the Release was cut: its date, and the day its cards' checks are as of (local calendar, as when cutting). */
  cutAt: Date;
  /** The Studio's wording of `key` in `language`. */
  wording: (key: StudioTextKey, values?: Record<string, string | number>) => string;
}

/** The whole document, `<!doctype html>` to `</html>`, with images linked by their addresses. */
export function releaseDocument(snapshot: Snapshot, { language, cutAt, wording }: ReleaseDocumentOptions): string {
  const number = snapshot.releaseNumber ?? 0;
  const days = new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' });
  const day = (iso: string) => days.format(new Date(`${iso}T00:00:00Z`));
  const cutDay = todayIso(cutAt);
  /** `texts` in the chosen language, else the Fallback Language, else any; a blank one counts as missing. */
  const inLanguage = <T,>(texts: Record<Language, T>, filled: (t: T) => boolean): [T, Language] | undefined => {
    for (const l of [language, snapshot.fallbackLanguage, ...Object.keys(texts)]) if (texts[l] !== undefined && filled(texts[l])) return [texts[l], l];
    return undefined;
  };
  const text = (texts: Record<Language, string>) => inLanguage(texts, (t) => t.trim() !== '')?.[0] ?? '';
  const version = (card: SnapshotCard) => inLanguage(card.versions, (v) => v.title.trim() !== '')!;
  const images = new Map(snapshot.images.map((i) => [i.id, i]));
  const collator = new Intl.Collator(language, { sensitivity: 'base' });

  const checkWords: Record<CardCheck, string> = {
    noSource: wording('studio.tree.checkNoSource'),
    notVerified: wording('studio.tree.checkNotVerified'),
  };

  function cardHtml(card: SnapshotCard): string {
    const [written, writtenIn] = version(card);
    const checks = cardChecks(card, cutDay);
    const marks = [
      card.isTip ? `<span class="tip">${escape(wording('studio.publisher.export.tip'))}</span>` : '',
      writtenIn !== language
        ? `<span class="language">${escape(wording('studio.publisher.export.inLanguage', { language: languageName(writtenIn, language) }))}</span>`
        : '',
    ].join('');
    const figures = card.images
      .flatMap((id) => {
        const image = images.get(id);
        if (!image) return [];
        const description = escape(text(image.description));
        return [`<figure><img src="${escape(image.url)}" alt="${description}">${description ? `<figcaption>${description}</figcaption>` : ''}</figure>`];
      })
      .join('\n');
    const needTexts = snapshot.needs
      .flatMap((need) => {
        const body = written.needTexts?.[need.id];
        return body ? [`<section class="need"><h4>${escape(text(need.name))}</h4>\n${markdown(body)}</section>`] : [];
      })
      .join('\n');
    const sources = card.sources.length
      ? `<h4>${escape(wording('studio.card.sources'))}</h4>\n<ul class="sources">${card.sources
          .map((s) => `<li>${escape(text(s.label))}${s.url ? ` <a href="${escape(s.url)}">${escape(s.url)}</a>` : ''}</li>`)
          .join('')}</ul>`
      : `<p class="meta">${escape(wording('studio.publisher.export.noSources'))}</p>`;
    const verified = card.verifiedOn
      ? wording('studio.publisher.export.verifiedOn', { date: day(card.verifiedOn) })
      : wording('studio.publisher.export.notVerified');
    const toCheck = checks.length
      ? `<p class="check">${escape(wording('studio.publisher.export.toCheck', { what: checks.map((c) => checkWords[c]).join(', ') }))}</p>`
      : '';
    return [
      `<article id="card-${escape(card.id)}"${checks.length ? ' class="to-check"' : ''}>`,
      `<h3>${escape(written.title)}${marks}</h3>`,
      toCheck,
      markdown(written.body),
      figures,
      needTexts,
      sources,
      `<p class="meta">${escape(verified)}</p>`,
      '</article>',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const titles = new Map(snapshot.cards.map((c) => [c.id, version(c)[0].title]));
  const folders = new Map<string, SnapshotCard[]>();
  for (const card of [...snapshot.cards].sort((a, b) => compareFolders(a.folder, b.folder, collator) || collator.compare(titles.get(a.id)!, titles.get(b.id)!))) {
    const name = card.folder.length ? card.folder.join(' / ') : wording('studio.tree.cards');
    if (!folders.has(name)) folders.set(name, []);
    folders.get(name)!.push(card);
  }
  const heading = wording('studio.publisher.export.title', { number });
  const body = [...folders].map(([name, cards]) => `<section>\n<h2>${escape(name)}</h2>\n${cards.map(cardHtml).join('\n')}\n</section>`).join('\n');

  return `<!doctype html>
<html lang="${escape(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(heading)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${escape(heading)}</h1>
<p>${escape(wording('studio.publisher.export.cut', { number, date: new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(cutAt) }))}</p>
<p>${escape(wording('studio.publisher.export.intro'))}</p>
${body}
</body>
</html>
`;
}

/** Cards right under Knowledge Cards first, then folder by folder, each before its subfolders. */
function compareFolders(a: string[], b: string[], collator: Intl.Collator): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = collator.compare(a[i], b[i]);
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

/** `cs` named in `language`, e.g. `čeština (cs)`. */
function languageName(code: Language, language: Language): string {
  try {
    const name = new Intl.DisplayNames([language, 'en'], { type: 'language' }).of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

// Card bodies are markdown written in the Studio's editor. HTML in them is shown as text, links only
// to http(s) addresses, and markdown images only by their alt text: nothing in a card runs or loads.
const marked = new Marked({
  async: false,
  renderer: {
    html: ({ text }: Tokens.HTML | Tokens.Tag) => escape(text),
    link({ href, tokens }: Tokens.Link) {
      const label = this.parser.parseInline(tokens);
      return isWebAddress(href) ? `<a href="${escape(href)}">${label}</a>` : label;
    },
    image: ({ text }: Tokens.Image) => escape(text),
  },
});

function markdown(text: string): string {
  return marked.parse(text, { async: false });
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const STYLE = `
body { font: 16px/1.5 system-ui, sans-serif; max-width: 48rem; margin: 2rem auto; padding: 0 1rem; color: #1a1a1a; background: #fff; }
h2 { margin-top: 2.5rem; border-bottom: 2px solid #ccc; }
article { margin: 1.5rem 0; padding: 0 0 1rem 1rem; border-left: 4px solid #ddd; page-break-inside: avoid; }
article.to-check { border-left-color: #c77700; }
h3 span { font-size: .75rem; font-weight: normal; margin-left: .5rem; padding: .1rem .4rem; border-radius: .25rem; background: #e8e8e8; }
h3 .tip { background: #d7ecd9; }
.check { color: #8a4f00; font-weight: bold; }
.meta { color: #555; font-size: .9rem; }
.need { margin: 1rem 0; padding: .25rem 1rem; background: #f3f0fa; }
figure { margin: 1rem 0; }
img { max-width: 100%; max-height: 20rem; }
figcaption { color: #555; font-size: .9rem; }
a { word-break: break-all; }
`;
