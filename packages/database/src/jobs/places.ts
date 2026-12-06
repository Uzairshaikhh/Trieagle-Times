import type { PrismaClient } from '@prisma/client';
import { CITIES, findPlaces, STATES } from '@trieagle/shared';

/**
 * Files stories and videos under State → <state> and City → <city> automatically, from their text
 * (in addition to their own section). The places are subcategories of the "state" and "city"
 * sections, created here with English and Hindi names. Each story / video is re-read whenever it
 * changes (updatedAt moves past placesCheckedAt).
 */

let ensured = false;
let placeIds: { state: Map<string, string>; city: Map<string, string>; maharashtraCategoryId: string | null } | null = null;

async function ensurePlaces(prisma: PrismaClient) {
  if (ensured && placeIds) return placeIds;
  const [state, city, maha] = await Promise.all(['state', 'city', 'maharashtra'].map((slug) => prisma.category.findUnique({ where: { slug }, select: { id: true } })));
  const out = { state: new Map<string, string>(), city: new Map<string, string>(), maharashtraCategoryId: maha?.id ?? null };
  const sync = async (categoryId: string, list: { slug: string; en: string; hi: string }[], into: Map<string, string>) => {
    const existing = new Map((await prisma.subcategory.findMany({ where: { categoryId }, select: { id: true, slug: true } })).map((s) => [s.slug, s.id]));
    for (const [i, p] of list.entries()) {
      let id = existing.get(p.slug);
      if (!id) {
        id = (await prisma.subcategory.create({ data: { categoryId, slug: p.slug, sortOrder: 100 + i, translations: { create: [{ language: 'en', name: p.en }, { language: 'hi', name: p.hi }] } }, select: { id: true } })).id;
      }
      into.set(p.slug, id);
    }
  };
  if (state) await sync(state.id, [...STATES].sort((a, b) => a.en.localeCompare(b.en)), out.state);
  if (city) await sync(city.id, [...CITIES].sort((a, b) => a.en.localeCompare(b.en)), out.city);
  ensured = true;
  placeIds = out;
  return out;
}

/** Up to `batch` changed stories and videos per call. Returns true when something was filed. */
export async function placesTick(prisma: PrismaClient, batch = 25): Promise<boolean> {
  const ids = await ensurePlaces(prisma);
  if (!ids.state.size && !ids.city.size) return false;
  const toIds = (found: { states: string[]; cities: string[] }) =>
    [...found.states.map((s) => ids.state.get(s)), ...found.cities.map((c) => ids.city.get(c))].filter((x): x is string => Boolean(x));

  const articles = await prisma.$queryRaw<{ id: string; headline: string; subheadline: string | null; summary: string | null; body_text: string; category_id: string }[]>`
    SELECT id, headline, subheadline, summary, body_text, category_id FROM articles
    WHERE places_checked_at IS NULL OR places_checked_at < updated_at
    ORDER BY updated_at DESC LIMIT ${batch}`;
  for (const a of articles) {
    const body = a.body_text ?? '';
    const found = findPlaces([a.headline, a.subheadline ?? '', a.summary ?? '', body.slice(0, 300)].join('\n'), body.slice(300));
    // Stories in the Maharashtra section are about Maharashtra.
    if (ids.maharashtraCategoryId && a.category_id === ids.maharashtraCategoryId && !found.states.includes('maharashtra')) found.states.unshift('maharashtra');
    const want = toIds(found);
    await prisma.$transaction([
      prisma.articlePlace.deleteMany({ where: { articleId: a.id, subcategoryId: { notIn: want } } }),
      ...(want.length ? [prisma.articlePlace.createMany({ data: want.map((subcategoryId) => ({ articleId: a.id, subcategoryId })), skipDuplicates: true })] : []),
      // Raw update: does not move updated_at (which would make the story look edited).
      prisma.$executeRaw`UPDATE articles SET places_checked_at = updated_at WHERE id = ${a.id}::uuid`,
    ]);
  }

  const videos = await prisma.$queryRaw<{ id: string; title: string; description: string | null; tags: string[] }[]>`
    SELECT id, title, description, tags FROM videos
    WHERE places_checked_at IS NULL OR places_checked_at < updated_at
    ORDER BY updated_at DESC LIMIT ${batch}`;
  for (const v of videos) {
    const desc = v.description ?? '';
    // Title, tags and the first lines of the description count on one mention; the rest needs two.
    const found = findPlaces([v.title, (v.tags ?? []).join(', '), desc.slice(0, 300)].join('\n'), desc.slice(300));
    const want = toIds(found);
    await prisma.$transaction([
      prisma.videoPlace.deleteMany({ where: { videoId: v.id, subcategoryId: { notIn: want } } }),
      ...(want.length ? [prisma.videoPlace.createMany({ data: want.map((subcategoryId) => ({ videoId: v.id, subcategoryId })), skipDuplicates: true })] : []),
      prisma.$executeRaw`UPDATE videos SET places_checked_at = updated_at WHERE id = ${v.id}::uuid`,
    ]);
  }
  return articles.length + videos.length > 0;
}
