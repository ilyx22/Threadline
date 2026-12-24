import "server-only";
import type { Prisma, Prospect } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { cleanText } from "@/lib/text/clean";
import { identityOf, releaseTwins, stopTwins } from "./stop-list";
import { ONCE_PER_PERSON, STEPS, advance, currentStep, type MethodKey, type StepKey } from "./outreach";
import type { IgStage } from "./ig-batch";
import { addDaysYmd, dateToYmd, isWeekday, ukToday, ymdToDate, type KpiKey, type Values } from "./kpis";

/**
 * Applying a tick, and taking it back.
 *
 * Every tick is one OutreachEvent. The numbers page counts events, so a tick
 * is the only place a number is entered. The person's previous state is saved
 * on the event, which is what makes undo exact. Nothing here contacts anyone:
 * it records what the owner has already done by hand.
 */

type Tx = Prisma.TransactionClient;

/** The prospect fields a tick may change, and therefore what undo restores. */
const SNAP = ["state", "igStage", "igStageAt", "outreachStep", "outreachCount", "nextAction", "nextActionDueAt", "firstTouchAt", "repliedAt", "positiveReplyAt", "replyClass", "closedAt", "closedReason", "phone", "noContactAt", "liRequestedAt", "liAcceptedAt", "liWithdrawnAt"] as const;
type Snap = Pick<Prospect, (typeof SNAP)[number]>;
const DATES = new Set<string>(["igStageAt", "nextActionDueAt", "firstTouchAt", "repliedAt", "positiveReplyAt", "closedAt", "noContactAt", "liRequestedAt", "liAcceptedAt", "liWithdrawnAt"]);

export function snapshot(p: Prospect): string {
  return JSON.stringify(Object.fromEntries(SNAP.map((k) => [k, p[k]])));
}
/** Only the fields that snapshot knew about: an older one says nothing about fields added since. */
function readSnap(json: string): Partial<Snap> {
  const raw = JSON.parse(json) as Record<string, unknown>;
  return Object.fromEntries(SNAP.filter((k) => k in raw).map((k) => [k, DATES.has(k) && typeof raw[k] === "string" ? new Date(raw[k] as string) : (raw[k] ?? null)])) as Partial<Snap>;
}
/** Is the record still exactly as this event left it? */
function unchanged(p: Prospect, after: string): boolean {
  const was = JSON.parse(after) as Record<string, unknown>;
  const now = JSON.parse(snapshot(p)) as Record<string, unknown>;
  return SNAP.every((k) => !(k in was) || (was[k] ?? null) === (now[k] ?? null));
}

/** Midday UK-ish on a day N days from now, so "due" means that day. */
export function dueIn(days: number, now: Date): Date {
  return new Date(`${addDaysYmd(ukToday(now), days)}T12:00:00.000Z`);
}

/** Nobody is rung at the weekend, so a retry that lands on one moves to Monday. */
function weekdayGap(days: number, now: Date): number {
  while (!isWeekday(addDaysYmd(ukToday(now), days))) days++;
  return days;
}

/** KPIs this person hasn't already counted towards, for the once-only ones. */
export async function countable(tx: Tx, prospectId: string, kpis: KpiKey[]): Promise<KpiKey[]> {
  if (!kpis.some((k) => ONCE_PER_PERSON.has(k))) return kpis;
  const past = await tx.outreachEvent.findMany({ where: { prospectId, undoneAt: null }, select: { kpis: true } });
  const seen = new Set(past.flatMap((e) => JSON.parse(e.kpis) as string[]));
  return kpis.filter((k) => !ONCE_PER_PERSON.has(k) || !seen.has(k));
}

/** Update only if nobody changed the record since it was read (two tabs, a double click). */
export async function updateLocked(tx: Tx, p: Prospect, data: Prisma.ProspectUncheckedUpdateManyInput) {
  const r = await tx.prospect.updateMany({ where: { id: p.id, updatedAt: p.updatedAt, igStage: p.igStage, outreachStep: p.outreachStep, outreachCount: p.outreachCount }, data });
  if (r.count !== 1) throw new WorkflowError("That was already ticked off. Refresh to see the latest.");
}

export type TickResult = { eventId: string; company: string; next: string; dueAt: Date };

/** Tick one person off their current step. */
export async function tickOff(input: { prospectId: string; step: StepKey; count: number; outcome: string; variant?: string | null; userId: string; now?: Date; /** Calls only: when they asked to be rung, what was said, which problem they picked, how long it took. */ when?: Date | null; note?: string | null; angle?: string | null; seconds?: number | null }): Promise<TickResult> {
  const now = input.now ?? new Date();
  const note = input.note ? cleanText(input.note, 2000) || null : null;
  return prisma.$transaction(async (tx) => {
    const p = await tx.prospect.findUnique({ where: { id: input.prospectId } });
    if (!p) throw new WorkflowError("That person no longer exists.");
    // The page says which step it showed; a stale page or second click stops here.
    const at = currentStep(p);
    if (at !== input.step || p.outreachCount !== input.count) throw new WorkflowError("That was already ticked off. Refresh to see the latest.");
    const def = STEPS[input.step];
    if (!def.outcomes.some((o) => o.key === input.outcome)) throw new WorkflowError("Choose one of the buttons shown.");
    if (input.step === "loom") {
      const page = await tx.prospectPage.findUnique({ where: { prospectId: p.id }, select: { publishedAt: true } });
      if (page && !page.publishedAt) throw new WorkflowError("Their page isn't live yet, so the link wouldn't open. Put it live first.");
    }
    const move = advance(input.step, input.outcome, p.outreachCount);
    if (move.outcome.asksWhen && (!input.when || input.when <= now || input.when.getTime() > now.getTime() + 180 * 86_400_000)) throw new WorkflowError("Choose the day and time they asked for.");
    const kpis = await countable(tx, p.id, move.outcome.kpis);
    const first = !p.firstTouchAt;
    // Exactly midday UTC means "some time that day" everywhere else, so an asked-for midday sits a second later.
    const dueAt = move.outcome.asksWhen ? (input.when!.toISOString().endsWith("T12:00:00.000Z") ? new Date(input.when!.getTime() + 1000) : input.when!) : dueIn(input.step === "call" ? weekdayGap(move.days, now) : move.days, now);
    const contactMade = !((input.step === "li_message" && input.outcome === "waiting") || input.step === "li_withdraw" || input.outcome === "wrong_number");
    const o = move.outcome;

    const data: Prisma.ProspectUncheckedUpdateManyInput = {
      outreachStep: move.outreachStep,
      outreachCount: move.outreachCount,
      nextAction: move.nextAction,
      nextActionDueAt: dueAt,
      ...(move.outcome.igStage ? { igStage: move.outcome.igStage, igStageAt: now } : {}),
      ...(input.step === "li_connect" ? { liRequestedAt: now, liWithdrawnAt: null } : {}),
      ...(o.kpis.includes("li_accepted") ? { liAcceptedAt: p.liAcceptedAt ?? now } : {}),
      ...(input.outcome === "withdrawn" ? { liWithdrawnAt: now } : {}),
      ...(o.badNumber ? { phone: null } : {}),
      ...(o.noContact ? { noContactAt: now, closedAt: now, closedReason: "Asked not to be contacted" } : {}),
      ...(first && contactMade ? { firstTouchAt: now } : {}),
      ...(o.state === "lost" ? { state: "lost" } : o.state === "booked" ? { state: "booked", repliedAt: p.repliedAt ?? now, positiveReplyAt: p.positiveReplyAt ?? now } : contactMade && ["new", "qualified_a", "qualified_b"].includes(p.state) ? { state: "contacted" } : {}),
    };
    if (input.step === "call" && !p.phone) throw new WorkflowError("There's no number to call. Add one first.");
    await updateLocked(tx, p, data);
    if (o.noContact) {
      await stopTwins(tx, identityOf(p), now, p.id);
      // Any reminder to ring them goes too.
      await tx.task.updateMany({ where: { entityType: "prospect", entityId: p.id, status: { in: ["open", "in_progress"] } }, data: { status: "dismissed" } });
    }
    const after = await tx.prospect.findUniqueOrThrow({ where: { id: p.id } });
    const touch = contactMade
      ? await tx.prospectTouch.create({
          data: { prospectId: p.id, at: now, kind: move.outcome.state === "booked" ? "booking" : first ? "first" : "follow_up", channel: def.method, messageVersion: input.variant && (input.step === "ig_opener" || input.step === "li_message") ? `${input.step === "ig_opener" ? "IG" : "LI"}-${input.variant}` : null, note: `${def.action}: ${move.outcome.label}${note ? `. ${note}` : ""}`, byId: input.userId },
        })
      : null;
    const event = await tx.outreachEvent.create({
      data: { prospectId: p.id, method: def.method, step: input.step, outcome: input.outcome, kpis: JSON.stringify(kpis), day: ymdToDate(ukToday(now)), at: now, before: snapshot(p), after: snapshot(after), touchId: touch?.id ?? null, byId: input.userId, note, angle: input.angle ?? null, seconds: input.seconds ?? null },
    });
    return { eventId: event.id, company: p.company, next: move.nextAction, dueAt };
  });
}

export type LinkMove = "requested" | "accepted" | "withdrawn";

/**
 * LinkedIn requests to people who are being worked somewhere else (Dream 100
 * mostly: connect a week before their package goes). It records the request and
 * nothing more, so their real next step stays where it was.
 */
export async function logLinkedIn(input: { prospectId: string; move: LinkMove; userId: string; now?: Date }) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const p = await tx.prospect.findUnique({ where: { id: input.prospectId } });
    if (!p || p.noContactAt || ["won", "lost", "not_fit"].includes(p.state)) throw new WorkflowError("They're no longer on your list.");
    const open = Boolean(p.liRequestedAt && !p.liAcceptedAt && !p.liWithdrawnAt);
    if (input.move === "requested" ? Boolean(p.liRequestedAt && !p.liWithdrawnAt) || Boolean(p.liAcceptedAt) : !open) throw new WorkflowError("That was already ticked off. Refresh to see the latest.");
    await updateLocked(tx, p, input.move === "requested" ? { liRequestedAt: now, liWithdrawnAt: null } : input.move === "accepted" ? { liAcceptedAt: now } : { liWithdrawnAt: now });
    const after = await tx.prospect.findUniqueOrThrow({ where: { id: p.id } });
    const kpis = await countable(tx, p.id, input.move === "requested" ? ["li_requests"] : input.move === "accepted" ? ["li_accepted"] : []);
    const event = await tx.outreachEvent.create({ data: { prospectId: p.id, method: "linkedin", step: "li_side", outcome: input.move, kpis: JSON.stringify(kpis), day: ymdToDate(ukToday(now)), at: now, before: snapshot(p), after: snapshot(after), byId: input.userId } });
    return { eventId: event.id, name: p.contactName || p.company };
  });
}

/** Numbers a move to this Instagram stage counts towards. */
const STAGE_KPIS: Partial<Record<IgStage, KpiKey[]>> = {
  opener_sent: ["ig_dms"],
  replied: ["ig_replies"],
  positive: ["ig_replies", "ig_positive"],
  script_sent: ["ig_scripts"],
  link_sent: ["ig_links"],
  booked: ["ig_booked"],
};
const STAGE_NEXT: Partial<Record<IgStage, { action: string; days: number }>> = {
  opener_sent: { action: STEPS.ig_nudge_1.action, days: 1 },
  replied: { action: "Answer them on Instagram", days: 0 },
  positive: { action: STEPS.ig_script.action, days: 1 },
  script_sent: { action: STEPS.ig_script_nudge.action, days: 1 },
  link_sent: { action: STEPS.ig_link_nudge.action, days: 2 },
  booked: { action: "Prepare for the call", days: 0 },
};

/** Set an Instagram stage directly (the picker). Counted and undoable like a tick. */
export async function setIgStage(input: { prospectId: string; stage: IgStage; userId: string; now?: Date }) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const p = await tx.prospect.findUnique({ where: { id: input.prospectId } });
    if (!p) throw new WorkflowError("That person no longer exists.");
    if (p.igStage === input.stage) return { company: p.company, eventId: null };
    const kpis = await countable(tx, p.id, STAGE_KPIS[input.stage] ?? []);
    const next = STAGE_NEXT[input.stage];
    const reached = !["to_dm", "lost"].includes(input.stage);
    await updateLocked(tx, p, {
      igStage: input.stage,
      igStageAt: now,
      outreachStep: null,
      outreachCount: 0,
      ...(next ? { nextAction: next.action, nextActionDueAt: dueIn(next.days, now) } : {}),
      ...(reached && !p.firstTouchAt ? { firstTouchAt: now } : {}),
      ...(["replied", "positive"].includes(input.stage) ? { repliedAt: p.repliedAt ?? now } : {}),
      ...(input.stage === "positive" ? { positiveReplyAt: p.positiveReplyAt ?? now } : {}),
    });
    const after = await tx.prospect.findUniqueOrThrow({ where: { id: p.id } });
    const event = await tx.outreachEvent.create({
      data: { prospectId: p.id, method: "instagram", step: "stage", outcome: input.stage, kpis: JSON.stringify(kpis), day: ymdToDate(ukToday(now)), at: now, before: snapshot(p), after: snapshot(after), byId: input.userId },
    });
    return { company: p.company, eventId: event.id };
  });
}

/**
 * Take the last tick for a person back: their record returns to exactly what
 * it was and the number drops. Refused when something else has happened to
 * them since, because restoring the old state would erase that.
 */
export async function undoEvent(eventId: string, now = new Date()): Promise<{ company: string }> {
  return prisma.$transaction(async (tx) => {
    const e = await tx.outreachEvent.findUnique({ where: { id: eventId }, include: { prospect: true } });
    if (!e) throw new WorkflowError("There is nothing to undo.");
    const claimed = await tx.outreachEvent.updateMany({ where: { id: e.id, undoneAt: null }, data: { undoneAt: now } });
    if (claimed.count !== 1) throw new WorkflowError("That was already undone.");
    if (e.prospect) {
      const newer = await tx.outreachEvent.findFirst({ where: { prospectId: e.prospectId, undoneAt: null, at: { gt: e.at } }, select: { id: true } });
      if (newer || !unchanged(e.prospect, e.after)) throw new WorkflowError("Something else has happened with this person since, so it can't be undone here. Open their record to change it.");
      await tx.prospect.update({ where: { id: e.prospect.id }, data: readSnap(e.before) });
      if (e.step === "call" && e.outcome === "never" && e.prospect.noContactAt) await releaseTwins(tx, e.prospect.noContactAt);
      if (e.touchId) await tx.prospectTouch.deleteMany({ where: { id: e.touchId } });
    }
    // A logged reply also created an inbox entry; take that back with it.
    if (e.inquiryId && (e.step === "reply" || e.step === "booked")) {
      const msg = await tx.leadMessage.findFirst({ where: { inquiryId: e.inquiryId, externalRef: `logged:${e.id}` } });
      if (msg) await tx.leadMessage.delete({ where: { id: msg.id } });
      const was = (JSON.parse(e.before) as { _inquiry?: Record<string, string | null> | null })._inquiry;
      if (was) {
        const date = (v: string | null) => (v ? new Date(v) : null);
        await tx.inquiry.updateMany({ where: { id: e.inquiryId }, data: { category: was.category, stage: was.stage ?? "inquiry", closedAt: date(was.closedAt), followUpAt: date(was.followUpAt), answeredAt: date(was.answeredAt) } });
      } else await tx.inquiry.deleteMany({ where: { id: e.inquiryId } });
    }
    return { company: e.prospect?.company ?? "" };
  });
}

/** Counted numbers per UK day, from ticks that still stand. */
export async function countedKpis(start: string, end: string): Promise<Values> {
  const rows = await prisma.outreachEvent.findMany({ where: { undoneAt: null, day: { gte: ymdToDate(start), lte: ymdToDate(end) } }, select: { day: true, kpis: true } });
  const values: Values = {};
  for (const r of rows) {
    const day = (values[dateToYmd(r.day)] ??= {});
    for (const k of JSON.parse(r.kpis) as string[]) day[k] = (day[k] ?? 0) + 1;
  }
  return values;
}

/** Today's ticks for a method, newest first, for the "done today" list and undo. */
export async function doneToday(method: MethodKey, today: string) {
  const rows = await prisma.outreachEvent.findMany({
    where: { method, undoneAt: null, day: ymdToDate(today), step: { notIn: ["reply"] } },
    orderBy: { at: "desc" },
    take: 200,
    include: { prospect: { select: { company: true, contactName: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.prospect?.contactName || r.prospect?.company || "Someone", outcome: r.outcome, step: r.step, at: r.at }));
}
