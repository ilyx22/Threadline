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

const REVALIDATE = ["/admin", "/admin/kpis", "/admin/calendar", "/admin/sales"];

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

/** Drop a typed number so the counted one shows again. */
export async function clearKpiEntryAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("acquisition.manage");
    const input = parseForm(entrySchema.omit({ value: true }), formData);
    await prisma.ownerKpiEntry.deleteMany({ where: { date: ymdToDate(input.date), key: input.key } });
    REVALIDATE.forEach((p) => revalidatePath(p));
    return okVoid("Using the counted number");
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

/** Command menu search across prospects and clients (staff only). */
export async function adminSearchAction(
  query: string,
): Promise<{ id: string; title: string; subtitle: string; href: string; group: string }[]> {
  await requireInternalStrict("acquisition.view");
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const [prospects, orgs] = await Promise.all([
    prisma.prospect.findMany({
      where: {
        OR: [
          { company: { contains: q, mode: "insensitive" } },
          { contactName: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true, company: true, contactName: true, state: true },
      take: 8,
      orderBy: { updatedAt: "desc" },
    }),
    prisma.organization.findMany({
      where: { name: { contains: q, mode: "insensitive" } },
      select: { id: true, name: true, slug: true },
      take: 5,
    }),
  ]);
  return [
    ...prospects.map((p) => ({
      id: p.id,
      title: p.company,
      subtitle: [p.contactName, p.state.replace(/_/g, " ")].filter(Boolean).join(" · "),
      href: `/admin/prospects/${p.id}`,
      group: "Prospects",
    })),
    ...orgs.map((o) => ({ id: o.id, title: o.name, subtitle: "client", href: `/admin/clients/${o.id}`, group: "Clients" })),
  ];
}

const clientTargetSchema = z.object({
  clients: z.coerce.number().int("Whole numbers only.").min(1, "At least 1.").max(50),
});

/** The monthly new-client goal behind "Numbers you need" (Acquisition page). */
export async function saveClientTargetAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("acquisition.manage");
    const { clients } = parseForm(clientTargetSchema, formData);
    const date = ymdToDate("2000-01-01");
    const key = "setting.clients_per_month";
    await prisma.ownerKpiEntry.upsert({
      where: { date_key: { date, key } },
      create: { date, key, value: clients },
      update: { value: clients },
    });
    revalidatePath("/admin/acquisition");
    return okVoid("Goal saved");
  });
}
