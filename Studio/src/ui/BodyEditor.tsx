import { Markdown } from '@tiptap/markdown';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { createPortal } from 'react-dom';
import { useT } from './texts';

/** The formatting tools as pictures, as in a word processor; their names are their labels and tooltips. */
const ICONS = {
  bold: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M6 4h5a3.25 3.25 0 0 1 0 6.5H6zM6 10.5h6a3.25 3.25 0 0 1 0 6.5H6z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
    </svg>
  ),
  italic: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M8.5 4h6M5.5 16h6M11.5 4l-3 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  heading: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 4v12M12 4v12M4 10h8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M14.5 12.2a1.6 1.6 0 1 1 2.8 1.1L14.5 16.5h3.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  bullets: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="4" cy="5" r="1.6" fill="currentColor" />
      <circle cx="4" cy="10" r="1.6" fill="currentColor" />
      <circle cx="4" cy="15" r="1.6" fill="currentColor" />
      <path d="M8 5h9M8 10h9M8 15h9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
  steps: (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M2.6 3.4 4 2.6v4.6M2.6 7.2h2.8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2.6 11a1.3 1.3 0 1 1 2.3.9l-2.3 2.6h2.8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8 5h9M8 12.5h9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  ),
};

/** Empty paragraphs come out as `&nbsp;` lines; they carry no guidance, so they are dropped. */
function cleanMarkdown(markdown: string): string {
  return markdown
    .replace(/^&nbsp;$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The visual editor of a card's body; reads and writes markdown. Remount it (new `key`) to load other content.
 * `dockTools`: the formatting tools dock one by one in a stack, `into`; an invisible copy keeps their place above the text.
 */
export function BodyEditor({
  markdown,
  onChange,
  dockTools,
  label,
}: {
  markdown: string;
  onChange: (markdown: string) => void;
  dockTools?: { into: HTMLElement | null };
  /** What the text is, for screen readers; the card's body when absent. */
  label?: string;
}) {
  const t = useT();
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ code: false, codeBlock: false, link: false, underline: false, strike: false }),
      Markdown,
    ],
    content: markdown,
    contentType: 'markdown',
    editorProps: { attributes: { class: 'body-text', 'aria-label': label ?? t('studio.body.label') } },
    onUpdate: ({ editor }) => onChange(cleanMarkdown(editor.getMarkdown())),
  });

  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      heading: editor.isActive('heading', { level: 2 }),
      bullets: editor.isActive('bulletList'),
      steps: editor.isActive('orderedList'),
    }),
  });

  const tools = [
    { label: t('studio.body.bold'), icon: ICONS.bold, on: active.bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: t('studio.body.italic'), icon: ICONS.italic, on: active.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { label: t('studio.body.heading'), icon: ICONS.heading, on: active.heading, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { label: t('studio.body.bullets'), icon: ICONS.bullets, on: active.bullets, run: () => editor.chain().focus().toggleBulletList().run() },
    { label: t('studio.body.steps'), icon: ICONS.steps, on: active.steps, run: () => editor.chain().focus().toggleOrderedList().run() },
  ];

  const button = (tool: (typeof tools)[number]) => (
    <button type="button" className="tool" aria-pressed={tool.on} aria-label={tool.label} title={tool.label} onClick={tool.run}>
      {tool.icon}
    </button>
  );

  return (
    <div className="body-editor">
      {dockTools ? (
        <>
          {/* Each tool docks on its own, stacking up in the rail. */}
          <div className="body-tools dock-ghost" data-dock-collapse inert aria-hidden="true">
            {tools.map((tool, i) => (
              <span key={tool.label} data-dock-ghost={`tool-${i}`}>
                {button(tool)}
              </span>
            ))}
          </div>
          {dockTools.into &&
            createPortal(
              <div className="body-tools docked" role="toolbar" aria-label={t('studio.body.formatting')}>
                {tools.map((tool, i) => (
                  <div key={tool.label} data-dock-item={`tool-${i}`}>
                    <div className="dock-move">{button(tool)}</div>
                  </div>
                ))}
              </div>,
              dockTools.into,
            )}
        </>
      ) : (
        <div className="body-tools" role="toolbar" aria-label={t('studio.body.formatting')}>
          {tools.map((tool) => (
            <span key={tool.label}>{button(tool)}</span>
          ))}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}

/** A card's body shown as the Citizen reads it, not editable. Remount it (new `key`) to show other content. */
export function BodyView({ markdown }: { markdown: string }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ code: false, codeBlock: false, link: false, underline: false, strike: false }), Markdown],
    content: markdown,
    contentType: 'markdown',
    editable: false,
    editorProps: { attributes: { class: 'body-text' } },
  });
  return <EditorContent editor={editor} />;
}
