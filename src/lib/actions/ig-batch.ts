"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/client";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { WorkflowError } from "@/lib/domain/workflow";
import { IG_STAGES, parseIgBatch } from "@/lib/owner/ig-batch";
import { importIgRows } from "@/lib/owner/ig-import";
import { setIgStage } from "@/lib/owner/outreach-log";
import { guarded, ok, okVoid, parseForm, type ActionResult } from "./shared";

/**
 * Instagram DM batches. Import never contacts anybody: it creates records the
 * owner works through by hand, one opener at a time.
 */

const REVALIDATE = ["/admin", "/admin/prospects", "/admin/sales", "/admin/kpis"];
const MAX_BYTES = 2_000_000;

export async function importIgBatchAction(
  _prev: ActionResult<{ created: number; existing: number; skipped: number }> | null,
  formData: FormData,
): Promise<ActionResult<{ created: number; existing: number; skipped: number }>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new WorkflowError("Choose the sweep CSV first.");
    if (file.size > MAX_BYTES) throw new WorkflowError("That file is over 2 MB. Split the batch.");

    let parsed;
    try {
      parsed = parseIgBatch(await file.text());
    } catch (e) {
      throw new WorkflowError(e instanceof Error ? e.message : "Could not read that CSV.");
    }
    if (parsed.rows.length === 0) throw new WorkflowError("No rows with a valid handle in that file.");

    const { created, existing: existingCount, stopped } = await importIgRows(prisma, parsed.rows);

    await auditInternal(admin.user.id, {
      action: "prospect.import_instagram",
      entityType: "Prospect",
      summary: `Imported ${created} Instagram prospects (${existingCount} already there, ${parsed.skipped.length} rows skipped)`,
    });
    REVALIDATE.forEach((p) => revalidatePath(p));
    return ok(
      { created, existing: existingCount, skipped: parsed.skipped.length },
      `Imported ${created}. ${existingCount} already in Prospects, ${parsed.skipped.length} rows skipped${stopped ? `, ${stopped} left out because they asked not to be contacted` : ""}.`,
    );
  });
}

const stageSchema = z.object({ id: z.string().min(1).max(64), stage: z.enum(IG_STAGES) });

/** Move a prospect along the Instagram DM funnel (SOP section D). */
export async function setIgStageAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const input = parseForm(stageSchema, formData);
    const r = await setIgStage({ prospectId: input.id, stage: input.stage, userId: admin.user.id });
    await auditInternal(admin.user.id, {
      action: "prospect.ig_stage",
      entityType: "Prospect",
      entityId: input.id,
      summary: `Instagram stage for ${r.company}: ${input.stage}`,
    });
    REVALIDATE.forEach((p) => revalidatePath(p));
    return okVoid();
  });
}
