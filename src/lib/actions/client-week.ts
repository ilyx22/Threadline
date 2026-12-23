"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/auth/audit";
import { requireOrgAccess } from "@/lib/auth/guard";
import { ACCOUNTS } from "@/lib/client/simple";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { cleanText } from "@/lib/text/clean";
import { tickStep } from "@/lib/won/won";
import { guarded, okVoid, type ActionResult } from "./shared";

/** The client's own first-week buttons. Each acts only on their own workspace. */
function refresh(slug: string) {
  revalidatePath(`/app/${slug}`, "layout");
  revalidatePath("/admin", "layout");
}

export async function joinedSlackAction(orgSlug: string): Promise<ActionResult> {
  return guarded(async () => {
    const ctx = await requireOrgAccess(orgSlug, "tasks.complete");
    await tickStep(ctx.org.id, "c_slack", true);
    refresh(orgSlug);
    return okVoid("Great.");
  });
}

export async function saveAccountsAction(orgSlug: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const ctx = await requireOrgAccess(orgSlug, "tasks.complete");
    const lines: string[] = [];
    for (const [key, label] of ACCOUNTS) {
      const has = formData.get(`has_${key}`);
      const name = cleanText(String(formData.get(`name_${key}`) ?? ""), 200);
      if (has !== "yes" && has !== "no") throw new WorkflowError(`Tell us about ${label}. Yes or no is enough.`);
      lines.push(`${label}: ${has === "yes" ? name || "yes" : "doesn't have one"}`);
    }
    const r = await prisma.weekOne.updateMany({ where: { orgId: ctx.org.id }, data: { accounts: lines.join("\n") } });
    if (!r.count) throw new WorkflowError("There is nothing to save here.");
    await tickStep(ctx.org.id, "c_accounts", true);
    await audit(ctx, { action: "client.accounts", entityType: "organization", entityId: ctx.org.id, summary: "Client listed their accounts" });
    refresh(orgSlug);
    return okVoid("Saved. We'll sort out the rest on our call.");
  });
}

/** Called once the test video has uploaded. Checks it's really there. */
export async function testVideoSentAction(orgSlug: string, assetId: string): Promise<ActionResult> {
  return guarded(async () => {
    const ctx = await requireOrgAccess(orgSlug, "library.upload");
    const asset = await prisma.asset.findFirst({ where: { id: z.string().max(64).parse(assetId), orgId: ctx.org.id, category: "test_clip" }, select: { id: true } });
    if (!asset) throw new WorkflowError("The video didn't arrive. Try sending it again.");
    if (await prisma.weekOne.count({ where: { orgId: ctx.org.id } })) await tickStep(ctx.org.id, "c_test", true);
    refresh(orgSlug);
    return okVoid("Got it. We'll reply in Slack.");
  });
}
