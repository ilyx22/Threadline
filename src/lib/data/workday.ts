import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db/client";
import { kpiValues, routineToday } from "@/lib/data/owner-kpis";
import { waitingPeople } from "@/lib/inbox/waiting";
import { newLeadsWhere } from "@/lib/leads/applications";
import { weekOneDue } from "@/lib/won/won";
import { fillOpener, openerOfDay, peopleFor } from "@/lib/owner/ig-batch";
import { OUTREACH_START, addDaysYmd, dailyFloor, kpiDef, ukToday, ymdToDate, type Values } from "@/lib/owner/kpis";
import { METHODS, STEPS, currentStep, method, methodHref, type Method, type MethodKey, type StepKey } from "@/lib/owner/outreach";
import { livePages, pagePath, type PageInfo } from "@/lib/dream100/pages";
import { dream100Message, stepCopy } from "@/lib/owner/outreach-copy";
import { currentBlock, ukTimeNow } from "@/lib/owner/routine";
import { formatDateTime } from "@/lib/utils/dates";

/** How many new people to show when no daily target applies yet. */
const NO_TARGET_BATCH = 10;

const SELECT = { id: true, company: true, contactName: true, state: true, tier: true, channel: true, website: true, igHandle: true, igDetail: true, igStage: true, sourceNote: true, firstTouchAt: true, outreachStep: true, outreachCount: true, nextActionDueAt: true, createdAt: true } as const;

type Candidate = Awaited<ReturnType<typeof candidates>>[number];

/** Everyone who could be on an outreach list today. */
const candidates = cache(async () =>
  prisma.prospect.findMany({
    where: { state: { notIn: ["won", "lost", "not_fit"] }, OR: [{ igStage: { notIn: ["replied", "booked", "lost"] } }, { igStage: null, state: { in: ["qualified_a", "qualified_b", "contacted"] } }, { outreachStep: { not: null } }] },
    select: SELECT,
    orderBy: [{ nextActionDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 5000,
  }),
);

export type Person = { id: string; name: string; firm: string; step: StepKey; count: number; stepLabel: string; note: string | null; message: string | null; messageB: string | null; link: { href: string; label: string } | null; late: boolean; page: PersonPage | null };

/** A Dream 100 person's page, ready to show. */
export type PersonPage = { path: string; url: string; ready: boolean; live: boolean; videoUrl: string | null; noticed: string | null; links: { label: string; url: string }[]; opened: string | null; opens: number; played: boolean };

export type MethodDay = {
  method: Method;
  href: string;
  done: number;
  /** The day's target, or null when none applies (weekend, not started). */
  target: number | null;
  people: Person[];
  /** New people beyond today's share, still on the list. */
  later: number;
  /** What is left to hit today: target still to go, or follow-ups due. */
  left: number;
  startsOn: string | null;
};

function toPerson(c: Candidate, step: StepKey, opener: "B" | "C", today: string, page?: PageInfo): Person {
  const name = c.contactName?.trim() || c.company;
  const firm = c.company;
  const fill = (t: string | null) => (t === null ? null : fillOpener(t, { name: c.contactName ?? "", firm, detail: c.igDetail, people: peopleFor(c.sourceNote) }));
  const other = opener === "B" ? "C" : "B";
  const s = STEPS[step];
  return {
    id: c.id,
    name,
    firm,
    step,
    count: c.outreachCount,
    stepLabel: page?.waiting ? "opened it, message now" : s.max && c.outreachCount > 0 ? `${s.label}, ${c.outreachCount} so far` : s.label,
    note: c.igDetail,
    message: fill(s.method === "dream100" ? dream100Message(step, page) : stepCopy(step, opener)),
    messageB: step === "ig_opener" ? fill(stepCopy(step, other)) : null,
    link: s.method === "instagram" && c.igHandle ? { href: `https://www.instagram.com/${c.igHandle}/`, label: `@${c.igHandle}` } : c.website ? { href: c.website, label: "Their website" } : c.igHandle ? { href: `https://www.instagram.com/${c.igHandle}/`, label: `@${c.igHandle}` } : null,
    late: !s.first && c.nextActionDueAt !== null && c.nextActionDueAt < ymdToDate(today),
    page: page ? { path: pagePath(page.token), url: page.url, ready: page.ready, live: page.live, videoUrl: page.videoUrl, noticed: page.noticed, links: page.links, opened: page.firstOpenedAt ? formatDateTime(page.firstOpenedAt) : null, opens: page.opens, played: page.playedAt !== null } : null,
  };
}

function methodDay(m: Method, all: Candidate[], values: Values, today: string, emailWaiting: number, pages: Map<string, PageInfo>): MethodDay {
  const opener = openerOfDay(today);
  const target = dailyFloor(kpiDef(m.send)!, today);
  const done = values[today]?.[m.send] ?? 0;
  const endOfDay = ymdToDate(addDaysYmd(today, 1));
  const followUps: Person[] = [];
  const fresh: { c: Candidate; step: StepKey }[] = [];
  for (const c of all) {
    const step = currentStep(c);
    if (!step || STEPS[step].method !== m.key) continue;
    if (STEPS[step].first && (c.outreachCount === 0 || step === "call")) {
      // Instagram openers are worked in order whatever their date; the rest wait for it.
      if (step === "ig_opener" || c.nextActionDueAt === null || c.nextActionDueAt < endOfDay || !c.firstTouchAt) fresh.push({ c, step });
      // Someone who has just opened their page is due now, whatever the date says.
    } else if (c.nextActionDueAt === null || c.nextActionDueAt < endOfDay || pages.get(c.id)?.waiting) followUps.push(toPerson(c, step, opener, today, pages.get(c.id)));
  }
  if (m.key === "dream100") followUps.sort((a, b) => Number(pages.get(b.id)?.waiting ?? false) - Number(pages.get(a.id)?.waiting ?? false));
  const room = target === null ? NO_TARGET_BATCH : Math.max(0, target - done);
  const tierRank = (t: string) => (t === "a" ? 0 : t === "b" ? 1 : 2);
  if (m.key === "dream100") fresh.sort((a, b) => tierRank(a.c.tier) - tierRank(b.c.tier));
  const people = [...followUps, ...fresh.slice(0, room).map(({ c, step }) => toPerson(c, step, opener, today, pages.get(c.id)))];
  // Cold email sends itself: what is left is the replies.
  const left = m.key === "email" ? emailWaiting : (target === null ? 0 : Math.max(0, target - done)) + followUps.length;
  const startsOn = target === null && today < OUTREACH_START && m.key !== "email" ? "4 Jan" : null;
  return { method: m, href: methodHref(m), done, target, people, later: Math.max(0, fresh.length - room), left, startsOn };
}

export const workday = cache(async (now?: Date) => {
  const at = now ?? new Date();
  const today = ukToday(at);
  const [all, values, waiting, pages] = await Promise.all([candidates(), kpiValues(today), waitingPeople(at), livePages()]);
  const emailWaiting = waiting.filter((w) => w.channel === "email").length;
  const methods = METHODS.map((m) => methodDay(m, all, values, today, emailWaiting, pages));
  return { today, values, waiting, methods };
});

export async function methodWorkday(key: MethodKey) {
  const day = await workday();
  return { ...day, current: day.methods.find((m) => m.method.key === key)! };
}

/** The next thing to do: someone waiting, then the first method with something left. */
export function nextUp(day: { waiting: unknown[]; methods: MethodDay[] }, after?: MethodKey): { label: string; href: string } | null {
  if (day.waiting.length) return { label: "Inbox", href: "/admin/inbox" };
  const order = after ? [...day.methods.slice(METHODS.findIndex((m) => m.key === after) + 1), ...day.methods] : day.methods;
  const n = order.find((m) => m.left > 0 && m.method.key !== after);
  return n ? { label: n.method.label, href: n.href } : null;
}

/* ---------------------------------- Today --------------------------------- */

export type TodayRow = {
  key: string;
  time: string;
  title: string;
  detail: string;
  /** Progress, when it is counted. */
  done: number | null;
  target: number | null;
  finished: boolean;
  /** Where the button goes. */
  href: string;
  minutes: number;
  /** Set for routine blocks the owner ticks by hand. */
  tickKey: string | null;
};

const BLOCK: Record<string, { href: string; minutes: number }> = {
  numbers_am: { href: "/admin/kpis", minutes: 15 },
  record: { href: "/admin/content", minutes: 60 },
  approve: { href: "/admin/content", minutes: 30 },
  sales_calls: { href: "/admin/calendar", minutes: 45 },
  numbers_pm: { href: "/admin/kpis", minutes: 5 },
  sat_approve: { href: "/admin/content", minutes: 60 },
  sat_batch: { href: "/admin/content", minutes: 180 },
  sat_repurpose: { href: "/admin/content", minutes: 60 },
  sun_lists: { href: "/admin/prospects", minutes: 120 },
  sun_plan: { href: "/admin/calendar", minutes: 45 },
};

export async function todayRows(): Promise<{ today: string; rows: TodayRow[]; next: TodayRow | null; waiting: number }> {
  const day = await workday();
  const opened = (await livePages()).size ? day.methods.find((m) => m.method.key === "dream100")!.people.filter((p) => p.stepLabel === "opened it, message now") : [];
  const routine = await routineToday(day.today);
  const of = (k: MethodKey) => day.methods.find((m) => m.method.key === k)!;
  const methodRow = (m: MethodDay, time: string, ticked: boolean): TodayRow => ({
    key: m.method.key,
    time,
    title: m.method.label,
    detail: m.method.key === "email" ? (m.left ? `${m.left} ${m.left === 1 ? "reply" : "replies"} to answer` : "No replies to answer") : m.left ? `${m.left} to go` : m.target ? "Done for today" : m.people.length ? `${m.people.length} on the list` : "Nobody on the list yet",
    done: m.target === null ? null : m.done,
    target: m.target,
    finished: ticked || (m.target !== null && m.left === 0) || (m.target === null && m.left === 0 && m.people.length === 0),
    href: m.href,
    minutes: m.method.minutes,
    tickKey: null,
  });

  const rows: TodayRow[] = [];
  const placed = new Set<MethodKey>();
  for (const r of routine.rows) {
    const m = METHODS.find((x) => x.routine.includes(r.key));
    if (m) {
      placed.add(m.key);
      rows.push(methodRow(of(m.key), r.time, r.done));
    } else if (r.key === "reply_noon" || r.key === "reply_pm") {
      rows.push({ key: r.key, time: r.time, title: r.label, detail: day.waiting.length ? `${day.waiting.length} waiting on you` : "Nobody is waiting", done: null, target: null, finished: r.done, href: day.waiting.length ? "/admin/inbox" : methodHref(method("instagram")), minutes: 15, tickKey: r.key });
    } else {
      const b = BLOCK[r.key] ?? { href: "/admin/kpis", minutes: 30 };
      rows.push({ key: r.key, time: r.time, title: r.label, detail: r.done ? "Done" : "", done: null, target: null, finished: r.done, href: b.href, minutes: b.minutes, tickKey: r.key });
    }
  }
  // New clients come before finding new ones.
  for (const w of await weekOneDue(ymdToDate(addDaysYmd(day.today, 1)))) rows.unshift({ key: `week-${w.orgId}`, time: "Today", title: `${w.name}: first week`, detail: `${w.count} ${w.count === 1 ? "step" : "steps"} due`, done: null, target: null, finished: false, href: `/admin/clients/${w.orgId}/week-one`, minutes: 15, tickKey: null });
  // Methods with no fixed time in the routine still have a target to hit.
  if (routine.kind === "weekday") for (const m of day.methods) if (!placed.has(m.method.key) && (m.target !== null || m.left > 0)) rows.push(methodRow(m, "Any time", false));
  if (opened.length) rows.unshift({ key: "opened", time: "Now", title: opened.length === 1 ? `${opened[0].name} opened their page` : `${opened.length} people opened their page`, detail: "Message them while it's fresh", done: null, target: null, finished: false, href: `/admin/sales/dream-100?who=${opened[0].id}`, minutes: 5, tickKey: null });
  if (day.waiting.length)
    rows.unshift({ key: "inbox", time: "Now", title: "Inbox", detail: `${day.waiting.length} ${day.waiting.length === 1 ? "person is" : "people are"} waiting on you`, done: null, target: null, finished: false, href: "/admin/inbox", minutes: 10, tickKey: null });

  const timed = rows.filter((r) => /^\d/.test(r.time)).map((r) => ({ key: r.key, time: r.time, label: r.title }));
  const now = currentBlock(timed, ukTimeNow());
  const from = Math.max(0, rows.findIndex((r) => r.key === now));
  const next = rows.find((r) => r.key === "inbox") ?? rows.find((r) => r.key === "opened") ?? rows.find((r) => r.key.startsWith("week-")) ?? rows.slice(from).find((r) => !r.finished) ?? rows.find((r) => !r.finished) ?? null;
  return { today: day.today, rows, next, waiting: day.waiting.length };
}

/* ---------------------------------- Menu ---------------------------------- */

export type NavBadges = Record<string, { text: string; tone: "urgent" | "new" | "left" | "done" }>;

/** The small counts beside menu items. */
export async function navBadges(): Promise<NavBadges> {
  const [day, apps] = await Promise.all([workday(), prisma.application.count({ where: newLeadsWhere() })]);
  const badges: NavBadges = {};
  if (day.waiting.length) badges.inbox = { text: `${day.waiting.length} waiting`, tone: "urgent" };
  if (apps) badges.leads = { text: `${apps} new`, tone: "new" };
  for (const m of day.methods) {
    if (m.left > 0) badges[m.method.key] = { text: `${m.left} left`, tone: "left" };
    else if (m.target !== null) badges[m.method.key] = { text: "Done", tone: "done" };
    else if (m.startsOn) badges[m.method.key] = { text: `from ${m.startsOn}`, tone: "left" };
  }
  return badges;
}
