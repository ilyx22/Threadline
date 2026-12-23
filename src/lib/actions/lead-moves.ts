"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { LEAD_MOVES, moveLead } from "@/lib/leads/applications";
import { guarded, okVoid, type ActionResult } from "./shared";

/** Leads page buttons. Records only; nothing is sent to anyone. */
export async function moveLeadAction(id: string, move: string): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("admin.applications");
    const m = z.enum(LEAD_MOVES).parse(move);
    const lead = z.string().min(1).max(64).parse(id);
    const r = await moveLead(lead, m);
    if (m !== "seen") await auditInternal(admin.user.id, { action: `lead.${m}`, entityType: "application", entityId: lead, summary: `${r.name}: ${m.replace(/_/g, " ")}` });
    revalidatePath("/admin", "layout");
    return okVoid(r.message);
  });
}
