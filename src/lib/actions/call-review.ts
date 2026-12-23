"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { acceptPart, callForApplication, reviewCall } from "@/lib/sales/review-call";
import { LIMITS, enforceRateLimit } from "@/lib/security/rate-limit";
import { guarded, ok, okVoid, type ActionResult } from "./shared";

const id = z.string().min(1).max(64);

export async function reviewCallAction(callId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    await enforceRateLimit(`ai:${admin.user.id}`, LIMITS.aiGeneration);
    const call = id.parse(callId);
    const r = await reviewCall(call, String(formData.get("transcript") ?? ""), admin.user.id);
    await auditInternal(admin.user.id, { action: "call.review", entityType: "SalesCall", entityId: call, summary: `Call reviewed: ${r.stages.length} of 10 stages found` });
    revalidatePath("/admin", "layout");
    return okVoid("Read. Keep the parts that are right.");
  });
}

const index = z.number().int().min(0).max(50);
const partSchema = z.union([z.object({ part: z.literal("stage"), index }), z.object({ part: z.literal("objection"), index }), z.object({ part: z.literal("email"), text: z.string().max(6000) })]);

export async function acceptReviewPartAction(callId: string, part: unknown): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("acquisition.manage");
    const p = partSchema.parse(part);
    await acceptPart(id.parse(callId), p);
    revalidatePath("/admin", "layout");
    return okVoid(p.part === "email" ? "Saved. Copy it and send it yourself." : "Added to the call.");
  });
}

export async function openCallReviewAction(applicationId: string): Promise<ActionResult<{ href: string }>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const r = await callForApplication(id.parse(applicationId), admin.user.id);
    revalidatePath("/admin", "layout");
    return ok({ href: `/admin/prospects/${r.prospectId}/calls/${r.callId}` });
  });
}
