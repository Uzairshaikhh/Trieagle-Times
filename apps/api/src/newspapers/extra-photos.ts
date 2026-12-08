import type { PrismaClient } from '@trieagle/database';

export interface ExtraPhoto {
  mediaId: string;
  widthPx: number | null;
  heightPx: number | null;
  caption: string | null;
  credit: string | null;
}

/**
 * A story's other photographs for the printed page: its "more photos" and the library photos placed
 * inside the article body (not the featured photo), in order, at most four. Stored on the story's text frame when the
 * story is placed; the designer's automatic layout puts them where the story leaves room.
 */
export async function extraPhotosOf(prisma: Pick<PrismaClient, 'media' | 'articlePhoto'>, a: { id: string; body: unknown; featuredMediaId: string | null }): Promise<ExtraPhoto[]> {
  // The story's "more photos" first (chosen for it), then photos inside the body.
  const found: { mediaId: string; caption: string | null; credit: string | null }[] = (await prisma.articlePhoto.findMany({ where: { articleId: a.id }, orderBy: { sortOrder: 'asc' } })).map((p) => ({ mediaId: p.mediaId, caption: p.caption, credit: null }));
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    const o = n as { type?: string; attrs?: Record<string, unknown>; content?: unknown[] };
    if (o.type === 'image' && typeof o.attrs?.['mediaId'] === 'string') found.push({ mediaId: o.attrs['mediaId'] as string, caption: (o.attrs['caption'] as string | null) ?? null, credit: (o.attrs['credit'] as string | null) ?? null });
    o.content?.forEach(walk);
  };
  walk(a.body);
  const wanted = found.filter((f, i) => f.mediaId !== a.featuredMediaId && found.findIndex((x) => x.mediaId === f.mediaId) === i).slice(0, 4);
  if (!wanted.length) return [];
  const media = await prisma.media.findMany({ where: { id: { in: wanted.map((w) => w.mediaId) }, scope: 'LIBRARY', mimeType: { startsWith: 'image/' }, scanStatus: { not: 'INFECTED' } }, select: { id: true, widthPx: true, heightPx: true, credit: true, altTextEn: true } });
  return wanted.flatMap((w) => {
    const m = media.find((x) => x.id === w.mediaId);
    return m ? [{ mediaId: m.id, widthPx: m.widthPx, heightPx: m.heightPx, caption: w.caption, credit: w.credit ?? m.credit }] : [];
  });
}
