import "server-only";
import { prisma } from "@/lib/db/client";
import { addDaysYmd, dateToYmd, mondayOf, ymdToDate, type Values } from "@/lib/owner/kpis";
import { routineFor, type RoutineItem } from "@/lib/owner/routine";

/**
 * KPI values from the Monday of last week to `ymd` (enough for this week, last
 * week, the 7-day bars and the two-weeks-running rule).
 */
export async function kpiValues(ymd: string): Promise<Values> {
  const start = addDaysYmd(mondayOf(ymd), -7);
  const rows = await prisma.ownerKpiEntry.findMany({
    where: { date: { gte: ymdToDate(start), lte: ymdToDate(ymd) } },
    select: { date: true, key: true, value: true },
  });
  const values: Values = {};
  for (const row of rows) {
    const d = dateToYmd(row.date);
    (values[d] ??= {})[row.key] = row.value;
  }
  return values;
}

export type RoutineRow = RoutineItem & { done: boolean };

export async function routineToday(ymd: string): Promise<{
  kind: ReturnType<typeof routineFor>["kind"];
  rows: RoutineRow[];
  upcoming: RoutineItem[];
}> {
  const routine = routineFor(ymd);
  const ticks = await prisma.ownerRoutineTick.findMany({
    where: { date: ymdToDate(ymd) },
    select: { key: true, done: true },
  });
  const done = new Map(ticks.map((t) => [t.key, t.done]));
  return {
    kind: routine.kind,
    rows: routine.items.map((i) => ({ ...i, done: done.get(i.key) ?? false })),
    upcoming: routine.upcoming,
  };
}
