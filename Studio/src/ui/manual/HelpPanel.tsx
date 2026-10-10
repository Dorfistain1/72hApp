import { Fragment, useState, type ReactNode } from 'react';
import { cs } from './cs';
import { en } from './en';
import type { Block, Manual } from './types';

/** The pictures, by name; built with a content hash in the file name, so a retaken one is never shown from a cache. */
const pictures = Object.fromEntries(
  Object.entries(import.meta.glob<string>('./img/*.png', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [
    path.slice('./img/'.length, -'.png'.length),
    url,
  ]),
);

type ManualLanguage = 'cs' | 'en';

const manuals: Record<ManualLanguage, Manual> = { cs, en };
/** Each manual's name for itself, for the switch. */
const names: Record<ManualLanguage, string> = { cs: 'Čeština', en: 'English' };
const STORED = 'studio.manualLanguage';

/** The language last picked on the switch, else Czech for the Studio language `cs`, else English. */
function startLanguage(studioLanguage: string): ManualLanguage {
  try {
    const stored = localStorage.getItem(STORED);
    if (stored === 'cs' || stored === 'en') return stored;
  } catch {
    // No storage (private window): the Studio language decides.
  }
  return studioLanguage === 'cs' ? 'cs' : 'en';
}

/** `**bold**` in a manual text. */
function inline(text: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));
}

function BlockView({ block }: { block: Block }) {
  if ('p' in block) return <p>{inline(block.p)}</p>;
  if ('note' in block) return <p className="manual-note">{inline(block.note)}</p>;
  if ('steps' in block)
    return (
      <ol>
        {block.steps.map((s, i) => (
          <li key={i}>{inline(s)}</li>
        ))}
      </ol>
    );
  if ('list' in block)
    return (
      <ul>
        {block.list.map((s, i) => (
          <li key={i}>{inline(s)}</li>
        ))}
      </ul>
    );
  const src = pictures[block.img];
  return (
    <figure className={block.phone ? 'manual-figure phone' : 'manual-figure'}>
      <a href={src} target="_blank" rel="noreferrer">
        <img src={src} alt={block.alt} loading="lazy" />
      </a>
      {block.caption && <figcaption>{inline(block.caption)}</figcaption>}
    </figure>
  );
}

/**
 * The team manual: how to use the Studio and the dev app, in Czech or English (a switch at the top, starting from the
 * Studio language). Publisher sections only for Publishers.
 */
export function HelpPanel({ language, isPublisher }: { language: string; isPublisher: boolean }) {
  const [shown, setShown] = useState<ManualLanguage>(() => startLanguage(language));
  const manual = manuals[shown];

  function show(next: ManualLanguage) {
    setShown(next);
    try {
      localStorage.setItem(STORED, next);
    } catch {
      // Not remembered; it still switches.
    }
  }
  const sections = manual.sections.filter((s) => isPublisher || !s.publisher);
  const firstPublisher = sections.findIndex((s) => s.publisher);

  return (
    <div className="manual" lang={shown}>
      <header className="manual-head">
        <div className="manual-languages" role="group" aria-label="Language / Jazyk">
          {(['cs', 'en'] as const).map((l) => (
            <button key={l} type="button" lang={l} aria-pressed={l === shown} onClick={() => show(l)}>
              {names[l]}
            </button>
          ))}
        </div>
        <h1>{manual.title}</h1>
        <p className="manual-intro">{manual.intro}</p>
      </header>
      <nav className="manual-contents" aria-label={manual.contents}>
        <h2>{manual.contents}</h2>
        <ol>
          {sections.map((s) => (
            <li key={s.id} className={s.publisher ? 'publisher' : undefined}>
              <a href={`#manual-${s.id}`}>{s.title}</a>
            </li>
          ))}
        </ol>
      </nav>
      <article className="manual-body">
        {sections.map((s, i) => (
          <section key={s.id} id={`manual-${s.id}`}>
            {i === firstPublisher && <p className="manual-publisher-part">{manual.forPublishers}</p>}
            <h2>{s.title}</h2>
            {s.blocks.map((b, j) => (
              <BlockView key={j} block={b} />
            ))}
          </section>
        ))}
      </article>
    </div>
  );
}
