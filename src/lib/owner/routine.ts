import { LINKEDIN_START, OUTREACH_START, weekdayOf } from "./kpis";

/**
 * The owner's repeating daily routine (UK times). Generated from this config
 * every day — nothing is typed in by hand. Ticks are stored per day and key.
 */

export type RoutineItem = {
  key: string;
  time: string;
  label: string;
  /** Only shown on or after this day. */
  from?: string;
};

const WEEKDAY: RoutineItem[] = [
  { key: "numbers_am", time: "06:00", label: "Tracker and numbers" },
  { key: "record", time: "06:15", label: "Record 8–10 shorts" },
  { key: "approve", time: "07:15", label: "Approve scripts and edits" },
  { key: "looms_posts", time: "07:45", label: "Dream 100: 3 Looms + public posts", from: OUTREACH_START },
  { key: "ig_dms_1", time: "08:30", label: "Instagram DMs, sitting 1", from: OUTREACH_START },
  { key: "reply_noon", time: "12:00", label: "Reply block + DMs sitting 2" },
  { key: "linkedin", time: "13:00", label: "LinkedIn requests and messages", from: LINKEDIN_START },
  { key: "reply_pm", time: "16:00", label: "Reply block + DMs sitting 3" },
  { key: "dials", time: "17:30–19:30", label: "150 cold call dials", from: OUTREACH_START },
  { key: "sales_calls", time: "19:30–23:45", label: "Sales calls" },
  { key: "numbers_pm", time: "23:45", label: "Numbers in" },
];

const SATURDAY: RoutineItem[] = [
  { key: "sat_approve", time: "08:00", label: "Approve next week's scripts + YouTube outline" },
  { key: "sat_batch", time: "09:00–12:00", label: "Batch 20–30 shorts + YouTube video" },
  { key: "sat_repurpose", time: "12:00", label: "Repurpose YouTube to LinkedIn and X, fill the scheduler" },
];

const SUNDAY: RoutineItem[] = [
  { key: "sun_lists", time: "09:00", label: "Top up lists: Instagram 150, Dream 100 15, call list" },
  { key: "sun_plan", time: "11:00", label: "Plan next week" },
];

export type DayRoutine = {
  kind: "weekday" | "saturday" | "sunday";
  items: RoutineItem[];
  /** Items that exist in the routine but start on a later date. */
  upcoming: RoutineItem[];
};

export function routineFor(ymd: string): DayRoutine {
  const dow = weekdayOf(ymd);
  if (dow === 6) return { kind: "saturday", items: SATURDAY, upcoming: [] };
  if (dow === 0) return { kind: "sunday", items: SUNDAY, upcoming: [] };

  const base = WEEKDAY.map((item) =>
    dow === 5 && item.key === "numbers_am"
      ? { ...item, time: "06:00–06:30", label: "Friday review: numbers vs floors, change one thing" }
      : item,
  );
  return {
    kind: "weekday",
    items: base.filter((i) => !i.from || ymd >= i.from),
    upcoming: base.filter((i) => i.from && ymd < i.from),
  };
}

export const ALL_ROUTINE_KEYS = new Set([...WEEKDAY, ...SATURDAY, ...SUNDAY].map((i) => i.key));

/** UK clock time now as "HH:MM". */
export function ukTimeNow(now = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

/** The routine block running at `hhmm`: the last one whose start time has passed. */
export function currentBlock(items: RoutineItem[], hhmm: string): string | null {
  let key: string | null = null;
  for (const item of items) if (item.time.slice(0, 5) <= hhmm) key = item.key;
  return key;
}
