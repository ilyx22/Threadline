import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db/client";
import { kpiValues, routineToday } from "@/lib/data/owner-kpis";
import { waitingPeople } from "@/lib/inbox/waiting";
import { newLeadsWhere } from "@/lib/leads/applications";
import { weekOneDue } from "@/lib/won/won";
import { fillOpener, openerOfDay, peopleFor } from "@/lib/owner/ig-batch";
import { LINKEDIN_START, OUTREACH_START, addDaysYmd, dailyFloor, kpiDef, ukToday, ymdToDate, type Values } from "@/lib/owner/kpis";
import { METHODS, STEPS, currentStep, method, methodHref, type Method, type MethodKey, type StepKey } from "@/lib/owner/outreach";
import { livePages, pagePath, type PageInfo } from "@/lib/dream100/pages";
import { allowedByLaw, callRank, callable, showPhone, stricterState, theirTime, type Callable } from "@/lib/owner/us-time";
import { dream100Message, linkedInMessage, stepCopy } from "@/lib/owner/outreach-copy";
import { currentBlock, ukTimeNow } from "@/lib/owner/routine";
import { formatDateTime } from "@/lib/utils/dates";

/** How many new people to show when no daily target applies yet. */
const NO_TARGET_BATCH = 10;

const SELECT = { id: true, company: true, contactName: true, state: true, tier: true, channel: true, website: true, igHandle: true, igDetail: true, igStage: true, sourceNote: true, firstTouchAt: true, outreachStep: true, outreachCount: true, nextActionDueAt: true, createdAt: true, phone: true, email: true, linkedinUrl: true, usState: true, engagedWith: true, noContactAt: true, liRequestedAt: true, liAcceptedAt: true, liWithdrawnAt: true } as const;

type Candidate = Awaited<ReturnType<typeof candidates>>[number];

/** Everyone who could be on an outreach list today. */
const candidates = cache(async () =>
  prisma.prospect.findMany({
    where: { noContactAt: null, state: { notIn: ["won", "lost", "not_fit"] }, OR: [{ igStage: { notIn: ["replied", "booked", "lost"] } }, { igStage: null, state: { in: ["qualified_a", "qualified_b", "contacted"] } }, { outreachStep: { not: null } }] },
    select: SELECT,
    orderBy: [{ nextActionDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 5000,
  }),
);

export type Person = { id: string; name: string; firm: string; step: StepKey; count: number; stepLabel: string; note: string | null; message: string | null; messageB: string | null; link: { href: string; label: string } | null; late: boolean; page: PersonPage | null; /** Being worked somewhere else: only the LinkedIn request is wanted. */ side: boolean; engagedWith: string | null; phone: string | null; phoneLabel: string | null; email: string | null; usState: string | null; theirTime: string | null; callable: Callable; stricter: boolean; /** A time they asked to be rung, in UK time. */ callAt: string | null; /** That time hasn't come yet. */ waitUntil: boolean; linkedIn: "none" | "sent" | "accepted" };

/** A Dream 100 person's page, ready to show. */
export type PersonPage = { path: string; url: string; ready: boolean; live: boolean; videoUrl: string | null; clipUrl: string | null; noticed: string | null; links: { label: string; url: string }[]; opened: string | null; opens: number; played: boolean };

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
  /** On the call list with no number to dial. */
  noNumber: number;
};

/** Ordinary due dates sit at exactly midday UTC. Anything else is a time somebody asked for. */
const isAskedTime = (d: Date | null) => d !== null && !d.toISOString().endsWith("T12:00:00.000Z");

function toPerson(c: Candidate, step: StepKey, opener: "B" | "C", today: string, page?: PageInfo): Person {
  const name = c.contactName?.trim() || c.company;
  const firm = c.company;
  const fill = (t: string | null) => (t === null ? null : fillOpener(t, { name: c.contactName ?? "", firm, detail: c.igDetail, people: peopleFor(c.sourceNote) }));
  const other = opener === "B" ? "C" : "B";
  const s = STEPS[step];
  const now = new Date();
  const li = (letter: "B" | "C") => linkedInMessage(step, letter, { detail: c.igDetail, engagedWith: c.engagedWith, count: c.outreachCount });
  const words = (letter: "B" | "C") => (s.method === "linkedin" ? li(letter) : stepCopy(step, letter));
  const profile = c.linkedinUrl ?? page?.links.find((l) => /linkedin\.com/i.test(l.url))?.url ?? null;
  const callAt = step === "call" && isAskedTime(c.nextActionDueAt) ? c.nextActionDueAt : null;
  return {
    id: c.id,
    name,
    firm,
    step,
    count: c.outreachCount,
    stepLabel: page?.waiting ? "opened it, message now" : s.max && c.outreachCount > 0 ? `${s.label}, ${c.outreachCount} so far` : s.label,
    note: c.igDetail,
    message: fill(s.method === "dream100" ? dream100Message(step, page) : words(opener)),
    messageB: step === "ig_opener" || (step === "li_message" && !c.engagedWith) ? fill(words(other)) : null,
    link: s.method === "linkedin" && profile ? { href: profile, label: "LinkedIn profile" } : s.method === "instagram" && c.igHandle ? { href: `https://www.instagram.com/${c.igHandle}/`, label: `@${c.igHandle}` } : c.website ? { href: c.website, label: "Their website" } : c.igHandle ? { href: `https://www.instagram.com/${c.igHandle}/`, label: `@${c.igHandle}` } : null,
    late: !s.first && c.nextActionDueAt !== null && c.nextActionDueAt < ymdToDate(today),
    page: page ? { path: pagePath(page.token), url: page.url, ready: page.ready, live: page.live, videoUrl: page.videoUrl, clipUrl: page.clipUrl, noticed: page.noticed, links: page.links, opened: page.firstOpenedAt ? formatDateTime(page.firstOpenedAt) : null, opens: page.opens, played: page.playedAt !== null } : null,
    side: false,
    engagedWith: c.engagedWith,
    phone: c.phone,
    phoneLabel: c.phone ? showPhone(c.phone) : null,
    email: c.email,
    usState: c.usState,
    theirTime: theirTime(now, c.usState),
    // They named the time, so a call at 6:30 in their evening is fine. 9pm is the legal limit.
    callable: callAt && callAt <= new Date(now.getTime() + 10 * 60_000) && allowedByLaw(now, c.usState) ? "now" : callable(now, c.usState),
    waitUntil: callAt !== null && callAt > new Date(now.getTime() + 10 * 60_000),
    stricter: stricterState(c.usState),
    linkedIn: c.liAcceptedAt ? "accepted" : c.liRequestedAt && !c.liWithdrawnAt ? "sent" : "none",
    callAt: callAt ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }).format(callAt) : null,
  };
}

function methodDay(m: Method, all: Candidate[], values: Values, today: string, emailWaiting: number, pages: Map<string, PageInfo>): MethodDay {
  const opener = openerOfDay(today);
  const target = dailyFloor(kpiDef(m.send)!, today);
  const done = values[today]?.[m.send] ?? 0;
  const endOfDay = ymdToDate(addDaysYmd(today, 1));
  const followUps: Person[] = [];
  let noNumber = 0;
  const fresh: { c: Candidate; step: StepKey; side?: boolean }[] = [];
  for (const c of all) {
    const step = currentStep(c);
    // Dream 100 people are worth a LinkedIn request too, about a week before their package goes.
    if (m.key === "linkedin" && step && STEPS[step].method === "dream100" && !c.liRequestedAt && !c.firstTouchAt && (c.linkedinUrl || pages.get(c.id)?.links.some((l) => /linkedin\.com\/in\//i.test(l.url)))) {
      fresh.push({ c, step: "li_connect", side: true });
      continue;
    }
    if (!step || STEPS[step].method !== m.key) continue;
    if (step === "call" && !c.phone) {
      noNumber++;
      continue;
    }
    if (STEPS[step].first && c.outreachCount === 0) {
      // Instagram openers are worked in order whatever their date; the rest wait for it.
      if (step === "ig_opener" || c.nextActionDueAt === null || c.nextActionDueAt < endOfDay || !c.firstTouchAt) fresh.push({ c, step });
      // Someone who has just opened their page is due now, whatever the date says.
    } else if (c.nextActionDueAt === null || c.nextActionDueAt < endOfDay || pages.get(c.id)?.waiting) followUps.push(toPerson(c, step, opener, today, pages.get(c.id)));
  }
  if (m.key === "dream100") followUps.sort((a, b) => Number(pages.get(b.id)?.waiting ?? false) - Number(pages.get(a.id)?.waiting ?? false));
  const tierRank = (t: string) => (t === "a" ? 0 : t === "b" ? 1 : 2);
  const start = m.key === "linkedin" ? LINKEDIN_START : OUTREACH_START;
  // A limit is a limit: nobody new before the start date, at the weekend, or once today's share is sent.
  const room = target === null ? (m.limit ? 0 : NO_TARGET_BATCH) : Math.max(0, target - done - (m.key === "calls" ? followUps.length : 0)); // a retry is a dial too
  if (m.key === "linkedin") {
    const rank = (f: (typeof fresh)[number]) => (f.c.engagedWith ? 0 : f.side ? 1 : f.c.igStage ? 2 : 3);
    fresh.sort((a, b) => rank(a) - rank(b) || tierRank(a.c.tier) - tierRank(b.c.tier));
  }
  let byTime = (list: Person[]) => list;
  if (m.key === "calls") {
    const at = new Date();
    const soon = new Date(at.getTime() + 10 * 60_000);
    // A time they asked for comes first once it arrives, and waits until then. Otherwise, whoever it's a good time to ring.
    const rank = new Map(all.map((c) => [c.id, isAskedTime(c.nextActionDueAt) ? (c.nextActionDueAt! <= soon ? -1 : 5) : callRank(at, c.usState)]));
    fresh.sort((a, b) => rank.get(a.c.id)! - rank.get(b.c.id)!);
    followUps.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    // Once the day's share is picked, everyone goes in one order: who to ring now, then who has to wait.
    byTime = (list) => list.map((p, i) => ({ p, i })).sort((a, b) => rank.get(a.p.id)! - rank.get(b.p.id)! || a.i - b.i).map((x) => x.p);
  }
  if (m.key === "dream100") fresh.sort((a, b) => tierRank(a.c.tier) - tierRank(b.c.tier));
  const people = byTime([...followUps, ...fresh.slice(0, room).map(({ c, step, side }) => ({ ...toPerson(c, step, opener, today, pages.get(c.id)), ...(side ? { side: true, stepLabel: "Dream 100, connect first" } : c.engagedWith && step === "li_connect" ? { stepLabel: "liked your post, connect" } : {}) }))]);
  // Cold email sends itself: what is left is the replies.
  const left = m.key === "email" ? emailWaiting : m.key === "calls" ? (target === null ? 0 : Math.max(0, target - done)) : (target === null ? 0 : Math.max(0, target - done)) + followUps.length;
  const startsOn = target === null && today < start && m.key !== "email" ? (m.key === "linkedin" ? "28 Dec" : "4 Jan") : null;
  return { method: m, href: methodHref(m), done, target, people, later: Math.max(0, fresh.length - room), left, startsOn, noNumber };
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

/** LinkedIn requests to people worked elsewhere that nobody has accepted yet, oldest first. */
export async function openRequests(now = new Date()) {
  const rows = (await candidates()).filter((c) => c.liRequestedAt && !c.liAcceptedAt && !c.liWithdrawnAt).filter((c) => {
    const step = currentStep(c);
    return !step || STEPS[step].method !== "linkedin";
  });
  return rows
    .map((c) => ({ id: c.id, name: c.contactName || c.company, firm: c.company, days: Math.floor((now.getTime() - c.liRequestedAt!.getTime()) / 86_400_000) }))
    .sort((a, b) => b.days - a.days);
}

/** When each person was last rung, in their time, so the next try can be at a different hour. */
export async function callTries(ids: string[]): Promise<Record<string, string[]>> {
  const rows = await prisma.outreachEvent.findMany({ where: { prospectId: { in: ids }, step: "call", undoneAt: null }, orderBy: { at: "asc" }, select: { prospectId: true, at: true, prospect: { select: { usState: true } } } });
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.prospectId!] ??= []).push(theirTime(r.at, r.prospect?.usState) ?? formatDateTime(r.at));
  return out;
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
