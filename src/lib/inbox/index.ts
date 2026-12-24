import "server-only";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { identityOf, stopTwins } from "@/lib/owner/stop-list";
import { runGeneration, runStructured } from "@/lib/ai";
import { inboxClassifyPrompt, inboxReplyPrompt } from "@/lib/ai/prompts";
import { fence, neutralise } from "@/lib/ai/untrusted";
import { approveDraft, ingestLead, markDraftSent, setFollowUp, type LeadChannel } from "@/lib/leads";
import { log } from "@/lib/log";
import { firstResponse, proposeCallSlots } from "./availability";
import { classifyByRules } from "./classify-rules";
import { checkDraft, composeTemplateDraft, firstName } from "./draft-rules";
import { isHot, ownerNotifier } from "./notify";
import { scoreLead } from "./scoring";
import { sendReply, type SendResult } from "./sender";
import {
  DRAFTABLE,
  INBOX_CATEGORIES,
  INBOX_SOURCES,
  SOURCE_CHANNEL,
  SOURCE_ORIGIN,
  type InboxCategory,
  type InboxSignals,
  type InboxSource,
  type NormalisedInbound,
} from "./types";

/**
 * The owner inbox: Threadline's own lead replies from cold email (Smartlead),
 * LinkedIn (HeyReach), Instagram (ManyChat) and the quiz, in one list.
 *
 * Built on the lead inbox (src/lib/leads): every message is an Inquiry plus a
 * LeadMessage in the internal workspace, repeats are ignored by externalRef,
 * and replies are ReplyDrafts. This module adds triage (category, score,
 * hot-lead notification) and the owner's one-click flow.
 *
 * It never sends on its own. A draft is written; the owner edits it and
 * presses Approve and send, which records the approval and hands the text to
 * the sender stub (src/lib/inbox/sender.ts). No sender is registered, so
 * nothing leaves; the owner sends it and presses Mark sent.
 */

export async function internalOrgId() {
  const org = await prisma.organization.findFirst({ where: { kind: "internal" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!org) throw new WorkflowError("There is no internal Threadline workspace to receive leads.");
  return org.id;
}

export function readSignals(raw: string | null | undefined): InboxSignals {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as InboxSignals) : {};
  } catch {
    return {};
  }
}

const isCategory = (v: unknown): v is InboxCategory => typeof v === "string" && (INBOX_CATEGORIES as readonly string[]).includes(v);

/* -------------------------------- Ingest -------------------------------- */

export type IngestOutcome = {
  inquiryId: string;
  created: boolean;
  merged: boolean;
  duplicate: boolean;
  category: InboxCategory | null;
  score: number | null;
  draftId: string | null;
  notified: boolean;
};

/** Take one normalised inbound message: store it, triage it, draft a reply when it wants one. */
export async function ingestInbound(lead: NormalisedInbound, now = new Date()): Promise<IngestOutcome> {
  const orgId = await internalOrgId();
  const r = await ingestLead(
    orgId,
    {
      name: lead.name,
      email: lead.email,
      company: lead.company,
      channel: SOURCE_CHANNEL[lead.source],
      message: lead.message,
      profileUrl: lead.profileUrl,
      externalRef: lead.externalRef,
      occurredAt: lead.occurredAt,
      source: SOURCE_ORIGIN[lead.source],
    },
    { source: `inbound:${lead.source}` },
  );
  if (r.duplicate) return { ...r, category: null, score: null, draftId: null, notified: false };

  const triage = await triageInquiry(orgId, r.inquiryId, lead);
  await linkProspect(r.inquiryId, triage.category, now);
  let draftId: string | null = null;
  if (DRAFTABLE.includes(triage.category)) {
    try {
      draftId = (await draftInboxReply(r.inquiryId, null, now)).id;
    } catch (e) {
      log("warn", "inbox.draft_failed", { inquiryId: r.inquiryId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  try {
    const { remindWaiting } = await import("./waiting");
    await remindWaiting(now);
  } catch (e) {
    log("warn", "inbox.remind_failed", { inquiryId: r.inquiryId, error: e instanceof Error ? e.message : String(e) });
  }
  return { ...r, category: triage.category, score: triage.score, draftId, notified: triage.notified };
}

/**
 * An email or message from somebody already on a sales list: join the two up,
 * so their number shows beside the reply and nobody rings them as a stranger.
 * "Take me off your list" stops every channel, not only email.
 */
export async function linkProspect(inquiryId: string, category: InboxCategory, now = new Date()) {
  const i = await prisma.inquiry.findUniqueOrThrow({ where: { id: inquiryId }, select: { name: true, company: true, email: true, prospectId: true } });
  if (category === "unsubscribe") {
    const p = i.prospectId ? await prisma.prospect.findUnique({ where: { id: i.prospectId } }) : null;
    await stopTwins(prisma, p ? { ...identityOf(p), email: i.email ?? p.email } : { name: i.name, company: i.company, email: i.email }, now);
    if (p && !p.noContactAt) await prisma.prospect.update({ where: { id: p.id }, data: { noContactAt: now } });
    return;
  }
  if (!i.email || category === "spam") return;
  const p = i.prospectId ? null : await prisma.prospect.findFirst({ where: { email: { equals: i.email, mode: "insensitive" }, noContactAt: null, state: { notIn: ["won", "lost", "not_fit"] } }, orderBy: { createdAt: "asc" } });
  if (!p) return;
  await prisma.inquiry.update({ where: { id: inquiryId }, data: { prospectId: p.id } });
  // An auto-reply isn't an answer: they stay on their list.
  if (category !== "out_of_office" && ["new", "qualified_a", "qualified_b", "contacted"].includes(p.state)) await prisma.prospect.update({ where: { id: p.id }, data: { state: "replied", outreachStep: null, outreachCount: 0, repliedAt: p.repliedAt ?? now, ...(p.igStage ? { igStage: "replied", igStageAt: now } : {}), nextAction: "Follow up if they go quiet", nextActionDueAt: new Date(now.getTime() + 2 * 86_400_000) } });
}

/** Classify the newest message, re-score the lead, and ping the owner once if it turned hot. */
export async function triageInquiry(orgId: string, inquiryId: string, lead: Pick<NormalisedInbound, "source" | "message" | "engagement" | "quiz" | "context">) {
  const inquiry = await prisma.inquiry.findFirstOrThrow({ where: { id: inquiryId, orgId } });
  const prev = readSignals(inquiry.inboxSignals);
  const inboundCount = await prisma.leadMessage.count({ where: { inquiryId, direction: "in" } });
  const opened = lead.engagement.opened === true || prev.engagement?.opened === true ? true : lead.engagement.opened === false || prev.engagement?.opened === false ? false : null;
  const engagement = { replied: lead.engagement.replied || Boolean(prev.engagement?.replied), opened };
  const quiz = lead.quiz ?? prev.quiz ?? null;

  const cls = await classifyMessage(orgId, inquiryId, lead.message, lead.source);
  const { score, parts } = scoreLead({ engagement, inboundCount, email: inquiry.email, quiz, category: cls.category });
  const hot = isHot(cls.category, score) && !prev.notifiedAt;

  const signals: InboxSignals = {
    sources: Array.from(new Set([...(prev.sources ?? []), lead.source])),
    engagement,
    quiz,
    inboundCount,
    scoreParts: parts,
    classifiedBy: cls.by,
    reason: cls.reason,
    context: lead.context ?? prev.context ?? null,
    notifiedAt: prev.notifiedAt ?? null,
    remindedFor: prev.remindedFor ?? null,
    reminded: prev.reminded,
  };
  let notified = false;
  if (hot) {
    try {
      await ownerNotifier().notifyHotLead({ inquiryId, name: inquiry.name, source: lead.source, category: cls.category, score });
      signals.notifiedAt = new Date().toISOString();
      notified = true;
    } catch (e) {
      log("warn", "inbox.notify_failed", { inquiryId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  await prisma.inquiry.update({ where: { id: inquiryId }, data: { category: cls.category, leadScore: score, inboxSignals: JSON.stringify(signals) } });
  return { category: cls.category, score, parts, notified };
}

/** Classify through the AI layer; the rule classifier answers in demo mode and whenever the model fails. */
export async function classifyMessage(orgId: string, inquiryId: string, text: string, source: InboxSource) {
  const rules = classifyByRules(text, { source });
  try {
    const { data, meta } = await runStructured(
      inboxClassifyPrompt({ source, channel: SOURCE_CHANNEL[source], message: fence("m1", neutralise(text, 2000).text) }),
      { orgId, userId: null, kind: "inbox_classify", entityType: "inquiry", entityId: inquiryId, demoContext: { inboxRuleClassification: rules }, timeoutMs: 20_000 },
      (value) => {
        const v = (value ?? {}) as Record<string, unknown>;
        if (!isCategory(v.category)) return { success: false, error: "category is not one of the seven" };
        const confidence = typeof v.confidence === "number" ? Math.max(0, Math.min(1, v.confidence)) : 0.5;
        return { success: true, data: { category: v.category, confidence, reason: typeof v.reason === "string" ? v.reason.slice(0, 200) : "" } };
      },
    );
    return { ...data, by: (meta.isDemo ? "demo" : "ai") as "demo" | "ai" };
  } catch (e) {
    log("warn", "inbox.classify_fallback", { inquiryId, error: e instanceof Error ? e.message : String(e) });
    return { ...rules, by: "rules" as const };
  }
}

/* -------------------------------- Drafts -------------------------------- */

async function signOffFor(userId: string | null) {
  if (!userId) return null;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  const n = u ? firstName(u.name) : "there";
  return n === "there" ? null : n;
}

/**
 * Draft a reply for an interested lead or a question. The model's draft is
 * kept only if it passes the rules (no banned words, no price, short, offers
 * the call times); otherwise the template draft is used. Any earlier unsent
 * draft for the lead is discarded so there is one current draft.
 */
export async function draftInboxReply(inquiryId: string, userId: string | null, now = new Date()) {
  const orgId = await internalOrgId();
  const i = await prisma.inquiry.findFirst({ where: { id: inquiryId, orgId }, include: { messages: { orderBy: { occurredAt: "asc" }, take: 20 } } });
  if (!i) throw new WorkflowError("That lead no longer exists.");
  const category: InboxCategory = isCategory(i.category) ? i.category : "question";
  if (!DRAFTABLE.includes(category)) throw new WorkflowError("Replies are drafted for interested leads and questions only.");

  const slots = proposeCallSlots(now, 3);
  const signOff = await signOffFor(i.ownerId ?? userId);
  const template = composeTemplateDraft({ name: i.name, category, slots, signOff });
  let body = template;
  let isDemo = false;
  let origin: "ai" | "demo" | "template" = "template";
  try {
    const thread = i.messages.length
      ? i.messages.map((m, n) => (m.direction === "in" ? `From the lead:\n${fence(`m${n + 1}`, neutralise(m.body, 1500).text)}` : `Us: ${m.body}`)).join("\n\n")
      : "(no message text recorded)";
    const { result, meta } = await runGeneration(
      inboxReplyPrompt({ leadName: i.name, channel: i.channel, category, thread, slots: slots.map((s) => s.label), signOff }),
      { orgId, userId, kind: "inbox_reply", entityType: "inquiry", entityId: i.id, demoContext: { inboxTemplateDraft: template }, timeoutMs: 30_000 },
    );
    const text = result.text.trim();
    const problems = checkDraft(text, slots);
    if (problems.length === 0) {
      body = text;
      isDemo = meta.isDemo;
      origin = meta.isDemo ? "demo" : "ai";
    } else {
      log("warn", "inbox.draft_rejected", { inquiryId: i.id, problems });
    }
  } catch (e) {
    log("warn", "inbox.draft_fallback", { inquiryId: i.id, error: e instanceof Error ? e.message : String(e) });
  }

  await prisma.replyDraft.updateMany({ where: { inquiryId: i.id, status: "draft" }, data: { status: "discarded" } });
  const draft = await prisma.replyDraft.create({ data: { orgId, inquiryId: i.id, body: body.slice(0, 5000), generatedBy: "ai", isDemo, createdById: userId } });
  return { ...draft, origin };
}

/* ------------------------------ Owner actions ----------------------------- */

async function inquiryIn(orgId: string, inquiryId: string) {
  const i = await prisma.inquiry.findFirst({ where: { id: inquiryId, orgId } });
  if (!i) throw new WorkflowError("That lead no longer exists.");
  return i;
}

/**
 * One click: save the edited text as approved, then hand it to the sender.
 * With no sender configured (always, in this skeleton) nothing is sent and
 * the draft stays approved for the owner to send and mark.
 */
export async function approveAndSend(draftId: string, userId: string, body: string): Promise<SendResult> {
  const orgId = await internalOrgId();
  await approveDraft(orgId, draftId, userId, body);
  const d = await prisma.replyDraft.findFirstOrThrow({ where: { id: draftId, orgId }, include: { inquiry: true } });
  const result = await sendReply({
    inquiryId: d.inquiryId,
    draftId: d.id,
    channel: d.inquiry.channel as LeadChannel,
    to: { name: d.inquiry.name, email: d.inquiry.email, profileUrl: d.inquiry.link },
    body: d.body,
  });
  if (result.sent) await markDraftSent(orgId, d.id, userId);
  return result;
}

/** The owner sent the approved reply themselves. Sets time to first response. */
export async function markReplySent(draftId: string, userId: string) {
  await markDraftSent(await internalOrgId(), draftId, userId);
}

export async function markBooked(inquiryId: string) {
  const orgId = await internalOrgId();
  await inquiryIn(orgId, inquiryId);
  await prisma.inquiry.update({ where: { id: inquiryId }, data: { stage: "call_booked", followUpAt: null } });
}

/** Snooze reuses the follow-up date: hidden from the open list until then, and a reminder task is made on the day. */
export async function snoozeLead(inquiryId: string, until: Date) {
  if (until.getTime() <= Date.now()) throw new WorkflowError("Snooze until a time in the future.");
  await setFollowUp(await internalOrgId(), inquiryId, until);
}

export async function disqualifyLead(inquiryId: string, reason?: string | null) {
  const orgId = await internalOrgId();
  const i = await inquiryIn(orgId, inquiryId);
  const note = reason?.trim() ? `Disqualified: ${reason.trim().slice(0, 500)}` : "Disqualified";
  await prisma.$transaction([
    prisma.inquiry.update({ where: { id: i.id }, data: { stage: "lost", closedAt: new Date(), followUpAt: null, notes: [i.notes, note].filter(Boolean).join("\n").slice(0, 5000) } }),
    prisma.replyDraft.updateMany({ where: { inquiryId: i.id, status: { in: ["draft", "approved"] } }, data: { status: "discarded" } }),
  ]);
}

/* --------------------------------- Reads --------------------------------- */

export const INBOX_VIEWS = ["open", "snoozed", "booked", "closed", "all"] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

export type InboxFilters = { view?: InboxView; category?: InboxCategory | null; channel?: LeadChannel | null };

function viewWhere(view: InboxView, now: Date) {
  switch (view) {
    case "open":
      return { stage: { in: ["inquiry", "qualified"] }, OR: [{ followUpAt: null }, { followUpAt: { lte: now } }] };
    case "snoozed":
      return { stage: { in: ["inquiry", "qualified"] }, followUpAt: { gt: now } };
    case "booked":
      return { stage: "call_booked" };
    case "closed":
      return { stage: { in: ["won", "lost"] } };
    default:
      return {};
  }
}

/** The list: highest score first, then whoever has waited longest. */
export async function inboxList(filters: InboxFilters = {}, now = new Date()) {
  const orgId = await internalOrgId();
  const rows = await prisma.inquiry.findMany({
    where: { orgId, ...viewWhere(filters.view ?? "open", now), ...(filters.category ? { category: filters.category } : {}), ...(filters.channel ? { channel: filters.channel } : {}) },
    include: {
      messages: { where: { direction: "in" }, orderBy: { occurredAt: "desc" }, take: 1, select: { body: true, occurredAt: true } },
      replyDrafts: { where: { status: { in: ["draft", "approved"] } }, select: { id: true, status: true }, take: 1 },
    },
    take: 300,
  });
  return rows
    .map((r) => {
      const signals = readSignals(r.inboxSignals);
      return {
        id: r.id,
        name: r.name,
        company: r.company,
        email: r.email,
        channel: r.channel,
        source: (signals.sources?.[0] ?? sourceFromEvidence(r.evidenceSource)) as InboxSource | null,
        category: isCategory(r.category) ? r.category : null,
        score: r.leadScore,
        stage: r.stage,
        occurredAt: r.occurredAt,
        lastMessage: r.messages[0]?.body.slice(0, 160) ?? null,
        lastMessageAt: r.messages[0]?.occurredAt ?? r.occurredAt,
        draftStatus: r.replyDrafts[0]?.status ?? null,
        snoozedUntil: r.followUpAt && r.followUpAt > now ? r.followUpAt : null,
        firstResponse: firstResponse(r.occurredAt, r.firstResponseAt, now),
      };
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.occurredAt.getTime() - b.occurredAt.getTime());
}

function sourceFromEvidence(evidence: string | null) {
  const s = evidence?.replace(/^inbound:/, "") ?? "";
  return (INBOX_SOURCES as readonly string[]).includes(s) ? s : null;
}

export async function inboxThread(inquiryId: string, now = new Date()) {
  const orgId = await internalOrgId();
  const i = await prisma.inquiry.findFirst({
    where: { id: inquiryId, orgId },
    include: {
      messages: { orderBy: { occurredAt: "asc" }, take: 200 },
      replyDrafts: { where: { status: { in: ["draft", "approved"] } }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!i) return null;
  return {
    inquiry: i,
    signals: readSignals(i.inboxSignals),
    draft: i.replyDrafts[0] ?? null,
    firstResponse: firstResponse(i.occurredAt, i.firstResponseAt, now),
  };
}

export type InboxRow = Awaited<ReturnType<typeof inboxList>>[number];
