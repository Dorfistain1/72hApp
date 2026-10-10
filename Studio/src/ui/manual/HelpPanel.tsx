import { Fragment, type ReactNode } from 'react';
import { cs } from './cs';
import { en } from './en';
import type { Block, Manual } from './types';

/** The manual in the Studio language: Czech for `cs`, English for any other language. */
function manualIn(language: string): Manual {
  return language === 'cs' ? cs : en;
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
  const src = `/manual/${block.img}.png`;
  return (
    <figure className={block.phone ? 'manual-figure phone' : 'manual-figure'}>
      <a href={src} target="_blank" rel="noreferrer">
        <img src={src} alt={block.alt} loading="lazy" />
      </a>
      {block.caption && <figcaption>{inline(block.caption)}</figcaption>}
    </figure>
  );
}

/** The team manual: how to use the Studio and the dev app. Publisher sections only for Publishers. */
export function HelpPanel({ language, isPublisher }: { language: string; isPublisher: boolean }) {
  const manual = manualIn(language);
  const sections = manual.sections.filter((s) => isPublisher || !s.publisher);
  const firstPublisher = sections.findIndex((s) => s.publisher);

  return (
    <article className="manual">
      <h1>{manual.title}</h1>
      <p className="manual-intro">{manual.intro}</p>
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
  );
}
