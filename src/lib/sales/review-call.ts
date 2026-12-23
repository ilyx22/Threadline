import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { parseStringArray, stringifyArray } from "@/lib/db/json";
import { CALL_STAGES, CALL_STAGE_META } from "@/lib/domain/enums";
import { WorkflowError } from "@/lib/domain/workflow";
import { runStructured } from "@/lib/ai";
import { callReviewPrompt } from "@/lib/ai/prompts";
import { fence, neutralise } from "@/lib/ai/untrusted";
import { cleanText } from "@/lib/text/clean";
import { cleanReview, emailProblems, reviewByWords, reviewResponseSchema, type CallReview } from "./call-review";

export const MIN_TRANSCRIPT = 300;
export const MAX_TRANSCRIPT = 150_000;

/** Read a pasted transcript and save what it proposes. Accepts nothing on the owner's behalf. */
export async function reviewCall(callId: string, transcript: string, userId: string): Promise<CallReview> {
  const text = transcript.trim();
  if (text.length < MIN_TRANSCRIPT) throw new WorkflowError("Paste the whole transcript. That's too short to review.");
  if (text.length > MAX_TRANSCRIPT) throw new WorkflowError("That's too long. Paste only the call itself.");
  const call = await prisma.salesCall.findUnique({ where: { id: callId }, include: { prospect: { select: { contactName: true, company: true } } } });
  if (!call) throw new WorkflowError("That call no longer exists.");
  const safe = neutralise(text, MAX_TRANSCRIPT);
  const { data, meta } = await runStructured(
    callReviewPrompt({ transcript: fence("call", safe.text), stages: CALL_STAGES.map((s) => `${s}: ${CALL_STAGE_META[s].description}`).join("\n") }),
    { orgId: null, userId, kind: "call.review", entityType: "SalesCall", entityId: callId, timeoutMs: 180_000, demoContext: { callReviewByWords: reviewByWords(text) } },
    (v) => {
      const r = reviewResponseSchema.safeParse(v);
      return r.success ? { success: true as const, data: r.data } : { success: false as const, error: r.error.issues.map((i) => i.path.join(".")).join(", ") };
    },
  );
  const review = cleanReview(data, text, { name: call.prospect.contactName ?? "" }, { withheld: safe.withheld, isDemo: meta.isDemo });
  await prisma.salesCall.update({ where: { id: callId }, data: { transcript: text, review: JSON.stringify(review), reviewedAt: new Date() } });
  return review;
}

export function parseReview(json: string | null): CallReview | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as CallReview;
  } catch {
    return null;
  }
}

export type AcceptPart = { part: "stage"; index: number } | { part: "objection"; index: number } | { part: "email"; text: string };

/** Accept one part. Only now does it become part of the call's record. */
export async function acceptPart(callId: string, p: AcceptPart): Promise<{ prospectId: string }> {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT "id" FROM "SalesCall" WHERE "id" = ${callId} FOR UPDATE`;
    const call = await tx.salesCall.findUnique({ where: { id: callId } });
    const review = parseReview(call?.review ?? null);
    if (!call || !review) throw new WorkflowError("There is nothing to accept on that call.");
    const data: Prisma.SalesCallUpdateInput = {};
    if (p.part === "stage") {
      const s = review.stages[p.index];
      if (!s) throw new WorkflowError("That line is no longer there.");
      if (!s.accepted) {
        s.accepted = true;
        let notes: Record<string, string> = {};
        try {
          notes = JSON.parse(call.stageNotes) as Record<string, string>;
        } catch {
          /* unreadable notes start again */
        }
        // Anything the owner already wrote stays; the line goes underneath.
        notes[s.stage] = [notes[s.stage], `"${s.quote}"`].filter(Boolean).join("\n");
        data.stagesCovered = stringifyArray([...new Set([...parseStringArray(call.stagesCovered), s.stage])]);
        data.stageNotes = JSON.stringify(notes);
      }
    } else if (p.part === "objection") {
      const o = review.objections[p.index];
      if (!o) throw new WorkflowError("That line is no longer there.");
      if (!o.accepted) {
        o.accepted = true;
        data.objections = [call.objections, `"${o.quote}"`].filter(Boolean).join("\n");
      }
    } else {
      const text = cleanText(p.text, 6000);
      const problems = emailProblems(text);
      if (problems.length) throw new WorkflowError(`Change the email first: ${problems.join(" and ")}.`);
      review.email = { text, accepted: true, replaced: false };
      data.recapEmail = text;
    }
    data.review = JSON.stringify(review);
    await tx.salesCall.update({ where: { id: callId }, data });
    return { prospectId: call.prospectId };
  });
}

/**
 * The call to review for someone on the Leads page. Someone who only filled in
 * the form has no outreach record yet, so one is made and linked, once.
 */
export async function callForApplication(applicationId: string, ownerId: string, now = new Date()): Promise<{ prospectId: string; callId: string }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Application" WHERE "id" = ${applicationId} FOR UPDATE`;
    const app = await tx.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new WorkflowError("That lead no longer exists.");
    if (app.orgId && !app.prospectId) throw new WorkflowError("They are already a client.");
    let prospectId = app.prospectId;
    if (!prospectId) {
      prospectId = (await tx.prospect.create({ data: { company: app.company, contactName: app.name, website: app.website, channel: "form", demandSource: "inbound_other", state: "booked", ownerId, nextAction: app.nextAction ?? "Prepare for the call", nextActionDueAt: app.nextActionDue ?? now } })).id;
      await tx.application.update({ where: { id: applicationId }, data: { prospectId } });
    }
    const call = (await tx.salesCall.findFirst({ where: { prospectId }, orderBy: { scheduledAt: "desc" }, select: { id: true } })) ?? (await tx.salesCall.create({ data: { prospectId, scheduledAt: now, ownerId }, select: { id: true } }));
    return { prospectId, callId: call.id };
  });
}
