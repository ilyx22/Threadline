"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { approveAndSend, disqualifyLead, draftInboxReply, internalOrgId, markReplySent, snoozeLead } from "@/lib/inbox";
import { bookFromInbox } from "@/lib/inbox/waiting";
import { syncProspect } from "@/lib/crm/lead-sync";
import { err, guarded, ok, okVoid, type ActionResult } from "./shared";

/**
 * Owner inbox actions. Staff only (acquisition.manage). Nothing here sends on
 * its own: "Approve and send" is one press by the owner on one draft, and the
 * sender behind it is a stub until a provider is configured.
 */
const id = z.string().min(1).max(64);

async function staff() {
  return requireInternalStrict("acquisition.manage");
}

export async function redraftAction(inquiryId: string): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await staff();
    await draftInboxReply(id.parse(inquiryId), admin.user.id);
    revalidatePath("/admin", "layout");
    return okVoid("New draft ready. Check it before you send it.");
  });
}

export async function approveAndSendAction(inquiryId: string, draftId: string, body: string): Promise<ActionResult<{ sent: boolean }>> {
  return guarded(async () => {
    const admin = await staff();
    const text = z.string().trim().min(1, "The reply is empty.").max(5000).safeParse(body);
    if (!text.success) return err(text.error.issues[0]?.message ?? "Check the reply.", "validation");
    const r = await approveAndSend(id.parse(draftId), admin.user.id, text.data);
    await auditInternal(admin.user.id, { orgId: await internalOrgId(), action: r.sent ? "inbox.reply_sent" : "inbox.reply_approved", entityType: "inquiry", entityId: inquiryId, summary: r.sent ? "Approved and sent a reply" : "Approved a reply (no sender configured)" });
    revalidatePath("/admin", "layout");
    return ok({ sent: r.sent }, r.sent ? "Sent." : r.reason);
  });
}

export async function markSentAction(inquiryId: string, draftId: string): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await staff();
    await markReplySent(id.parse(draftId), admin.user.id);
    await auditInternal(admin.user.id, { orgId: await internalOrgId(), action: "inbox.reply_marked_sent", entityType: "inquiry", entityId: inquiryId, summary: "Marked a reply as sent" });
    revalidatePath("/admin", "layout");
    return okVoid("Marked as sent.");
  });
}

export async function markBookedAction(inquiryId: string): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await staff();
    const b = await bookFromInbox(id.parse(inquiryId), admin.user.id);
    if (b.prospectId) await syncProspect(b.prospectId);
    await auditInternal(admin.user.id, { orgId: await internalOrgId(), action: "inbox.booked", entityType: "inquiry", entityId: inquiryId, summary: "Marked a call booked" });
    revalidatePath("/admin", "layout");
    return okVoid("Marked as booked.");
  });
}

export async function snoozeAction(inquiryId: string, days: number): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await staff();
    const d = z.number().int().min(1).max(60).safeParse(days);
    if (!d.success) return err("Snooze for 1 to 60 days.", "validation");
    await snoozeLead(id.parse(inquiryId), new Date(Date.now() + d.data * 86_400_000));
    await auditInternal(admin.user.id, { orgId: await internalOrgId(), action: "inbox.snooze", entityType: "inquiry", entityId: inquiryId, summary: `Snoozed for ${d.data} days` });
    revalidatePath("/admin", "layout");
    return okVoid(`Snoozed for ${d.data} day${d.data === 1 ? "" : "s"}.`);
  });
}

export async function disqualifyAction(inquiryId: string, reason: string): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await staff();
    await disqualifyLead(id.parse(inquiryId), reason.slice(0, 500));
    await auditInternal(admin.user.id, { orgId: await internalOrgId(), action: "inbox.disqualify", entityType: "inquiry", entityId: inquiryId, summary: "Disqualified a lead" });
    revalidatePath("/admin", "layout");
    return okVoid("Disqualified.");
  });
}
