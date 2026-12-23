/**
 * Reply timer settings. Change the hours here, or set REPLY_HOURS in the
 * environment as "<time zone>|<start hour>-<end hour>|<days>", where days are
 * 0 (Sunday) to 6 (Saturday): "America/New_York|9-17|1-5". The clock only runs
 * inside these hours, so a message at 2am is not "late" by breakfast.
 */
export type ReplyHours = { timeZone: string; startHour: number; endHour: number; days: number[] };

export const DEFAULT_REPLY_HOURS: ReplyHours = { timeZone: "America/New_York", startHour: 9, endHour: 17, days: [1, 2, 3, 4, 5] };

/** Reply within this many working minutes. */
export const REPLY_TARGET_MINUTES = 15;
/** Reminders after this many working minutes of waiting. */
export const REMINDER_MINUTES = [0, 5, 15] as const;

export function parseReplyHours(value: string | undefined): ReplyHours {
  const m = value?.trim().match(/^([A-Za-z_]+(?:\/[A-Za-z_]+)*)\|(\d{1,2})-(\d{1,2})\|([0-6])-([0-6])$/);
  if (!m) return DEFAULT_REPLY_HOURS;
  const [startHour, endHour, from, to] = [Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  if (startHour >= endHour || endHour > 24 || from > to) return DEFAULT_REPLY_HOURS;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: m[1] });
  } catch {
    return DEFAULT_REPLY_HOURS;
  }
  return { timeZone: m[1], startHour, endHour, days: Array.from({ length: to - from + 1 }, (_, i) => from + i) };
}

export const REPLY_HOURS: ReplyHours = parseReplyHours(process.env.REPLY_HOURS);
