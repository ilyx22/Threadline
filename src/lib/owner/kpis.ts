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

/**
 * The day cold email sending starts. null = not started: email floors are off
 * until this is set to a date (YYYY-MM-DD).
 */
export const EMAIL_SENDING_START: string | null = null;

/**
 * Where a KPI's number comes from. "manual" is typed in on the KPIs page.
 * "auto" will be read from the named system once its integration exists
 * (see autoKpiValues in src/lib/data/owner-kpis.ts); until then, and whenever
 * the owner types a number, the typed number is used.
 */
export type KpiSource =
  | { kind: "manual" }
  | { kind: "auto"; system: "smartlead" | "heyreach" | "calendly"; label: string };

const MANUAL: KpiSource = { kind: "manual" };
const EMAIL_TOOL: KpiSource = { kind: "auto", system: "smartlead", label: "Smartlead / Instantly" };
const HEYREACH: KpiSource = { kind: "auto", system: "heyreach", label: "HeyReach" };
const CALENDLY: KpiSource = { kind: "auto", system: "calendly", label: "Calendly / Attio" };

export type KpiKey =
  | "ig_dms"
  | "ig_replies"
  | "ig_positive"
  | "ig_scripts"
  | "ig_links"
  | "ig_booked"
  | "li_requests"
  | "li_accepted"
  | "li_dms"
  | "li_replies"
  | "looms"
  | "loom_replies"
  | "dials"
  | "pickups"
  | "call_convos"
  | "call_bookings"
  | "calls_booked"
  | "calls_held"
  | "clients_won"
  | "posts"
  | "emails"
  | "email_replies";

type CountKpi = {
  key: KpiKey;
  source: KpiSource;
  kind: "count";
  label: string;
  group: string;
  /** Daily floor for a given day, or null when no floor applies that day. */
  floor: (ymd: string) => number | null;
  /** Daily target, when it differs from the floor. */
  target?: (ymd: string) => number | null;
  /** Weekdays only (Mon–Fri) or every day. */
  days: "weekdays" | "all";
  /** Tracked for the funnel only; never has a floor. */
  noFloor?: boolean;
  note?: string;
};

type RateKpi = {
  key: KpiKey;
  source: KpiSource;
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
  /** Rates are only judged once their base KPI's floors apply. null = not started. */
  from?: string | null;
};

export type KpiDef = CountKpi | RateKpi;

const from =
  (start: string | null, n: number) =>
  (ymd: string): number | null =>
    start !== null && ymd >= start ? n : null;

/** Instagram DMs: 10/day (4–10 Jan), then capped at 15/day from 11 Jan 2027 to match the weekly lead sweep. */
export function igDmFloor(ymd: string): number | null {
  if (ymd < OUTREACH_START) return null;
  if (ymd < "2027-01-11") return 10;
  return 15;
}

/** Requests start a week before messages, so people have accepted by then. */
export const LINKEDIN_START = "2026-12-28";

/**
 * LinkedIn connection requests a day. A new account is at risk from sudden
 * jumps, so this climbs slowly (LinkedIn lessons 4, 8 and 9: two weeks of
 * warm-up, 25 a day at most). It is a limit as much as a target.
 */
export function liRequestFloor(ymd: string): number | null {
  if (ymd < LINKEDIN_START) return null;
  if (ymd < "2027-01-11") return 5;
  if (ymd < "2027-01-18") return 10;
  if (ymd < "2027-01-25") return 15;
  return 20;
}

export const KPIS: KpiDef[] = [
  // Logged by you
  { key: "ig_dms", source: MANUAL, kind: "count", label: "Instagram openers sent", group: "Instagram", floor: igDmFloor, days: "weekdays", note: "10 a day in week 1, then 15 a day" },
  { key: "ig_replies", source: MANUAL, kind: "rate", label: "Instagram replies", group: "Instagram", of: "ig_dms", floorRate: 0.05, floorLabel: "5% of openers", from: OUTREACH_START },
  { key: "ig_positive", source: MANUAL, kind: "rate", label: "Positive (yes to the script)", group: "Instagram", of: "ig_dms", floorRate: 0.04, targetRate: 0.06, floorLabel: "4% of openers", targetLabel: "6%", from: OUTREACH_START },
  { key: "ig_scripts", source: MANUAL, kind: "count", label: "Scripts sent", group: "Instagram", floor: () => null, days: "all", noFloor: true },
  { key: "ig_links", source: MANUAL, kind: "count", label: "Links sent", group: "Instagram", floor: () => null, days: "all", noFloor: true },
  { key: "ig_booked", source: MANUAL, kind: "rate", label: "Booked from Instagram", group: "Instagram", of: "ig_dms", floorRate: 0.01, targetRate: 0.02, floorLabel: "1% of openers", targetLabel: "2%", from: OUTREACH_START },

  { key: "looms", source: MANUAL, kind: "count", label: "Dream 100 Looms sent", group: "Dream 100", floor: from(OUTREACH_START, 3), days: "weekdays" },
  { key: "loom_replies", source: MANUAL, kind: "rate", label: "Loom replies", group: "Dream 100", of: "looms", floorRate: 1 / 5, targetRate: 1 / 3, floorLabel: "1 in 5 Looms", targetLabel: "1 in 3", from: OUTREACH_START },

  { key: "dials", source: MANUAL, kind: "count", label: "Cold call dials", group: "Cold calls", floor: from(OUTREACH_START, 150), days: "weekdays" },
  { key: "pickups", source: MANUAL, kind: "rate", label: "Pick-ups", group: "Cold calls", of: "dials", floorRate: 0.2, floorLabel: "20% of dials", from: OUTREACH_START },
  { key: "call_convos", source: MANUAL, kind: "rate", label: "Real conversations", group: "Cold calls", of: "pickups", floorRate: 0.4, targetRate: 0.65, floorLabel: "40% of pick-ups", targetLabel: "65%", from: OUTREACH_START },
  { key: "call_bookings", source: MANUAL, kind: "rate", label: "Bookings from calls", group: "Cold calls", of: "dials", floorRate: 1 / 200, floorLabel: "1 per 200 dials", from: OUTREACH_START },

  { key: "posts", source: MANUAL, kind: "count", label: "Posts published", group: "Content", floor: () => 2, target: () => 3, days: "all" },

  // Automatic (once connected)
  { key: "emails", source: EMAIL_TOOL, kind: "count", label: "Cold emails sent", group: "Cold email", floor: from(EMAIL_SENDING_START, 150), days: "weekdays", note: "Floors start when sending starts · 150 → 1,500 a day" },
  { key: "email_replies", source: EMAIL_TOOL, kind: "rate", label: "Email replies", group: "Cold email", of: "emails", floorRate: 0.003, targetRate: 0.005, floorLabel: "0.3% of emails", targetLabel: "0.5–0.7%", from: EMAIL_SENDING_START },

  { key: "li_requests", source: MANUAL, kind: "count", label: "LinkedIn requests sent", group: "LinkedIn", floor: liRequestFloor, days: "weekdays", note: "5 a day at first, up to 20 by 25 Jan. Don't go over" },
  { key: "li_accepted", source: MANUAL, kind: "rate", label: "LinkedIn requests accepted", group: "LinkedIn", of: "li_requests", floorRate: 0.2, targetRate: 0.35, floorLabel: "20% of requests", targetLabel: "35%", from: LINKEDIN_START },
  { key: "li_dms", source: HEYREACH, kind: "count", label: "LinkedIn DMs sent", group: "LinkedIn", floor: from(OUTREACH_START, 30), target: from(OUTREACH_START, 50), days: "weekdays" },
  { key: "li_replies", source: HEYREACH, kind: "rate", label: "LinkedIn replies", group: "LinkedIn", of: "li_dms", floorRate: 0.05, floorLabel: "5% of DMs sent", from: OUTREACH_START },

  {
    key: "calls_booked",
    source: CALENDLY,
    kind: "count",
    label: "Sales calls booked",
    group: "Sales calls",
    floor: from(OUTREACH_START, 1),
    target: (ymd) => (ymd >= "2027-03-01" ? 2 : ymd >= OUTREACH_START ? 1 : null),
    days: "weekdays",
    note: "Target 2 a day by March",
  },
  { key: "calls_held", source: CALENDLY, kind: "rate", label: "Calls held", group: "Sales calls", of: "calls_booked", floorRate: 0.7, targetRate: 0.8, floorLabel: "70% show-up", targetLabel: "80%", from: OUTREACH_START },
  { key: "clients_won", source: CALENDLY, kind: "rate", label: "Clients won", group: "Sales calls", of: "calls_held", floorRate: 0.2, targetRate: 0.3, floorLabel: "20% of calls held", targetLabel: "30%", from: OUTREACH_START },
];

export const MANUAL_KPIS = KPIS.filter((k) => k.source.kind === "manual");
export const AUTO_KPIS = KPIS.filter((k) => k.source.kind === "auto");

/** The Instagram DM funnel, in order (SOP section D). */
export const IG_FUNNEL: { key: KpiKey; label: string }[] = [
  { key: "ig_dms", label: "Opener sent" },
  { key: "ig_replies", label: "Replied" },
  { key: "ig_positive", label: "Positive" },
  { key: "ig_scripts", label: "Script sent" },
  { key: "ig_links", label: "Link sent" },
  { key: "ig_booked", label: "Booked" },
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

/** "close" = under the floor but within 20% of it (amber); still a miss for the Friday rule. */
export type WeekStatus = "on_floor" | "close" | "below" | "no_floor" | "no_data";

/** Within this share of the floor counts as close rather than below. */
export const CLOSE_SHARE = 0.8;

function grade(actual: number, floor: number): WeekStatus {
  const eps = 1e-9; // 4/100 against 5% × 0.8 must not lose to floating point
  if (actual >= floor - eps) return "on_floor";
  return actual >= floor * CLOSE_SHARE - eps ? "close" : "below";
}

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
    if (floorToDate !== null && floorToDate > 0) status = grade(total, floorToDate);
    else if (floorWeek !== null) status = "no_data";
    return { total, floorToDate, floorWeek, rate: null, base: null, status };
  }

  const base = sum(values, def.of, counted);
  const active =
    def.from === undefined || (def.from !== null && counted.some((d) => d >= def.from!));
  if (!active) return { total, floorToDate: null, floorWeek: null, rate: null, base, status: "no_floor" };
  if (base === 0) return { total, floorToDate: null, floorWeek: null, rate: null, base, status: "no_data" };
  const rate = total / base;
  return {
    total,
    floorToDate: null,
    floorWeek: null,
    rate,
    base,
    status: grade(rate, def.floorRate),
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
  const missed = (s: WeekStatus) => s === "below" || s === "close";
  return missed(thisWeek.status) && missed(lastWeek.status);
}

export function formatRate(rate: number): string {
  const pct = rate * 100;
  return `${pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`;
}
