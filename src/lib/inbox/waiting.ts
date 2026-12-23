import "server-only";
import type { Prospect } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { cleanText } from "@/lib/text/clean";
import { log } from "@/lib/log";
import { routeOwner, type LeadChannel } from "@/lib/leads";
import { ukToday, ymdToDate } from "@/lib/owner/kpis";
import { countable, dueIn, snapshot, updateLocked } from "@/lib/owner/outreach-log";
import { NOT_NOW_DAYS, STEPS, currentStep, methodOfChannel, replyKpis, type MethodKey, type ReplyAnswer } from "@/lib/owner/outreach";
import { IG_REPLIES, fillCopy } from "@/lib/owner/outreach-copy";
import { replyClock, workingMinutesBetween, type Clock } from "./availability";
import { REMINDER_MINUTES } from "./config";
import { draftInboxReply, internalOrgId, readSignals } from "./index";
import { ownerNotifier } from "./notify";

/**
 * Who is waiting on the owner, for how long, and what they are told about it.
 *
 * Someone is waiting while they have written something newer than the last
 * answer. The clock starts at the first unanswered message, not the latest,
 * so a second "hello?" does not reset it.
 */

export const CHANNEL_NAME: Record<string, string> = {
  email: "Email",
  linkedin_dm: "LinkedIn",
  instagram_dm: "Instagram",
  website_form: "Website form",
  phone: "Phone",
  x_dm: "X",
  referral: "Referral",
  manual: "Logged by you",
  other: "Other",
};
export const METHOD_CHANNEL: Record<MethodKey, LeadChannel> = { dream100: "linkedin_dm", instagram: "instagram_dm", linkedin: "linkedin_dm", calls: "phone", email: "email" };

/** Messages that never need an answer. */
const QUIET = ["unsubscribe", "spam", "out_of_office"];

export type WaitingPerson = {
  id: string;
  name: string;
  company: string | null;
  channel: string;
  channelName: string;
  /** First message they are waiting on an answer to. Null for a follow-up that is due. */
  since: Date | null;
  clock: Clock | null;
  said: string | null;
  prospectId: string | null;
};

export async function waitingPeople(now = new Date()): Promise<WaitingPerson[]> {
  const org = await prisma.organization.findFirst({ where: { kind: "internal" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!org) return [];
  const rows = await prisma.inquiry.findMany({
    where: { orgId: org.id, stage: { in: ["inquiry", "qualified"] }, OR: [{ category: null }, { category: { notIn: QUIET } }] },
    include: { messages: { orderBy: { occurredAt: "asc" }, select: { direction: true, body: true, occurredAt: true }, take: 200 } },
    orderBy: { occurredAt: "asc" },
    take: 500,
  });
  const people: WaitingPerson[] = [];
  for (const r of rows) {
    const since = waitingSince(r);
    const followUp = !since && r.followUpAt !== null && r.followUpAt <= now;
    if (!since && !followUp) continue;
    const said = [...r.messages].reverse().find((m) => m.direction === "in" && m.body)?.body ?? null;
    people.push({ id: r.id, name: r.name, company: r.company, channel: r.channel, channelName: CHANNEL_NAME[r.channel] ?? r.channel, since, clock: since ? replyClock(since, now) : null, said, prospectId: r.prospectId });
  }
  // Least time left first; follow-ups that are due come after anyone waiting.
  return people.sort((a, b) => (a.clock?.leftMs ?? Infinity) - (b.clock?.leftMs ?? Infinity) || a.name.localeCompare(b.name));
}

/** When the person started waiting, or null when they are not. */
export function waitingSince(i: { answeredAt: Date | null; occurredAt: Date; firstResponseAt: Date | null; messages: { direction: string; occurredAt: Date }[] }): Date | null {
  const lastOut = i.messages.filter((m) => m.direction === "out").at(-1)?.occurredAt ?? null;
  const answered = Math.max(i.answeredAt?.getTime() ?? 0, lastOut?.getTime() ?? 0);
  const ins = i.messages.filter((m) => m.direction === "in");
  if (!ins.length) return answered || i.firstResponseAt ? null : i.occurredAt;
  return ins.find((m) => m.occurredAt.getTime() > answered)?.occurredAt ?? null;
}

export async function waitingCount(now = new Date()): Promise<number> {
  return (await waitingPeople(now)).filter((p) => p.since).length;
}

/** Median working minutes to a first answer over the last 30 days, or null with nothing answered. */
export async function usualReplyMinutes(now = new Date()): Promise<{ minutes: number; from: number } | null> {
  const org = await prisma.organization.findFirst({ where: { kind: "internal" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!org) return null;
  const rows = await prisma.inquiry.findMany({ where: { orgId: org.id, firstResponseAt: { not: null }, occurredAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } }, select: { occurredAt: true, firstResponseAt: true } });
  if (!rows.length) return null;
  const m = rows.map((r) => workingMinutesBetween(r.occurredAt, r.firstResponseAt!)).sort((a, b) => a - b);
  return { minutes: m[Math.floor((m.length - 1) / 2)], from: m.length };
}

/* ------------------------------- One person ------------------------------- */

export type HistoryLine = { at: Date; text: string };

/** Everything known about one person, oldest first, in plain words. */
export async function personHistory(inquiryId: string): Promise<HistoryLine[]> {
  const orgId = await internalOrgId();
  const i = await prisma.inquiry.findFirst({ where: { id: inquiryId, orgId }, include: { messages: { orderBy: { occurredAt: "asc" }, take: 200 } } });
  if (!i) return [];
  const touches = i.prospectId ? await prisma.prospectTouch.findMany({ where: { prospectId: i.prospectId, kind: { not: "reply" } }, orderBy: { at: "asc" }, take: 100 }) : [];
  return [
    ...touches.map((t) => ({ at: t.at, text: t.note ?? `${t.kind.replace(/_/g, " ")}${t.channel ? ` on ${t.channel}` : ""}` })),
    ...i.messages.map((m) => ({ at: m.occurredAt, text: m.direction === "in" ? (m.body ? `They said: “${m.body}”` : "They replied") : m.body ? `You said: “${m.body}”` : "You answered" })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
}

/* -------------------------------- Answered -------------------------------- */

type AnswerBefore = { answeredAt: string | null; firstResponseAt: string | null; followUpAt: string | null; draftId: string | null; draftStatus: string | null; messageId: string | null };

/** Days after an answer before they come back as a follow-up (reply method: every 2-3 days). */
export const FOLLOW_UP_DAYS = 2;

/**
 * The owner has answered on the channel itself. Stops the clock, keeps what was
 * sent, and brings them back in two days if they go quiet. Nothing is sent.
 */
export async function markAnswered(input: { inquiryId: string; body?: string | null; userId: string; now?: Date }) {
  const now = input.now ?? new Date();
  const orgId = await internalOrgId();
  return prisma.$transaction(async (tx) => {
    const i = await tx.inquiry.findFirst({ where: { id: input.inquiryId, orgId }, include: { replyDrafts: { where: { status: { in: ["draft", "approved"] } }, orderBy: { createdAt: "desc" }, take: 1 } } });
    if (!i) throw new WorkflowError("That person is no longer in the inbox.");
    const draft = i.replyDrafts[0] ?? null;
    const body = input.body?.trim().slice(0, 5000) ?? "";
    const claimed = await tx.inquiry.updateMany({ where: { id: i.id, answeredAt: i.answeredAt, updatedAt: i.updatedAt }, data: { answeredAt: now, firstResponseAt: i.firstResponseAt ?? now, followUpAt: dueIn(FOLLOW_UP_DAYS, now) } });
    if (claimed.count !== 1) throw new WorkflowError("That was already marked. Refresh to see the latest.");
    const message = await tx.leadMessage.create({ data: { orgId, inquiryId: i.id, direction: "out", channel: i.channel, body, occurredAt: now, createdById: input.userId } });
    if (draft) await tx.replyDraft.update({ where: { id: draft.id }, data: { status: "sent", ...(body ? { body } : {}), sentById: input.userId, sentAt: now } });
    const before: AnswerBefore = { answeredAt: i.answeredAt?.toISOString() ?? null, firstResponseAt: i.firstResponseAt?.toISOString() ?? null, followUpAt: i.followUpAt?.toISOString() ?? null, draftId: draft?.id ?? null, draftStatus: draft?.status ?? null, messageId: message.id };
    const e = await tx.outreachEvent.create({ data: { inquiryId: i.id, method: "email", step: "answer", outcome: "answered", day: ymdToDate(ukToday(now)), at: now, before: JSON.stringify(before), after: JSON.stringify({ answeredAt: now.toISOString() }), byId: input.userId } });
    return { eventId: e.id, name: i.name };
  });
}

export async function undoAnswered(eventId: string, now = new Date()) {
  const orgId = await internalOrgId();
  return prisma.$transaction(async (tx) => {
    const e = await tx.outreachEvent.findUnique({ where: { id: eventId } });
    if (!e?.inquiryId || e.step !== "answer") throw new WorkflowError("There is nothing to undo.");
    const claimed = await tx.outreachEvent.updateMany({ where: { id: e.id, undoneAt: null }, data: { undoneAt: now } });
    if (claimed.count !== 1) throw new WorkflowError("That was already undone.");
    const b = JSON.parse(e.before) as AnswerBefore;
    const after = JSON.parse(e.after) as { answeredAt: string };
    const i = await tx.inquiry.findFirst({ where: { id: e.inquiryId, orgId } });
    if (!i || i.answeredAt?.toISOString() !== after.answeredAt) throw new WorkflowError("You have answered them again since, so this can't be undone.");
    const d = (v: string | null) => (v ? new Date(v) : null);
    await tx.inquiry.update({ where: { id: i.id }, data: { answeredAt: d(b.answeredAt), firstResponseAt: d(b.firstResponseAt), followUpAt: d(b.followUpAt) } });
    if (b.messageId) await tx.leadMessage.deleteMany({ where: { id: b.messageId } });
    if (b.draftId) await tx.replyDraft.updateMany({ where: { id: b.draftId, status: "sent" }, data: { status: b.draftStatus ?? "draft", sentAt: null, sentById: null } });
    return { name: i.name };
  });
}

/* ------------------------------- Log a reply ------------------------------ */

/** The method a reply from this person belongs to: where they are now, else their channel. */
export function methodOf(p: Prospect): MethodKey {
  const step = currentStep(p);
  if (step) return STEPS[step].method;
  return p.igStage ? "instagram" : (methodOfChannel(p.channel) ?? "email");
}

export type LoggedReply = { eventId: string; name: string; message: string; suggested: string | null; inquiryId: string };

/**
 * A reply the app could not see (a LinkedIn message answered by hand). One tap
 * records it, counts it, moves the person on and, when they need an answer,
 * puts them in the inbox with one suggested.
 */
export async function logReply(input: { prospectId: string; answer: ReplyAnswer; text?: string | null; userId: string; now?: Date }): Promise<LoggedReply> {
  const now = input.now ?? new Date();
  const orgId = await internalOrgId();
  const text = input.text ? cleanText(input.text, 5000) : "";
  const { eventId, inquiryId, name, firm, method } = await prisma.$transaction(async (tx) => {
    const p = await tx.prospect.findUnique({ where: { id: input.prospectId } });
    if (!p) throw new WorkflowError("That person no longer exists.");
    const last = await tx.outreachEvent.findFirst({ where: { prospectId: p.id, step: "reply", undoneAt: null, at: { gte: new Date(now.getTime() - 60_000) } }, select: { id: true } });
    if (last) throw new WorkflowError("You logged a reply from them a moment ago. Undo it first if it was wrong.");
    const method = methodOf(p);
    const ig = p.igStage !== null;
    const kpis = await countable(tx, p.id, replyKpis(method, input.answer));
    const waits = input.answer === "yes" || input.answer === "question";
    const backAt = dueIn(NOT_NOW_DAYS, now);
    await updateLocked(tx, p, {
      repliedAt: p.repliedAt ?? now,
      outreachCount: 0,
      ...(input.answer === "yes" ? { positiveReplyAt: p.positiveReplyAt ?? now } : {}),
      ...(waits
        ? { state: "replied", outreachStep: null, ...(ig ? { igStage: input.answer === "yes" && method === "instagram" ? "positive" : "replied", igStageAt: now } : {}), nextAction: input.answer === "yes" && method === "instagram" ? STEPS.ig_script.action : "Follow up if they go quiet", nextActionDueAt: dueIn(FOLLOW_UP_DAYS, now) }
        : input.answer === "not_now"
          ? { state: "follow_up", outreachStep: "done", ...(ig ? { igStage: "replied", igStageAt: now } : {}), nextAction: "Check back in, they said not now", nextActionDueAt: backAt }
          : { state: "lost", outreachStep: "done", closedAt: now, closedReason: "Said no", ...(ig ? { igStage: "lost", igStageAt: now } : {}), nextAction: null, nextActionDueAt: null }),
    });
    const after = await tx.prospect.findUniqueOrThrow({ where: { id: p.id } });
    const touch = await tx.prospectTouch.create({ data: { prospectId: p.id, at: now, kind: "reply", channel: method, note: `Reply logged: ${input.answer.replace("_", " ")}`, byId: input.userId } });

    const open = await tx.inquiry.findFirst({ where: { orgId, prospectId: p.id, stage: { notIn: ["won", "lost"] } }, orderBy: { createdAt: "desc" } });
    const category = { yes: "interested", question: "question", not_now: "not_now", no: "objection" }[input.answer];
    const fields = { category, ...(input.answer === "no" ? { stage: "lost", closedAt: now, followUpAt: null } : input.answer === "not_now" ? { followUpAt: backAt } : { followUpAt: null }) };
    const inquiry = open
      ? await tx.inquiry.update({ where: { id: open.id }, data: fields })
      : await tx.inquiry.create({
          data: { orgId, name: p.contactName || p.company, company: p.company, link: p.igHandle ? `https://www.instagram.com/${p.igHandle}/` : p.website, channel: METHOD_CHANNEL[method], source: "outbound", ownerId: await routeOwner(orgId), occurredAt: now, evidenceBasis: "client_reported", evidenceSource: "logged by hand", prospectId: p.id, ...fields },
        });
    const before = { ...(JSON.parse(snapshot(p)) as Record<string, unknown>), _inquiry: open ? { category: open.category, stage: open.stage, closedAt: open.closedAt, followUpAt: open.followUpAt, answeredAt: open.answeredAt } : null };
    const event = await tx.outreachEvent.create({
      data: { prospectId: p.id, inquiryId: inquiry.id, method, step: "reply", outcome: input.answer, kpis: JSON.stringify(kpis), day: ymdToDate(ukToday(now)), at: now, before: JSON.stringify(before), after: snapshot(after), touchId: touch.id, byId: input.userId },
    });
    await tx.leadMessage.create({ data: { orgId, inquiryId: inquiry.id, direction: "in", channel: inquiry.channel, body: text, externalRef: `logged:${event.id}`, occurredAt: now, createdById: input.userId } });
    // "Not now" and "no" are not waiting on anything: no clock runs.
    if (!waits) await tx.inquiry.update({ where: { id: inquiry.id }, data: { answeredAt: now } });
    return { eventId: event.id, inquiryId: inquiry.id, name: inquiry.name, firm: p.company, method };
  });

  // The owner is here, so no "someone replied" reminder for this one.
  const row = await prisma.inquiry.findUniqueOrThrow({ where: { id: inquiryId }, select: { inboxSignals: true } });
  await prisma.inquiry.update({ where: { id: inquiryId }, data: { inboxSignals: JSON.stringify({ ...readSignals(row.inboxSignals), remindedFor: now.toISOString(), reminded: 0 }) } });

  let suggested: string | null = null;
  if (input.answer === "yes" && method === "instagram") {
    suggested = fillCopy(IG_REPLIES.yes, { name, firm });
    await prisma.replyDraft.updateMany({ where: { inquiryId, status: "draft" }, data: { status: "discarded" } });
    await prisma.replyDraft.create({ data: { orgId, inquiryId, body: suggested, generatedBy: "human", createdById: input.userId } });
  } else if (method === "instagram" && input.answer === "question" && /\b(how much|costs?|pric(e|es|ing)|charge|fees?)\b/i.test(text)) {
    suggested = IG_REPLIES.price;
    await prisma.replyDraft.create({ data: { orgId, inquiryId, body: suggested, generatedBy: "human", createdById: input.userId } });
  } else if (input.answer === "yes" || input.answer === "question") {
    try {
      suggested = (await draftInboxReply(inquiryId, input.userId, now)).body;
    } catch (e) {
      log("warn", "inbox.draft_failed", { inquiryId, error: e instanceof Error ? e.message : String(e) });
    }
  } else suggested = fillCopy(input.answer === "not_now" ? IG_REPLIES.not_now : IG_REPLIES.no, { name, firm });

  const message = {
    yes: "Saved. They're in your inbox with a reply ready.",
    question: "Saved. They're in your inbox with a suggested answer.",
    not_now: `Saved. They'll come back in ${NOT_NOW_DAYS} days.`,
    no: "Closed. They won't be on any of your lists again.",
  }[input.answer];
  return { eventId, inquiryId, name, message, suggested };
}

/** They booked: closes the conversation, moves their record on and counts it. */
export async function bookFromInbox(inquiryId: string, userId: string, now = new Date()) {
  const orgId = await internalOrgId();
  return prisma.$transaction(async (tx) => {
    const i = await tx.inquiry.findFirst({ where: { id: inquiryId, orgId } });
    if (!i) throw new WorkflowError("That person is no longer in the inbox.");
    if (i.stage === "call_booked") throw new WorkflowError("That was already marked as booked.");
    await tx.inquiry.update({ where: { id: i.id }, data: { stage: "call_booked", followUpAt: null, answeredAt: now, firstResponseAt: i.firstResponseAt ?? now } });
    const p = i.prospectId ? await tx.prospect.findUnique({ where: { id: i.prospectId } }) : null;
    if (!p) return { name: i.name, prospectId: null };
    const ig = p.igStage !== null;
    const kpis = await countable(tx, p.id, ig ? ["ig_booked"] : []);
    await updateLocked(tx, p, { state: "booked", outreachStep: "done", outreachCount: 0, repliedAt: p.repliedAt ?? now, positiveReplyAt: p.positiveReplyAt ?? now, ...(ig ? { igStage: "booked", igStageAt: now } : {}), nextAction: "Prepare for the call", nextActionDueAt: dueIn(0, now) });
    const after = await tx.prospect.findUniqueOrThrow({ where: { id: p.id } });
    const touch = await tx.prospectTouch.create({ data: { prospectId: p.id, at: now, kind: "booking", channel: p.channel, note: "Booked a call", byId: userId } });
    const before = { ...(JSON.parse(snapshot(p)) as Record<string, unknown>), _inquiry: { category: i.category, stage: i.stage, closedAt: i.closedAt, followUpAt: i.followUpAt, answeredAt: i.answeredAt } };
    await tx.outreachEvent.create({ data: { prospectId: p.id, inquiryId: i.id, method: methodOf(p), step: "booked", outcome: "booked", kpis: JSON.stringify(kpis), day: ymdToDate(ukToday(now)), at: now, before: JSON.stringify(before), after: snapshot(after), touchId: touch.id, byId: userId } });
    return { name: i.name, prospectId: p.id };
  });
}

/* -------------------------------- Reminders ------------------------------- */

/** Older than this and a reminder would only be noise. */
const STALE_MINUTES = 120;

/**
 * Tell the owner about anyone waiting, at 0, 5 and 15 working minutes. Safe to
 * call as often as you like: each person gets each reminder once, and a late
 * call sends only the latest one due. Does nothing until Slack is connected.
 */
export async function remindWaiting(now = new Date()): Promise<number> {
  const notifier = ownerNotifier();
  if (!notifier.notifyWaiting) return 0;
  let sent = 0;
  for (const p of await waitingPeople(now)) {
    if (!p.since || !p.clock?.running) continue;
    const waited = workingMinutesBetween(p.since, now);
    if (waited > STALE_MINUTES) continue;
    const level = [...REMINDER_MINUTES].reverse().find((m) => waited >= m);
    if (level === undefined) continue;
    const row = await prisma.inquiry.findUnique({ where: { id: p.id }, select: { inboxSignals: true } });
    if (!row) continue;
    const signals = readSignals(row.inboxSignals);
    const since = p.since.toISOString();
    if (signals.remindedFor === since && (signals.reminded ?? -1) >= level) continue;
    // Claim it first, so two callers at once cannot both send.
    const claimed = await prisma.inquiry.updateMany({ where: { id: p.id, inboxSignals: row.inboxSignals }, data: { inboxSignals: JSON.stringify({ ...signals, remindedFor: since, reminded: level }) } });
    if (claimed.count !== 1) continue;
    try {
      await notifier.notifyWaiting({ inquiryId: p.id, name: p.name, channel: p.channelName, minutes: level });
      sent++;
    } catch (e) {
      log("warn", "inbox.remind_failed", { inquiryId: p.id, error: e instanceof Error ? e.message : String(e) });
      await prisma.inquiry.updateMany({ where: { id: p.id }, data: { inboxSignals: row.inboxSignals } });
    }
  }
  return sent;
}
