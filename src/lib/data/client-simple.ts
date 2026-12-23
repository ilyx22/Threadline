import "server-only";
import { prisma } from "@/lib/db/client";
import { fingerprint } from "@/lib/delivery/approvals";
import { publishedAssets } from "@/lib/data/metrics";
import { WEEK_ONE } from "@/lib/won/plan";

/** Reads behind the client's four pages. Real records only; nothing is estimated. */

export type Decision = { id: string; hash: string; title: string };
export type VideoToWatch = Decision & { src: string | null; link: string | null; again: boolean };
export type ScriptToRead = Decision & { hook: string; body: string; cta: string; seconds: number };

/** A finished cut the client can really open. Without one there is nothing to ask them. */
const CUT = { category: "edited_media", scanState: { not: "infected" }, OR: [{ storagePath: { not: null } }, { externalUrl: { not: null } }] };
const watchable = (orgId: string) => ({ orgId, stage: "in_review", assets: { some: CUT } });

export async function videosToWatch(orgId: string): Promise<VideoToWatch[]> {
  const items = await prisma.contentItem.findMany({
    where: watchable(orgId),
    orderBy: { updatedAt: "asc" },
    select: { id: true, title: true, revisionCount: true, assets: { where: CUT, orderBy: { createdAt: "desc" }, take: 1, select: { storagePath: true, externalUrl: true, mimeType: true } } },
  });
  return Promise.all(
    items.map(async (c) => {
      const a = c.assets[0];
      const playable = Boolean(a?.storagePath && a.mimeType?.startsWith("video/"));
      return { id: c.id, title: c.title, again: c.revisionCount > 0, hash: (await fingerprint(orgId, { type: "content_item", id: c.id }))?.hash ?? "", src: playable ? `/api/files/${a!.storagePath}` : null, link: playable ? null : a?.storagePath ? `/api/files/${a.storagePath}` : (a?.externalUrl ?? null) };
    }),
  );
}

export async function scriptsToRead(orgId: string): Promise<ScriptToRead[]> {
  const rows = await prisma.script.findMany({ where: { orgId, qaState: "ready_to_record" }, orderBy: { updatedAt: "asc" }, select: { id: true, title: true, estimatedSeconds: true, versions: { orderBy: { version: "desc" }, take: 1, select: { hook: true, body: true, cta: true } } } });
  return Promise.all(rows.map(async (s) => ({ id: s.id, title: s.title, seconds: s.estimatedSeconds, hook: s.versions[0]?.hook ?? "", body: s.versions[0]?.body ?? "", cta: s.versions[0]?.cta ?? "", hash: (await fingerprint(orgId, { type: "script", id: s.id }))?.hash ?? "" })));
}

/** How many scripts are approved and waiting to be filmed. */
export const readyToFilm = (orgId: string) => prisma.script.count({ where: { orgId, qaState: "approved", contentItems: { none: {} } } });

export async function clientCounts(orgId: string) {
  const [videos, scripts, other] = await Promise.all([
    prisma.contentItem.count({ where: watchable(orgId) }),
    prisma.script.count({ where: { orgId, qaState: "ready_to_record" } }),
    // One video posted to five accounts is one thing to read, not five.
    prisma.contentItem.count({ where: { orgId, packages: { some: { status: "ready" } } } }),
  ]);
  return { videos, scripts, other };
}

export async function nextFilming(orgId: string, now = new Date()) {
  const o = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { nextFilmingAt: true, timezone: true } });
  // Still "next" while it's going on.
  return { at: o.nextFilmingAt && o.nextFilmingAt.getTime() > now.getTime() - 3 * 3_600_000 ? o.nextFilmingAt : null, timeZone: o.timezone };
}

export type SimpleResults = { views: number | null; videos: number; leads: number; best: { title: string; views: number } | null; recent: { id: string; title: string; views: number | null; postedAt: Date; places: { platform: string; url: string | null }[] }[] };

/** One video on five accounts is one video, with its views added together. Views are null until we've had numbers back. */
export async function simpleResults(orgId: string): Promise<SimpleResults> {
  const [assets, measured, leads] = await Promise.all([
    publishedAssets(orgId),
    prisma.performanceSnapshot.findMany({ where: { publishRecord: { orgId, status: "published" } }, distinct: ["publishRecordId"], select: { publishRecordId: true } }),
    prisma.inquiry.count({ where: { orgId, source: "content", OR: [{ category: null }, { category: { notIn: ["spam", "unsubscribe", "out_of_office"] } }] } }),
  ]);
  const hasNumbers = new Set(measured.map((m) => m.publishRecordId));
  const by = new Map<string, SimpleResults["recent"][number]>();
  for (const a of assets) {
    const v = by.get(a.contentItemId) ?? { id: a.contentItemId, title: a.title, views: null, postedAt: a.publishedAt, places: [] };
    if (hasNumbers.has(a.publishRecordId)) v.views = (v.views ?? 0) + a.views;
    if (a.publishedAt < v.postedAt) v.postedAt = a.publishedAt;
    v.places.push({ platform: a.platform, url: a.url });
    by.set(a.contentItemId, v);
  }
  const videos = [...by.values()].sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime());
  const counted = videos.filter((v) => v.views !== null);
  const best = counted.reduce<SimpleResults["best"]>((m, v) => (v.views! > (m?.views ?? 0) ? { title: v.title, views: v.views! } : m), null);
  return { views: counted.length ? counted.reduce((t, v) => t + v.views!, 0) : null, videos: videos.length, leads, best, recent: videos.slice(0, 12) };
}

export type FirstWeekStep = { key: "c_slack" | "c_form" | "c_accounts" | "c_test"; done: boolean };

/** The four things a new client does before we film, or null when there's no first week. */
export async function firstWeek(orgId: string) {
  const week = await prisma.weekOne.findUnique({ where: { orgId }, select: { sessionAt: true, accounts: true } });
  if (!week) return null;
  const [tasks, onboarding, clip] = await Promise.all([
    prisma.task.findMany({ where: { orgId, entityType: WEEK_ONE, entityId: { in: ["c_slack", "c_form", "c_accounts", "c_test"] } }, select: { entityId: true, status: true } }),
    prisma.onboardingSession.findUnique({ where: { orgId }, select: { status: true, sentForReviewAt: true } }),
    prisma.asset.count({ where: { orgId, category: "test_clip" } }),
  ]);
  const ticked = (k: string) => tasks.some((t) => t.entityId === k && t.status === "done");
  const steps: FirstWeekStep[] = [
    { key: "c_slack", done: ticked("c_slack") },
    { key: "c_form", done: ticked("c_form") || onboarding?.status === "complete" || Boolean(onboarding?.sentForReviewAt) },
    { key: "c_accounts", done: ticked("c_accounts") },
    { key: "c_test", done: ticked("c_test") || clip > 0 },
  ];
  return { sessionAt: week.sessionAt, accounts: week.accounts, steps, left: steps.filter((s) => !s.done).length };
}
