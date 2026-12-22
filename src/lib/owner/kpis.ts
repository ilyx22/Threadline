/**
 * The owner's daily acquisition KPIs (locked 15 Dec 2026).
 *
 * Pure: no database, no server-only imports, so the floor arithmetic is unit
 * tested directly (kpis.test.ts). Dates are UK calendar days as "YYYY-MM-DD"
 * strings; weeks run Monday to Sunday.
 *
 * Two kinds of KPI:
 *   - count: a daily number with a daily floor (and sometimes a higher target)
 *   - rate:  a count judged as a share of another KPI (replies / DMs sent)
 */

export const OUTREACH_START = "2027-01-04";

export type KpiKey =
  | "ig_dms"
  | "ig_replies"
  | "li_dms"
  | "li_replies"
  | "looms"
  | "loom_replies"
  | "dials"
  | "pickups"
  | "call_bookings"
  | "calls_booked"
  | "calls_held"
  | "clients_won"
  | "posts"
  | "emails"
  | "email_replies";

type CountKpi = {
  key: KpiKey;
  kind: "count";
  label: string;
  group: string;
  /** Daily floor for a given day, or null when no floor applies that day. */
  floor: (ymd: string) => number | null;
  /** Daily target, when it differs from the floor. */
  target?: (ymd: string) => number | null;
  /** Weekdays only (Mon–Fri) or every day. */
  days: "weekdays" | "all";
  note?: string;
};

type RateKpi = {
  key: KpiKey;
  kind: "rate";
  label: string;
  group: string;
  /** The KPI this one is a share of. */
  of: KpiKey;
  floorRate: number;
  targetRate?: number;
  /** Plain-English floor, e.g. "5% of DMs sent". */
  floorLabel: string;
  targetLabel?: string;
  /** Rates are only judged once their base KPI's floors apply. */
  from?: string;
};

export type KpiDef = CountKpi | RateKpi;

const from =
  (start: string, n: number) =>
  (ymd: string): number | null =>
    ymd >= start ? n : null;

/** Instagram DMs ramp: 10/day (4–10 Jan), 20/day (11–17 Jan), 30/day from 18 Jan 2027. */
export function igDmFloor(ymd: string): number | null {
  if (ymd < OUTREACH_START) return null;
  if (ymd < "2027-01-11") return 10;
  if (ymd < "2027-01-18") return 20;
  return 30;
}

export const KPIS: KpiDef[] = [
  { key: "ig_dms", kind: "count", label: "Instagram DMs sent", group: "Instagram", floor: igDmFloor, days: "weekdays", note: "Ramps 10 → 20 → 30 a day over January" },
  { key: "ig_replies", kind: "rate", label: "Instagram replies", group: "Instagram", of: "ig_dms", floorRate: 0.05, floorLabel: "5% of DMs sent", from: OUTREACH_START },

  { key: "li_dms", kind: "count", label: "LinkedIn DMs sent", group: "LinkedIn", floor: from(OUTREACH_START, 30), target: from(OUTREACH_START, 50), days: "weekdays" },
  { key: "li_replies", kind: "rate", label: "LinkedIn replies", group: "LinkedIn", of: "li_dms", floorRate: 0.05, floorLabel: "5% of DMs sent", from: OUTREACH_START },

  { key: "looms", kind: "count", label: "Dream 100 Looms sent", group: "Dream 100", floor: from(OUTREACH_START, 3), days: "weekdays" },
  { key: "loom_replies", kind: "rate", label: "Loom replies", group: "Dream 100", of: "looms", floorRate: 1 / 5, targetRate: 1 / 3, floorLabel: "1 in 5 Looms", targetLabel: "1 in 3", from: OUTREACH_START },

  { key: "dials", kind: "count", label: "Cold call dials", group: "Cold calls", floor: from(OUTREACH_START, 150), days: "weekdays" },
  { key: "pickups", kind: "rate", label: "Pick-ups", group: "Cold calls", of: "dials", floorRate: 0.2, floorLabel: "20% of dials", from: OUTREACH_START },
  { key: "call_bookings", kind: "rate", label: "Bookings from calls", group: "Cold calls", of: "dials", floorRate: 1 / 200, floorLabel: "1 per 200 dials", from: OUTREACH_START },

  {
    key: "calls_booked",
    kind: "count",
    label: "Sales calls booked",
    group: "Sales calls",
    floor: from(OUTREACH_START, 1),
    target: (ymd) => (ymd >= "2027-03-01" ? 2 : ymd >= OUTREACH_START ? 1 : null),
    days: "weekdays",
    note: "Target 2 a day by March",
  },
  { key: "calls_held", kind: "rate", label: "Calls held", group: "Sales calls", of: "calls_booked", floorRate: 0.7, targetRate: 0.8, floorLabel: "70% show-up", targetLabel: "80%", from: OUTREACH_START },
  { key: "clients_won", kind: "rate", label: "Clients won", group: "Sales calls", of: "calls_held", floorRate: 0.2, targetRate: 0.3, floorLabel: "20% of calls held", targetLabel: "30%", from: OUTREACH_START },

  { key: "posts", kind: "count", label: "Posts published", group: "Content", floor: () => 2, target: () => 3, days: "all" },

  { key: "emails", kind: "count", label: "Cold emails sent", group: "Cold email", floor: () => 150, days: "weekdays", note: "Scaling from 150 to 1,500 a day" },
  { key: "email_replies", kind: "rate", label: "Email replies", group: "Cold email", of: "emails", floorRate: 0.003, targetRate: 0.005, floorLabel: "0.3% of emails", targetLabel: "0.5–0.7%" },
];

export const KPI_KEYS = KPIS.map((k) => k.key);
export function kpiDef(key: string): KpiDef | undefined {
  return KPIS.find((k) => k.key === key);
}

/* --------------------------------- dates --------------------------------- */

/** Today's date in the UK as YYYY-MM-DD. */
export function ukToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isYmd(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** The value stored in a Postgres DATE column for a UK day. */
export function ymdToDate(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}

export function dateToYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDaysYmd(ymd: string, days: number): string {
  const d = ymdToDate(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return dateToYmd(d);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(ymd: string): number {
  return ymdToDate(ymd).getUTCDay();
}

export function isWeekday(ymd: string): boolean {
  const d = weekdayOf(ymd);
  return d >= 1 && d <= 5;
}

export function mondayOf(ymd: string): string {
  return addDaysYmd(ymd, -((weekdayOf(ymd) + 6) % 7));
}

/** The seven days of the week containing `ymd`, Monday first. */
export function weekDays(ymd: string): string[] {
  const mon = mondayOf(ymd);
  return Array.from({ length: 7 }, (_, i) => addDaysYmd(mon, i));
}

/* --------------------------------- floors -------------------------------- */

/** Daily floor for a count KPI on a day, honouring weekdays-only KPIs. */
export function dailyFloor(def: KpiDef, ymd: string): number | null {
  if (def.kind !== "count") return null;
  if (def.days === "weekdays" && !isWeekday(ymd)) return null;
  return def.floor(ymd);
}

export function dailyTarget(def: KpiDef, ymd: string): number | null {
  if (def.kind !== "count") return null;
  if (def.days === "weekdays" && !isWeekday(ymd)) return null;
  return (def.target ?? def.floor)(ymd);
}

export type Values = Record<string, Record<string, number>>; // ymd -> key -> value

function sum(values: Values, key: KpiKey, days: string[]): number {
  return days.reduce((t, d) => t + (values[d]?.[key] ?? 0), 0);
}

export type WeekStatus = "on_floor" | "below" | "no_floor" | "no_data";

export type WeekResult = {
  total: number;
  /** Floor for the days counted so far (count KPIs). */
  floorToDate: number | null;
  /** Floor for the whole week (count KPIs). */
  floorWeek: number | null;
  /** Rate KPIs: the actual share and the base it was taken from. */
  rate: number | null;
  base: number | null;
  status: WeekStatus;
};

/**
 * How a KPI stands for the week containing `ymd`.
 *
 * "To date" counts every day of the week before `ymd`, plus `ymd` itself once
 * a number has been entered for it — so the page does not shout "below" at
 * 06:00 before the day has started.
 */
export function weekResult(def: KpiDef, ymd: string, values: Values): WeekResult {
  const days = weekDays(ymd);
  const counted = days.filter((d) => d < ymd || (d === ymd && values[d]?.[def.key] !== undefined));
  const total = sum(values, def.key, counted);

  if (def.kind === "count") {
    const floorOf = (list: string[]) => {
      const floors = list.map((d) => dailyFloor(def, d)).filter((f): f is number => f !== null);
      return floors.length ? floors.reduce((a, b) => a + b, 0) : null;
    };
    const floorWeek = floorOf(days);
    const floorToDate = floorOf(counted);
    let status: WeekStatus = "no_floor";
    if (floorToDate !== null && floorToDate > 0) status = total >= floorToDate ? "on_floor" : "below";
    else if (floorWeek !== null) status = "no_data";
    return { total, floorToDate, floorWeek, rate: null, base: null, status };
  }

  const base = sum(values, def.of, counted);
  const active = !def.from || counted.some((d) => d >= def.from!);
  if (!active) return { total, floorToDate: null, floorWeek: null, rate: null, base, status: "no_floor" };
  if (base === 0) return { total, floorToDate: null, floorWeek: null, rate: null, base, status: "no_data" };
  const rate = total / base;
  return {
    total,
    floorToDate: null,
    floorWeek: null,
    rate,
    base,
    status: rate >= def.floorRate ? "on_floor" : "below",
  };
}

/**
 * Friday review rule: a KPI below its floor this week (to date) and for the
 * whole of last week → change one thing about it.
 */
export function belowTwoWeeksRunning(def: KpiDef, ymd: string, values: Values): boolean {
  const thisWeek = weekResult(def, ymd, values);
  const lastSunday = addDaysYmd(mondayOf(ymd), -1);
  // Evaluate last week as if its Sunday had been entered, so the full week counts.
  const lastValues: Values = { ...values, [lastSunday]: { ...values[lastSunday], [def.key]: values[lastSunday]?.[def.key] ?? 0 } };
  const lastWeek = weekResult(def, lastSunday, lastValues);
  return thisWeek.status === "below" && lastWeek.status === "below";
}

export function formatRate(rate: number): string {
  const pct = rate * 100;
  return `${pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`;
}
