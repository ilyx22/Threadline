"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/client";
import { requireInternalStrict } from "@/lib/auth/guard";
import { WorkflowError } from "@/lib/domain/workflow";
import { isYmd, kpiDef, ymdToDate } from "@/lib/owner/kpis";
import { ALL_ROUTINE_KEYS } from "@/lib/owner/routine";
import { guarded, okVoid, parseForm, type ActionResult } from "./shared";

/**
 * The owner's own numbers and routine ticks. Internal records only; nothing is
 * sent anywhere. Same guard as the rest of acquisition.
 */

const REVALIDATE = ["/admin", "/admin/kpis", "/admin/calendar"];

const ymd = z.string().refine(isYmd, "Use a date like 2027-01-04.");

const entrySchema = z.object({
  date: ymd,
  key: z.string().refine((k) => Boolean(kpiDef(k)), "Unknown KPI."),
  value: z.coerce.number().int("Whole numbers only.").min(0, "Can't be negative.").max(100_000),
});

export async function saveKpiEntryAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("acquisition.manage");
    const input = parseForm(entrySchema, formData);
    const date = ymdToDate(input.date);
    await prisma.ownerKpiEntry.upsert({
      where: { date_key: { date, key: input.key } },
      create: { date, key: input.key, value: input.value },
      update: { value: input.value },
    });
    REVALIDATE.forEach((p) => revalidatePath(p));
    return okVoid("Saved");
  });
}

const tickSchema = z.object({ date: ymd, key: z.string().max(64) });

/**
 * Toggles a routine tick. Posts an instruction rather than a value so the
 * server decides the result from what is stored (see SopChecklist for why).
 */
export async function toggleRoutineTickAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("acquisition.manage");
    const input = parseForm(tickSchema, formData);
    if (!ALL_ROUTINE_KEYS.has(input.key)) throw new WorkflowError("That is not part of the routine.");
    const date = ymdToDate(input.date);
    const existing = await prisma.ownerRoutineTick.findUnique({
      where: { date_key: { date, key: input.key } },
    });
    await prisma.ownerRoutineTick.upsert({
      where: { date_key: { date, key: input.key } },
      create: { date, key: input.key, done: true },
      update: { done: !existing?.done },
    });
    REVALIDATE.forEach((p) => revalidatePath(p));
    return okVoid();
  });
}
