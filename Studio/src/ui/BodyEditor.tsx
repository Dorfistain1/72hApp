import { Markdown } from '@tiptap/markdown';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useT } from './texts';

/** Empty paragraphs come out as `&nbsp;` lines; they carry no guidance, so they are dropped. */
function cleanMarkdown(markdown: string): string {
  return markdown
    .replace(/^&nbsp;$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The visual editor of a card's body; reads and writes markdown. Remount it (new `key`) to load other content. */
export function BodyEditor({ markdown, onChange }: { markdown: string; onChange: (markdown: string) => void }) {
  const t = useT();
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ code: false, codeBlock: false, link: false, underline: false, strike: false }),
      Markdown,
    ],
    content: markdown,
    contentType: 'markdown',
    editorProps: { attributes: { class: 'body-text', 'aria-label': t('studio.body.label') } },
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
    { label: t('studio.body.bold'), className: 'tool-bold', on: active.bold, run: () => editor.chain().focus().toggleBold().run() },
    { label: t('studio.body.italic'), className: 'tool-italic', on: active.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { label: t('studio.body.heading'), on: active.heading, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { label: t('studio.body.bullets'), on: active.bullets, run: () => editor.chain().focus().toggleBulletList().run() },
    { label: t('studio.body.steps'), on: active.steps, run: () => editor.chain().focus().toggleOrderedList().run() },
  ];

  return (
    <div className="body-editor">
      <div className="body-tools" role="toolbar" aria-label={t('studio.body.formatting')}>
        {tools.map((t) => (
          <button key={t.label} type="button" className={t.className} aria-pressed={t.on} onClick={t.run}>
            {t.label}
          </button>
        ))}
      </div>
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
