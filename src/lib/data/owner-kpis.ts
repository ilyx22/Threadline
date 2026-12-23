import "server-only";
import { prisma } from "@/lib/db/client";
import { countedKpis } from "@/lib/owner/outreach-log";
import { addDaysYmd, dateToYmd, mondayOf, ymdToDate, type KpiKey, type Values } from "@/lib/owner/kpis";
import { routineFor, type RoutineItem } from "@/lib/owner/routine";

/**
 * Numbers nobody has to type: everything ticked off in the app is counted.
 * The outside tools (Smartlead, HeyReach, Calendly) are not connected yet;
 * their numbers would be merged in here too. A typed number always wins.
 */
export async function autoKpiValues(start: string, end: string): Promise<Values> {
  return countedKpis(start, end);
}

/** Which automatic KPIs currently have a connected source. None yet. */
export function connectedAutoKpis(): Set<KpiKey> {
  return new Set();
}

/**
 * KPI values from the Monday of last week to `ymd` (enough for this week, last
 * week, the 7-day bars and the two-weeks-running rule).
 */
export async function kpiValues(ymd: string): Promise<Values> {
  return kpiValuesBetween(addDaysYmd(mondayOf(ymd), -7), ymd);
}

/** Numbers typed for one day, so the page can say which ones override the count. */
export async function typedKeys(ymd: string): Promise<Set<string>> {
  return new Set((await prisma.ownerKpiEntry.findMany({ where: { date: ymdToDate(ymd) }, select: { key: true } })).map((r) => r.key));
}

export async function kpiValuesBetween(start: string, ymd: string): Promise<Values> {
  const rows = await prisma.ownerKpiEntry.findMany({
    where: { date: { gte: ymdToDate(start), lte: ymdToDate(ymd) } },
    select: { date: true, key: true, value: true },
  });
  // Automatic numbers first, typed numbers on top (a typed number is an override).
  const values: Values = await autoKpiValues(start, ymd);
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
