import "server-only";
import { prisma } from "@/lib/db/client";
import { AUTO_KPIS, addDaysYmd, dateToYmd, mondayOf, ymdToDate, type KpiKey, type Values } from "@/lib/owner/kpis";
import { routineFor, type RoutineItem } from "@/lib/owner/routine";

/**
 * Numbers for the automatic KPIs, read from their systems (Smartlead or
 * Instantly, HeyReach, Calendly/Attio). Not connected yet, so this returns
 * nothing and the page falls back to typed numbers. Wiring a source later
 * means filling in this one function: return ymd -> key -> value for the days
 * between `start` and `end` (inclusive). A typed number always wins.
 */
export async function autoKpiValues(start: string, end: string): Promise<Values> {
  void start;
  void end;
  void AUTO_KPIS;
  return {};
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
  const start = addDaysYmd(mondayOf(ymd), -7);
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
