'use client';

import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { useEffect, useState } from 'react';
import { GalleryDialog, GalleryNode, ImageDialog, ImageNode, VideoDialog, VideoNode } from './EmbedNodes';
import { cx } from '@trieagle/ui';
import { sanitizeArticleBody } from '@trieagle/validation';
import { isSafeHref, SAFE_HREF_MESSAGE } from '@trieagle/shared';

/**
 * Article body editor. The extension set mirrors the server's allow-list exactly
 * (paragraph, H2/H3, lists, quote, rule, bold, italic, web/mailto/tel/site links), so what an
 * editor can produce is always accepted and safe to render. Native IME input means
 * Hindi (Devanagari) typing and pasting Unicode text work as in any text field.
 */
export function RichTextEditor({
  value,
  onChange,
  language,
  editable,
  embeds = false,
}: {
  value: unknown;
  onChange: (doc: unknown) => void;
  language: 'en' | 'hi';
  editable: boolean;
  /** Allow embedded videos, images and galleries (articles). */
  embeds?: boolean;
}) {
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false, strike: false }),
      Link.configure({ openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto', 'tel'], HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null } }),
      ...(embeds ? [VideoNode, ImageNode, GalleryNode] : []),
    ],
    content: (value as object) ?? { type: 'doc', content: [] },
    editorProps: {
      attributes: {
        lang: language,
        'aria-label': language === 'hi' ? 'लेख का मुख्य भाग' : 'Article body',
        class: cx('tt-prose min-h-[360px] px-5 py-4 font-serif focus:outline-none', language === 'hi' ? 'text-[18px] leading-[1.85]' : 'text-[17px] leading-[1.7]'),
      },
    },
    // Same canonical form the server stores, so saved documents never look edited.
    onUpdate: ({ editor }) => onChange(sanitizeArticleBody(editor.getJSON())),
  });

  useEffect(() => {
    // emitUpdate=false: toggling editability is not a content change.
    editor?.setEditable(editable, false);
  }, [editor, editable]);

  return (
    <div className={cx('border border-border bg-paper', !editable && 'bg-warm')}>
      {editable && editor && <Toolbar editor={editor} embeds={embeds} language={language} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor, embeds, language }: { editor: Editor; embeds: boolean; language: 'en' | 'hi' }) {
  const [dialog, setDialog] = useState<'video' | 'image' | 'gallery' | null>(null);
  const insert = (node: { type: string; attrs: Record<string, unknown> }) => editor.chain().focus().insertContent(node).run();
  const btn = (label: string, active: boolean, run: () => void, title: string) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={cx('h-8 min-w-8 rounded-xs px-2 text-[13px] font-semibold', active ? 'bg-navy-solid text-white' : 'text-ink hover:bg-neutral-50')}
    >
      {label}
    </button>
  );
  const setLink = () => {
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link (https://…, mailto:, tel: or a page on this site such as /en/contact)', prev ?? 'https://');
    if (url === null) return;
    if (!url.trim()) return editor.chain().focus().unsetLink().run();
    if (!isSafeHref(url.trim())) return window.alert(SAFE_HREF_MESSAGE);
    editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
  };
  return (
    <div role="toolbar" aria-label="Formatting" className="sticky top-14 z-10 flex flex-wrap gap-0.5 border-b border-border bg-paper px-2 py-1.5">
      {btn('B', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), 'Bold')}
      {btn('I', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), 'Italic')}
      {btn('H2', editor.isActive('heading', { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), 'Section heading')}
      {btn('H3', editor.isActive('heading', { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run(), 'Sub-heading')}
      {btn('• List', editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), 'Bulleted list')}
      {btn('1. List', editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), 'Numbered list')}
      {btn('“ Quote', editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run(), 'Block quote')}
      {btn('Link', editor.isActive('link'), setLink, 'Insert link')}
      {btn('—', false, () => editor.chain().focus().setHorizontalRule().run(), 'Divider')}
      {embeds && (
        <>
          <span className="mx-1 w-px bg-border" />
          {btn('▶ Video', false, () => setDialog('video'), 'Add video')}
          {btn('🖼 Image', false, () => setDialog('image'), 'Add image')}
          {btn('▦ Gallery', false, () => setDialog('gallery'), 'Add photo gallery')}
          <VideoDialog open={dialog === 'video'} onClose={() => setDialog(null)} onInsert={insert} language={language} />
          <ImageDialog open={dialog === 'image'} onClose={() => setDialog(null)} onInsert={insert} />
          <GalleryDialog open={dialog === 'gallery'} onClose={() => setDialog(null)} onInsert={insert} language={language} />
        </>
      )}
      <span className="mx-1 w-px bg-border" />
      {btn('Undo', false, () => editor.chain().focus().undo().run(), 'Undo')}
      {btn('Redo', false, () => editor.chain().focus().redo().run(), 'Redo')}
    </div>
  );
}
