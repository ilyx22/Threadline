/**
 * Reply hours, suggested call times and response time. Pure; no calendar is
 * read, so suggested times are inside the owner's booking hours and off
 * holidays, but may clash with something already booked.
 */

import { REPLY_HOURS, REPLY_TARGET_MINUTES } from "./config";

export type WorkingHours = { timeZone: string; startHour: number; endHour: number; days: number[] };

/** When the reply clock runs (see config.ts). Also the window for proposed call times. */
export const WORKING_HOURS: WorkingHours = REPLY_HOURS;

/** Target for the first reply, counted in working minutes only. */
export const FIRST_RESPONSE_TARGET_MINUTES = REPLY_TARGET_MINUTES;

type Parts = { year: number; month: number; day: number; hour: number; minute: number };

function partsIn(date: Date, timeZone: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour) % 24, minute: Number(p.minute) };
}

/** Milliseconds the zone is ahead of UTC at this instant. */
function offsetMs(date: Date, timeZone: string) {
  const p = partsIn(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(date.getTime() / 60_000) * 60_000;
}

/** The instant a wall-clock time in a zone happens. */
export function zonedTime(year: number, month: number, day: number, hour: number, minute: number, timeZone: string) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let t = guess - offsetMs(new Date(guess), timeZone);
  t = guess - offsetMs(new Date(t), timeZone);
  return new Date(t);
}

const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const nextDay = (y: number, m: number, d: number) => {
  const n = new Date(Date.UTC(y, m - 1, d + 1));
  return [n.getUTCFullYear(), n.getUTCMonth() + 1, n.getUTCDate()] as const;
};

/** Minutes of working time between two instants (0 if end is not after start). */
export function workingMinutesBetween(start: Date, end: Date, wh: WorkingHours = WORKING_HOURS) {
  if (end.getTime() <= start.getTime()) return 0;
  const s = partsIn(start, wh.timeZone);
  let [y, m, d] = [s.year, s.month, s.day];
  let total = 0;
  for (let i = 0; i < 400; i++) {
    const open = zonedTime(y, m, d, wh.startHour, 0, wh.timeZone);
    if (open.getTime() > end.getTime()) break;
    if (wh.days.includes(weekday(y, m, d))) {
      const close = zonedTime(y, m, d, wh.endHour, 0, wh.timeZone);
      const from = Math.max(open.getTime(), start.getTime());
      const to = Math.min(close.getTime(), end.getTime());
      if (to > from) total += (to - from) / 60_000;
    }
    [y, m, d] = nextDay(y, m, d);
  }
  return Math.round(total);
}

export type CallSlot = { start: Date; label: string };

export function formatSlot(date: Date, wh: WorkingHours = WORKING_HOURS) {
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: wh.timeZone, weekday: "long", day: "numeric", month: "long" }).format(date);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: wh.timeZone, hour: "numeric", minute: "2-digit" }).format(date).replace(/\s+/g, "").toLowerCase();
  return `${day}, ${time} ET`;
}

/** When a call can be booked: the owner's Calendly hours, weekdays 19:30 to 23:45 UK. */
export const CALL_HOURS = { timeZone: "Europe/London", start: 19 * 60 + 30, end: 23 * 60 + 45, days: [1, 2, 3, 4, 5] } as const;
/** The diagnosis call is 45 minutes and must finish inside those hours. */
export const CALL_MINUTES = 45;

/** Candidate start times, Eastern. The clocks change on different days, so each is checked against UK hours. */
const SLOT_TIMES: [number, number][] = [[15, 0], [16, 0], [15, 30], [16, 30], [17, 0]];

const nthMonday = (y: number, m: number, n: number) => 1 + ((8 - weekday(y, m, 1)) % 7) + (n - 1) * 7;

/** US federal holidays (with the day they are observed) plus 24 to 26 December. */
export function isNoCallDay(y: number, m: number, d: number): boolean {
  if (m === 12 && d >= 24 && d <= 26) return true;
  const wd = weekday(y, m, d);
  // A holiday on a Saturday is observed on Friday, on a Sunday on Monday.
  for (const [hm, hd] of [[1, 1], [6, 19], [7, 4], [11, 11], [12, 25]]) {
    if (m === hm && d === hd) return true;
    const at = Date.UTC(y, m - 1, d);
    for (const hy of [y, y + 1]) {
      const h = Date.UTC(hy, hm - 1, hd);
      const hw = new Date(h).getUTCDay();
      if ((hw === 6 && at === h - 86_400_000) || (hw === 0 && at === h + 86_400_000)) return true;
    }
  }
  if (wd === 1) {
    if (m === 1 && d === nthMonday(y, 1, 3)) return true; // Martin Luther King Jr. Day
    if (m === 2 && d === nthMonday(y, 2, 3)) return true; // Washington's Birthday
    if (m === 5 && d + 7 > 31) return true; // Memorial Day
    if (m === 9 && d === nthMonday(y, 9, 1)) return true; // Labor Day
    if (m === 10 && d === nthMonday(y, 10, 2)) return true; // Columbus Day
  }
  return m === 11 && wd === 4 && d >= 22 && d <= 28; // Thanksgiving
}

function insideCallHours(start: Date): boolean {
  const p = partsIn(start, CALL_HOURS.timeZone);
  const at = p.hour * 60 + p.minute;
  return (CALL_HOURS.days as readonly number[]).includes(weekday(p.year, p.month, p.day)) && at >= CALL_HOURS.start && at + CALL_MINUTES <= CALL_HOURS.end;
}

/**
 * Suggested call times: `count` different working days from tomorrow, up to
 * three weeks out. It does not read the owner's calendar, so the page asks them
 * to check the times first.
 */
export function proposeCallSlots(now: Date, count = 3, wh: WorkingHours = WORKING_HOURS): CallSlot[] {
  const today = partsIn(now, wh.timeZone);
  let [y, m, d] = [today.year, today.month, today.day];
  const slots: CallSlot[] = [];
  for (let offset = 1; offset <= 21 && slots.length < count; offset++) {
    [y, m, d] = nextDay(y, m, d);
    if (!wh.days.includes(weekday(y, m, d)) || isNoCallDay(y, m, d)) continue;
    const open = SLOT_TIMES.map(([h, min]) => zonedTime(y, m, d, h, min, wh.timeZone)).filter(insideCallHours);
    if (!open.length) continue;
    const start = open[slots.length % open.length];
    slots.push({ start, label: formatSlot(start, wh) });
  }
  return slots;
}

/** The instant at which `minutes` of working time have passed since `start`. */
export function addWorkingMinutes(start: Date, minutes: number, wh: WorkingHours = WORKING_HOURS): Date {
  let left = minutes * 60_000;
  const s = partsIn(start, wh.timeZone);
  let [y, m, d] = [s.year, s.month, s.day];
  for (let i = 0; i < 400; i++) {
    if (wh.days.includes(weekday(y, m, d))) {
      const from = Math.max(zonedTime(y, m, d, wh.startHour, 0, wh.timeZone).getTime(), start.getTime());
      const close = zonedTime(y, m, d, wh.endHour, 0, wh.timeZone).getTime();
      if (close > from) {
        if (close - from >= left) return new Date(from + left);
        left -= close - from;
      }
    }
    [y, m, d] = nextDay(y, m, d);
  }
  return start;
}

/** Working milliseconds between two instants, unrounded. */
export function workingMsBetween(start: Date, end: Date, wh: WorkingHours = WORKING_HOURS) {
  if (end.getTime() <= start.getTime()) return 0;
  const s = partsIn(start, wh.timeZone);
  let [y, m, d] = [s.year, s.month, s.day];
  let total = 0;
  for (let i = 0; i < 400; i++) {
    const open = zonedTime(y, m, d, wh.startHour, 0, wh.timeZone);
    if (open.getTime() > end.getTime()) break;
    if (wh.days.includes(weekday(y, m, d))) {
      const close = zonedTime(y, m, d, wh.endHour, 0, wh.timeZone);
      total += Math.max(0, Math.min(close.getTime(), end.getTime()) - Math.max(open.getTime(), start.getTime()));
    }
    [y, m, d] = nextDay(y, m, d);
  }
  return total;
}

export type Clock = {
  /** Working milliseconds left; negative once late. */
  leftMs: number;
  late: boolean;
  /** False outside the reply hours: the clock is paused. */
  running: boolean;
};

/** The countdown for someone who has been waiting since `since`. */
export function replyClock(since: Date, now = new Date(), target = FIRST_RESPONSE_TARGET_MINUTES, wh: WorkingHours = WORKING_HOURS): Clock {
  const leftMs = target * 60_000 - workingMsBetween(since, now, wh);
  const p = partsIn(now, wh.timeZone);
  const running = wh.days.includes(weekday(p.year, p.month, p.day)) && p.hour >= wh.startHour && p.hour < wh.endHour;
  return { leftMs, late: leftMs < 0, running };
}

/** "11:32 left", "late by 26 min", "late by 3 h", and paused outside hours. */
export function clockLabel(c: Clock): string {
  if (c.late) {
    const min = Math.ceil(-c.leftMs / 60_000);
    return min < 60 ? `late by ${min} min` : `late by ${Math.floor(min / 60)} h`;
  }
  const s = Math.ceil(c.leftMs / 1000);
  const t = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return c.running ? `${t} left` : `${t} left, paused`;
}

export type FirstResponse = {
  minutes: number;
  responded: boolean;
  status: "on_time" | "late" | "waiting" | "overdue";
};

/** Working minutes from arrival to the first reply (or to now, while waiting), against the 15-minute target. */
export function firstResponse(arrivedAt: Date, respondedAt: Date | null, now = new Date(), wh: WorkingHours = WORKING_HOURS): FirstResponse {
  const minutes = workingMinutesBetween(arrivedAt, respondedAt ?? now, wh);
  const within = minutes <= FIRST_RESPONSE_TARGET_MINUTES;
  return { minutes, responded: Boolean(respondedAt), status: respondedAt ? (within ? "on_time" : "late") : within ? "waiting" : "overdue" };
}
