"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { logReply, markAnswered, undoAnswered } from "@/lib/inbox/waiting";
import { REPLY_ANSWERS, STEP_KEYS } from "@/lib/owner/outreach";
import { logLinkedIn, tickOff, undoEvent } from "@/lib/owner/outreach-log";
import { syncProspect } from "@/lib/crm/lead-sync";
import { formatDate } from "@/lib/utils/dates";
import { guarded, ok, okVoid, parseForm, type ActionResult } from "./shared";

/** Daily outreach: ticks, undo, and replies logged by hand. Records only; nothing is sent. */
const refresh = () => revalidatePath("/admin", "layout");
const id = z.string().min(1).max(64);

const tickSchema = z.object({ id, step: z.enum(STEP_KEYS), count: z.coerce.number().int().min(0).max(100), outcome: z.string().min(1).max(20), variant: z.enum(["B", "C"]).optional(), when: z.iso.datetime().optional(), note: z.string().max(2000).optional(), angle: z.enum(["referrals", "time", "neither"]).optional(), seconds: z.coerce.number().int().min(0).max(14_400).optional() });

export async function tickOffAction(_prev: ActionResult<{ eventId: string }> | null, formData: FormData): Promise<ActionResult<{ eventId: string }>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const input = parseForm(tickSchema, formData);
    const r = await tickOff({ prospectId: input.id, step: input.step, count: input.count, outcome: input.outcome, variant: input.variant, userId: admin.user.id, when: input.when ? new Date(input.when) : null, note: input.note, angle: input.angle, seconds: input.seconds });
    await auditInternal(admin.user.id, { action: "outreach.tick", entityType: "Prospect", entityId: input.id, summary: `${r.company}: ${input.step} ${input.outcome}` });
    if (input.outcome === "booked") await syncProspect(input.id);
    refresh();
    return ok({ eventId: r.eventId }, `Counted. Next: ${r.next.charAt(0).toLowerCase()}${r.next.slice(1)}, ${formatDate(r.dueAt)}.`);
  });
}

export async function linkedInAction(prospectId: string, move: "requested" | "accepted" | "withdrawn"): Promise<ActionResult<{ eventId: string }>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const r = await logLinkedIn({ prospectId: id.parse(prospectId), move: z.enum(["requested", "accepted", "withdrawn"]).parse(move), userId: admin.user.id });
    await auditInternal(admin.user.id, { action: "outreach.linkedin", entityType: "Prospect", entityId: prospectId, summary: `${r.name}: LinkedIn ${move}` });
    refresh();
    return ok({ eventId: r.eventId }, `${r.name}: ${{ requested: "request sent", accepted: "accepted", withdrawn: "request withdrawn" }[move]}.`);
  });
}

export async function undoTickAction(eventId: string): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const e = await prisma.outreachEvent.findUnique({ where: { id: id.parse(eventId) }, select: { step: true, prospectId: true, inquiryId: true } });
    if (e?.step === "answer") await undoAnswered(eventId);
    else await undoEvent(eventId);
    await auditInternal(admin.user.id, { action: "outreach.undo", entityType: "OutreachEvent", entityId: eventId, summary: "Took back a tick" });
    refresh();
    return okVoid("Undone.");
  });
}

export async function markAnsweredAction(inquiryId: string, body: string): Promise<ActionResult<{ eventId: string }>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const r = await markAnswered({ inquiryId: id.parse(inquiryId), body: z.string().max(5000).parse(body), userId: admin.user.id });
    await auditInternal(admin.user.id, { action: "inbox.answered", entityType: "inquiry", entityId: inquiryId, summary: `Answered ${r.name}` });
    refresh();
    return ok({ eventId: r.eventId }, `Done. ${r.name} comes back in 2 days if they go quiet.`);
  });
}

const logSchema = z.object({ prospectId: id, answer: z.enum(REPLY_ANSWERS), text: z.string().max(5000).optional() });

export async function logReplyAction(input: z.input<typeof logSchema>): Promise<ActionResult<{ eventId: string; inquiryId: string; message: string; suggested: string | null }>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const v = logSchema.parse(input);
    const r = await logReply({ ...v, userId: admin.user.id });
    await syncProspect(v.prospectId);
    await auditInternal(admin.user.id, { action: "inbox.log_reply", entityType: "Prospect", entityId: v.prospectId, summary: `Logged a reply from ${r.name}: ${v.answer}` });
    refresh();
    return ok({ eventId: r.eventId, inquiryId: r.inquiryId, message: r.message, suggested: r.suggested });
  });
}

/** People to pick from when logging a reply: anyone contacted and still open. */
export async function findContactedAction(query: string): Promise<{ id: string; name: string; firm: string; channel: string }[]> {
  await requireInternalStrict("acquisition.manage");
  const q = query.trim().slice(0, 80);
  const rows = await prisma.prospect.findMany({
    where: {
      state: { notIn: ["won", "lost", "not_fit"] },
      noContactAt: null,
      OR: [{ liAcceptedAt: { not: null } }, { firstTouchAt: { not: null } }, { igStage: { notIn: ["to_dm", "lost"] } }],
      ...(q ? { AND: [{ OR: [{ company: { contains: q, mode: "insensitive" as const } }, { contactName: { contains: q, mode: "insensitive" as const } }, { igHandle: { contains: q.replace(/^@/, "").toLowerCase() } }] }] } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: 8,
    select: { id: true, company: true, contactName: true, channel: true, igHandle: true },
  });
  return rows.map((r) => ({ id: r.id, name: r.contactName || r.company, firm: r.contactName ? r.company : "", channel: r.igHandle ? `Instagram @${r.igHandle}` : (r.channel ?? "") }));
}
