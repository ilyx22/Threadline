import "server-only";
import { randomBytes } from "node:crypto";
import { cache } from "react";
import type { Prisma, PrismaClient } from "@prisma/client";
import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/db/client";
import { log } from "@/lib/log";
import { WorkflowError } from "@/lib/domain/workflow";
import { ownerNotifier } from "@/lib/inbox/notify";
import { linkedInUrl } from "@/lib/owner/contacts";
import { stopList } from "@/lib/owner/stop-list";
import { cleanText, cleanUrl } from "@/lib/text/clean";
import { PACKAGE, embedUrl, notAllowed, type PersonRow } from "./content";

const newToken = () => randomBytes(12).toString("base64url");
export const pagePath = (token: string) => `/p/${token}`;
export const pageUrl = (token: string) => `${appUrl().replace(/\/$/, "")}${pagePath(token)}`;

function check(content: unknown) {
  const r = PACKAGE.safeParse(content);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new WorkflowError(`That package isn't complete: ${i.path.join(" > ") || "file"}, ${i.message.toLowerCase()}.`);
  }
  const bad = notAllowed(r.data);
  if (bad.length) throw new WorkflowError(`Take these words out first: ${bad.join(", ")}.`);
  return r.data as unknown as Prisma.InputJsonValue;
}

/** Adds people to the Dream 100 list. Somebody already there (same person and company) gets their package updated, never a second record. */
export async function importPeople(db: PrismaClient, rows: PersonRow[]): Promise<{ created: number; updated: number; stopped: number }> {
  const checked = rows.map((r) => ({ r, content: r.content ? check(r.content) : undefined }));
  let created = 0;
  let updated = 0;
  let stopped = 0;
  const isStopped = await stopList(db);
  for (const { r, content } of checked) {
    if (isStopped({ name: r.name, company: r.company, website: r.website, linkedinUrl: linkedInUrl(r.links.find((l) => /linkedin\.com\/in\//i.test(l.url))?.url) })) {
      stopped++;
      continue;
    }
    const page = { noticed: cleanText(r.noticed, 600), links: r.links, ...(content ? { content } : {}) };
    const existing = await db.prospect.findFirst({ where: { company: { equals: r.company, mode: "insensitive" }, contactName: { equals: r.name, mode: "insensitive" } }, select: { id: true, channel: true, state: true, firstTouchAt: true, noContactAt: true, linkedinUrl: true } });
    const linkedinUrl = linkedInUrl(r.links.find((l) => /linkedin\.com\/in\//i.test(l.url))?.url);
    if (existing) {
      await db.prospectPage.upsert({ where: { prospectId: existing.id }, create: { ...page, token: newToken(), prospectId: existing.id }, update: page });
      // Known from another list but never written to: they move to this one. Anyone already being talked to stays put.
      const fresh = !existing.firstTouchAt && !existing.noContactAt && ["new", "qualified_a", "qualified_b"].includes(existing.state);
      await db.prospect.update({ where: { id: existing.id }, data: { ...(fresh && existing.channel !== "dream100" ? { channel: "dream100", state: r.tier === "a" ? "qualified_a" : "qualified_b", tier: r.tier, outreachStep: null, outreachCount: 0, nextAction: "Make and send their package" } : {}), ...(linkedinUrl && !existing.linkedinUrl ? { linkedinUrl } : {}) } });
      updated++;
      continue;
    }
    await db.prospect.create({
      data: {
        company: cleanText(r.company, 200),
        contactName: cleanText(r.name, 120),
        contactRole: r.role ? cleanText(r.role, 160) : null,
        website: cleanUrl(r.website),
        channel: "dream100",
        linkedinUrl,
        state: r.tier === "a" ? "qualified_a" : "qualified_b",
        tier: r.tier,
        notes: r.notes ? cleanText(r.notes, 2000) : null,
        nextAction: "Make and send their package",
        page: { create: { ...page, token: newToken() } },
      },
    });
    created++;
  }
  return { created, updated, stopped };
}

export async function setVideo(prospectId: string, url: string | null) {
  if (url && !embedUrl(url)) throw new WorkflowError("Paste a Loom or YouTube link, like https://www.loom.com/share/…");
  // The update itself checks: a live page always has its video.
  const r = await prisma.prospectPage.updateMany({ where: { prospectId, ...(url ? {} : { publishedAt: null }) }, data: { videoUrl: url } });
  if (r.count !== 1) throw new WorkflowError(url ? "They don't have a page yet." : "Their page is live, so it needs its video. Take the page down first.");
}

/** A finished clip cut from their own footage, shown near the top of their page. */
export async function setClip(prospectId: string, url: string | null) {
  if (url && !embedUrl(url)) throw new WorkflowError("Paste a Loom or YouTube link to the clip.");
  await prisma.prospectPage.update({ where: { prospectId }, data: { clipUrl: url } });
}

export async function publish(prospectId: string, live: boolean) {
  const page = await prisma.prospectPage.findUnique({ where: { prospectId }, select: { content: true, videoUrl: true, publishedAt: true } });
  if (!page) throw new WorkflowError("They don't have a page yet.");
  if (live) {
    if (!page.content) throw new WorkflowError("Their package isn't written yet.");
    check(page.content);
    if (!page.videoUrl) throw new WorkflowError("Add your video first. It's the first thing they see.");
  }
  await prisma.prospectPage.update({ where: { prospectId }, data: { publishedAt: live ? (page.publishedAt ?? new Date()) : null } });
}

/** What the public page may show. A draft is only for someone signed in to the back office. */
export async function pageByToken(token: string, internal: boolean) {
  if (!/^[\w-]{16}$/.test(token)) return null;
  const page = await prisma.prospectPage.findUnique({ where: { token }, select: { token: true, content: true, videoUrl: true, clipUrl: true, publishedAt: true, prospect: { select: { contactName: true, company: true } } } });
  if (!page?.content || (!page.publishedAt && !internal)) return null;
  const content = PACKAGE.safeParse(page.content);
  if (!content.success) return null;
  return { token: page.token, content: content.data, player: embedUrl(page.videoUrl), clip: embedUrl(page.clipUrl), live: Boolean(page.publishedAt), firstName: page.prospect.contactName?.trim().split(/\s+/)[0] ?? "", company: page.prospect.company };
}

/** They opened it, or pressed play. The first open tells the owner; everything else is only recorded. */
export async function recordSeen(token: string, kind: "open" | "play", now = new Date()): Promise<{ first: boolean }> {
  if (!/^[\w-]{16}$/.test(token)) return { first: false };
  const live = { token, publishedAt: { not: null } };
  if (kind === "play") {
    await prisma.prospectPage.updateMany({ where: { ...live, playedAt: null }, data: { playedAt: now } });
    return { first: false };
  }
  // The conditional update decides who was first, so two at once still tell the owner once.
  const first = (await prisma.prospectPage.updateMany({ where: { ...live, firstOpenedAt: null }, data: { firstOpenedAt: now, lastOpenedAt: now, opens: { increment: 1 } } })).count === 1;
  if (!first) {
    await prisma.prospectPage.updateMany({ where: live, data: { lastOpenedAt: now, opens: { increment: 1 } } });
    return { first };
  }
  const page = await prisma.prospectPage.findUnique({ where: { token }, select: { prospectId: true, prospect: { select: { contactName: true, company: true } } } });
  if (page) {
    try {
      await ownerNotifier().notifyOpened?.({ prospectId: page.prospectId, name: page.prospect.contactName ?? page.prospect.company });
    } catch (e) {
      log("warn", "dream100.notify_failed", { reason: e instanceof Error ? e.message : "unknown" });
    }
  }
  return { first };
}

export type PageInfo = { prospectId: string; token: string; url: string; noticed: string | null; links: { label: string; url: string }[]; gap: string | null; firstLine: string | null; ready: boolean; videoUrl: string | null; clipUrl: string | null; live: boolean; opens: number; firstOpenedAt: Date | null; lastOpenedAt: Date | null; playedAt: Date | null; /** Opened, and not written to since. */ waiting: boolean };

const INFO = { prospectId: true, token: true, noticed: true, links: true, content: true, videoUrl: true, clipUrl: true, publishedAt: true, opens: true, firstOpenedAt: true, lastOpenedAt: true, playedAt: true, prospect: { select: { outreachEvents: { where: { undoneAt: null, step: { not: "li_side" } }, orderBy: { at: "desc" as const }, take: 1, select: { at: true } } } } } as const;

function toInfo(p: Prisma.ProspectPageGetPayload<{ select: typeof INFO }>): PageInfo {
  const c = PACKAGE.safeParse(p.content);
  const last = p.prospect.outreachEvents[0]?.at ?? null;
  return {
    prospectId: p.prospectId, token: p.token, url: pageUrl(p.token), noticed: p.noticed,
    links: (Array.isArray(p.links) ? p.links : []) as { label: string; url: string }[],
    gap: c.success ? c.data.gap : null, firstLine: c.success ? c.data.script[0] : null, ready: c.success,
    videoUrl: p.videoUrl, clipUrl: p.clipUrl, live: Boolean(p.publishedAt), opens: p.opens, firstOpenedAt: p.firstOpenedAt, lastOpenedAt: p.lastOpenedAt, playedAt: p.playedAt,
    waiting: Boolean(p.firstOpenedAt && (!last || last < p.firstOpenedAt)),
  };
}

/** Every page of somebody still being worked, by prospect. */
export const livePages = cache(async (): Promise<Map<string, PageInfo>> => {
  const rows = await prisma.prospectPage.findMany({ where: { prospect: { state: { notIn: ["won", "lost", "not_fit"] } } }, select: INFO, take: 1000 });
  return new Map(rows.map((r) => [r.prospectId, toInfo(r)]));
});

export async function pageInfo(prospectId: string): Promise<PageInfo | null> {
  const p = await prisma.prospectPage.findUnique({ where: { prospectId }, select: INFO });
  return p ? toInfo(p) : null;
}
