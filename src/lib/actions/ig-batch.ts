"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/client";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { WorkflowError } from "@/lib/domain/workflow";
import { IG_STAGES, parseIgBatch } from "@/lib/owner/ig-batch";
import { addDaysYmd, igDmFloor, isWeekday, ukToday, ymdToDate } from "@/lib/owner/kpis";
import { cleanText, cleanUrl, guarded, ok, okVoid, parseForm, type ActionResult } from "./shared";

/**
 * Instagram DM batches. Import never contacts anybody: it creates records the
 * owner works through by hand, one opener at a time.
 */

const REVALIDATE = ["/admin", "/admin/prospects", "/admin/prospects/instagram"];
const MAX_BYTES = 2_000_000;

/** The next weekday on or after `ymd`. */
function nextWeekday(ymd: string): string {
  let d = ymd;
  while (!isWeekday(d)) d = addDaysYmd(d, 1);
  return d;
}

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

    // Deduplicate against what is already in Prospects.
    const existing = new Set(
      (
        await prisma.prospect.findMany({
          where: { igHandle: { in: parsed.rows.map((r) => r.handle) } },
          select: { igHandle: true },
        })
      ).map((p) => p.igHandle),
    );
    const fresh = parsed.rows
      .filter((r) => !existing.has(r.handle))
      .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));

    // Spread due dates over weekdays at the day's ramp, so the queue (and the
    // "next action" rule) says which day each one is meant for.
    const now = new Date();
    const today = ukToday();
    let day = nextWeekday(today);
    let usedToday = await prisma.prospect.count({
      where: { igStage: "to_dm", nextActionDueAt: { gte: ymdToDate(day), lt: ymdToDate(addDaysYmd(day, 1)) } },
    });

    let created = 0;
    for (const row of fresh) {
      while (usedToday >= (igDmFloor(day) ?? 10)) {
        day = nextWeekday(addDaysYmd(day, 1));
        usedToday = 0;
      }
      const due = new Date(`${day}T12:00:00.000Z`);
      const meta = [row.score && `score ${row.score}`, row.followers && `${row.followers} followers`, row.tag].filter(Boolean).join(" · ");
      await prisma.prospect.create({
        data: {
          company: cleanText(row.firm || row.name || `@${row.handle}`, 200),
          contactName: row.name ? cleanText(row.name, 200) : null,
          website: cleanUrl(row.site ? (/^https?:/i.test(row.site) ? row.site : `https://${row.site}`) : null),
          channel: "instagram",
          sourceNote: cleanText(`Instagram sweep ${today}: ${row.url}${meta ? ` (${meta})` : ""}`, 500),
          igHandle: row.handle,
          igDetail: row.detail ? cleanText(row.detail, 500) : null,
          igStage: "to_dm",
          igStageAt: now,
          igImportedAt: now,
          nextAction: "Send Instagram opener",
          nextActionDueAt: due,
        },
      });
      usedToday++;
      created++;
    }

    await auditInternal(admin.user.id, {
      action: "prospect.import_instagram",
      entityType: "Prospect",
      summary: `Imported ${created} Instagram prospects (${existing.size} already there, ${parsed.skipped.length} rows skipped)`,
    });
    REVALIDATE.forEach((p) => revalidatePath(p));
    return ok(
      { created, existing: existing.size, skipped: parsed.skipped.length },
      `Imported ${created}. ${existing.size} already in Prospects, ${parsed.skipped.length} rows skipped.`,
    );
  });
}

const stageSchema = z.object({ id: z.string().min(1).max(64), stage: z.enum(IG_STAGES) });

/** Move a prospect along the Instagram DM funnel (SOP section D). */
export async function setIgStageAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const input = parseForm(stageSchema, formData);
    const now = new Date();
    const next: Record<string, { action: string; days: number } | undefined> = {
      opener_sent: { action: "Nudge once on Instagram if no reply", days: 1 },
      replied: { action: "Reply on Instagram (SOP decision tree)", days: 0 },
      positive: { action: "Ask Q1–Q3, then send the free script", days: 1 },
      script_sent: { action: "Nudge about the script if no reply", days: 1 },
      link_sent: { action: "Nudge about the call link if not booked", days: 2 },
    };
    const step = next[input.stage];
    const record = await prisma.prospect.update({
      where: { id: input.id },
      data: {
        igStage: input.stage,
        igStageAt: now,
        ...(step ? { nextAction: step.action, nextActionDueAt: new Date(now.getTime() + step.days * 86_400_000) } : {}),
      },
      select: { id: true, company: true },
    });
    await auditInternal(admin.user.id, {
      action: "prospect.ig_stage",
      entityType: "Prospect",
      entityId: record.id,
      summary: `Instagram stage for ${record.company}: ${input.stage}`,
    });
    REVALIDATE.forEach((p) => revalidatePath(p));
    return okVoid();
  });
}
