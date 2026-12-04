import { z } from 'zod';
import { isSafeHref, SAFE_HREF_MESSAGE } from '@trieagle/shared';

/**
 * Article body = a ProseMirror/TipTap JSON document restricted to an allow-list of nodes
 * and marks. Anything else (raw HTML, scripts, images by URL, unknown attributes) is
 * rejected, so stored bodies are safe to render on the website and in print.
 */
const MAX_TEXT_CHARS = 200_000;
const MAX_DEPTH = 12;

const safeHref = z.string().max(2048).refine(isSafeHref, SAFE_HREF_MESSAGE);

const markSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bold') }).strict(),
  z.object({ type: z.literal('italic') }).strict(),
  z
    .object({
      type: z.literal('link'),
      attrs: z.object({ href: safeHref }).passthrough().transform((a) => ({ href: a.href })),
    })
    .strict(),
]);

const textNode = z
  .object({ type: z.literal('text'), text: z.string().min(1).max(MAX_TEXT_CHARS), marks: z.array(markSchema).max(5).optional() })
  .strict();

type Node = { type: string; content?: Node[]; attrs?: Record<string, unknown>; text?: string; marks?: unknown[] };

const BLOCK_CHILDREN: Record<string, readonly string[]> = {
  doc: ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'video', 'image', 'gallery'],
  paragraph: ['text', 'hardBreak'],
  heading: ['text', 'hardBreak'],
  bulletList: ['listItem'],
  orderedList: ['listItem'],
  listItem: ['paragraph', 'bulletList', 'orderedList'],
  blockquote: ['paragraph'],
  horizontalRule: [],
  video: [],
  image: [],
  gallery: [],
  hardBreak: [],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const shortText = (max: number) => z.string().max(max).nullable().optional();
/**
 * Embedded media are references, never URLs or HTML: an uploaded or linked video (by id, or a
 * YouTube / Vimeo id), a library image or a photo gallery. The website resolves them at render
 * time and shows only what is published.
 */
const embedAttrs: Record<string, z.ZodTypeAny> = {
  video: z
    .object({
      videoId: z.string().regex(UUID).nullable().optional(),
      provider: z.enum(['YOUTUBE', 'VIMEO']).nullable().optional(),
      externalId: z.string().regex(/^[A-Za-z0-9_-]{6,20}$/).nullable().optional(),
      caption: shortText(300),
      credit: shortText(120),
    })
    .strict()
    .refine((a) => Boolean(a.videoId) !== Boolean(a.provider && a.externalId), 'A video needs either an uploaded video or a YouTube / Vimeo id'),
  image: z.object({ mediaId: z.string().regex(UUID), caption: shortText(300), credit: shortText(120) }).strict(),
  gallery: z.object({ galleryId: z.string().regex(UUID), caption: shortText(300) }).strict(),
};

function validateNode(node: unknown, parent: string, depth: number, ctx: z.RefinementCtx, path: (string | number)[]): void {
  if (depth > MAX_DEPTH) return void ctx.addIssue({ code: 'custom', message: 'Document nested too deeply', path });
  const n = node as Node;
  if (!n || typeof n !== 'object' || typeof n.type !== 'string') return void ctx.addIssue({ code: 'custom', message: 'Invalid node', path });
  const allowed = BLOCK_CHILDREN[parent] ?? [];
  if (!allowed.includes(n.type)) return void ctx.addIssue({ code: 'custom', message: `"${n.type}" is not allowed inside "${parent}"`, path });

  if (n.type === 'text') {
    const r = textNode.safeParse(n);
    if (!r.success) ctx.addIssue({ code: 'custom', message: r.error.issues[0]?.message ?? 'Invalid text', path });
    return;
  }
  const keys = Object.keys(n).filter((k) => !['type', 'content', 'attrs'].includes(k));
  if (keys.length) ctx.addIssue({ code: 'custom', message: `Unexpected properties on ${n.type}: ${keys.join(', ')}`, path });
  if (embedAttrs[n.type]) {
    const r = embedAttrs[n.type]!.safeParse(n.attrs ?? {});
    if (!r.success) ctx.addIssue({ code: 'custom', message: `${n.type}: ${r.error.issues[0]?.message ?? 'invalid'}`, path });
    if (n.content?.length) ctx.addIssue({ code: 'custom', message: `${n.type} cannot contain text`, path });
    return;
  }
  if (n.type === 'heading') {
    const level = n.attrs?.['level'];
    if (level !== 2 && level !== 3) ctx.addIssue({ code: 'custom', message: 'Headings must be level 2 or 3', path });
  } else if (n.type === 'orderedList') {
    const start = n.attrs?.['start'];
    if (start !== undefined && start !== null && !(Number.isInteger(start) && (start as number) >= 1 && (start as number) <= 999))
      ctx.addIssue({ code: 'custom', message: 'Invalid list start', path });
  } else if (n.attrs && Object.values(n.attrs).some((v) => v !== null && v !== undefined)) {
    // Editor extensions may emit null attrs (e.g. textAlign: null); any real value is rejected.
    ctx.addIssue({ code: 'custom', message: `Attributes are not allowed on ${n.type}`, path });
  }
  if (n.content !== undefined && !Array.isArray(n.content)) return void ctx.addIssue({ code: 'custom', message: `${n.type}.content must be a list`, path });
  (n.content ?? []).forEach((child, i) => validateNode(child, n.type, depth + 1, ctx, [...path, 'content', i]));
}

export const articleBodySchema = z
  .object({ type: z.literal('doc'), content: z.array(z.unknown()).max(5000) })
  .passthrough()
  .superRefine((doc, ctx) => doc.content.forEach((c, i) => validateNode(c, 'doc', 1, ctx, ['content', i])))
  .superRefine((doc, ctx) => {
    // bodyToPlainText is defensive, so this is safe even if structural issues were found above.
    if (bodyToPlainText(doc).length > MAX_TEXT_CHARS) ctx.addIssue({ code: 'custom', message: 'Article body is too long' });
  });

export type ArticleBody = { type: 'doc'; content: unknown[] };
export const EMPTY_BODY: ArticleBody = { type: 'doc', content: [] };

type CleanMark = { type: 'bold' } | { type: 'italic' } | { type: 'link'; attrs: { href: string } };
type CleanNode = { type: string; attrs?: Record<string, unknown>; content?: CleanNode[]; text?: string; marks?: CleanMark[] };

/**
 * Canonical form of a VALID body: only allow-listed properties survive. Link marks keep
 * only `href`; headings keep `level`; ordered lists keep `start` (when not 1); null
 * attributes and editor-specific extras (target, rel, class…) are dropped.
 *
 * The server stores exactly this, and the editor normalises its output with the same
 * function, so a document round-trips unchanged and never looks "edited".
 */
export function sanitizeArticleBody(doc: unknown): ArticleBody {
  const node = (n: Node): CleanNode => {
    if (n.type === 'text') {
      const marks = (Array.isArray(n.marks) ? n.marks : [])
        .map((m) => m as { type: string; attrs?: { href?: unknown } })
        .map((m): CleanMark | null =>
          m.type === 'bold' || m.type === 'italic' ? { type: m.type } : m.type === 'link' && typeof m.attrs?.href === 'string' ? { type: 'link', attrs: { href: m.attrs.href } } : null,
        )
        .filter((m): m is CleanMark => m !== null);
      return marks.length ? { type: 'text', text: n.text ?? '', marks } : { type: 'text', text: n.text ?? '' };
    }
    const out: CleanNode = { type: n.type };
    if (embedAttrs[n.type]) {
      const keep = n.type === 'video' ? ['videoId', 'provider', 'externalId', 'caption', 'credit'] : n.type === 'image' ? ['mediaId', 'caption', 'credit'] : ['galleryId', 'caption'];
      const attrs = Object.fromEntries(keep.map((k) => [k, n.attrs?.[k]]).filter(([, v]) => v !== null && v !== undefined && v !== ''));
      return { type: n.type, attrs };
    }
    if (n.type === 'heading') out.attrs = { level: Number(n.attrs?.['level']) };
    if (n.type === 'orderedList') {
      const start = n.attrs?.['start'];
      if (typeof start === 'number' && start !== 1) out.attrs = { start };
    }
    const kids = Array.isArray(n.content) ? n.content.filter((c) => c && typeof c === 'object') : [];
    if (kids.length) out.content = kids.map(node);
    return out;
  };
  const d = (doc ?? {}) as Node;
  return { type: 'doc', content: Array.isArray(d.content) ? d.content.filter((c) => c && typeof c === 'object').map(node) : [] };
}

/**
 * Plain-text projection: paragraphs separated by blank lines. Used for search, word count
 * and compliance scans. Defensive: tolerates malformed input (never throws).
 */
export function bodyToPlainText(doc: unknown): string {
  const blocks: string[] = [];
  const kids = (n: Node): Node[] => (Array.isArray(n?.content) ? n.content.filter((c) => c && typeof c === 'object') : []);
  const inline = (n: Node): string =>
    n.type === 'text' ? (typeof n.text === 'string' ? n.text : '') : n.type === 'hardBreak' ? '\n' : kids(n).map(inline).join('');
  const walk = (n: Node) => {
    if (n.type === 'paragraph' || n.type === 'heading') blocks.push(inline(n).trim());
    else kids(n).forEach(walk);
  };
  if (doc && typeof doc === 'object') walk(doc as Node);
  return blocks.filter(Boolean).join('\n\n');
}

/** Print paragraphs for the newspaper designer: body text, sub-headings, quotes and list items. */
export interface PrintParagraph {
  text: string;
  kind: 'p' | 'h' | 'quote' | 'li';
}
export function bodyToParagraphs(doc: unknown): PrintParagraph[] {
  const out: PrintParagraph[] = [];
  const kids = (n: Node): Node[] => (Array.isArray(n?.content) ? n.content.filter((c) => c && typeof c === 'object') : []);
  const inline = (n: Node): string => (n.type === 'text' ? (typeof n.text === 'string' ? n.text : '') : n.type === 'hardBreak' ? ' ' : kids(n).map(inline).join(''));
  const walk = (n: Node, ctx: 'p' | 'quote' | 'li') => {
    if (n.type === 'paragraph') out.push({ text: inline(n).replace(/\s+/gu, ' ').trim(), kind: ctx });
    else if (n.type === 'heading') out.push({ text: inline(n).replace(/\s+/gu, ' ').trim(), kind: 'h' });
    else if (n.type === 'blockquote') kids(n).forEach((k) => walk(k, 'quote'));
    else if (n.type === 'listItem') kids(n).forEach((k) => walk(k, 'li'));
    else kids(n).forEach((k) => walk(k, ctx));
  };
  if (doc && typeof doc === 'object') walk(doc as Node, 'p');
  return out.filter((p) => p.text);
}

/** Word count that works for Devanagari and Latin (splits on whitespace and dandas). */
export function countWords(text: string): number {
  return text.split(/[\s।॥]+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * URL slug. Keeps Unicode letters, digits and combining marks (\p{M}), so Hindi slugs keep
 * their matras and viramas intact: "संसद में बहस" → "संसद-में-बहस".
 */
export function slugify(input: string, maxLength = 90): string {
  const slug = input
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’"“”]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= maxLength) return slug;
  const cut = slug.slice(0, maxLength);
  return (cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut).replace(/-+$/, '');
}

export const slugSchema = z
  .string()
  .min(1)
  .max(120)
  .refine((s) => s === s.normalize('NFC') && /^[\p{L}\p{M}\p{N}]+(-[\p{L}\p{M}\p{N}]+)*$/u.test(s) && s === s.toLowerCase(), 'Use lower-case letters, numbers and single hyphens');
