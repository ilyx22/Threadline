import {
  EMAIL_SENDING_START,
  addDaysYmd,
  dailyFloor,
  isWeekday,
  weekDays,
  type KpiDef,
  type KpiKey,
  type Values,
} from "./kpis";

/**
 * "Numbers you need": work backwards from a monthly client goal to the daily
 * sends each channel needs. Pure; tested in plan.test.ts.
 *
 *   calls held   = clients ÷ close rate
 *   calls booked = calls held ÷ show-up rate
 *   bookings are split across channels by what each channel yields at its
 *   locked floor volume and floor rate, then each channel's sends = its
 *   bookings ÷ its booking-per-send rate.
 */

export const DEFAULT_CLIENTS_PER_MONTH = 2;
/** Weekdays in an average month (52 × 5 ÷ 12). */
export const WEEKDAYS_PER_MONTH = (52 * 5) / 12;
/** Sends on a channel before its own measured rate is used. */
export const ACTUAL_MIN_SENDS = 100;
/**
 * Share of replies that become a booked call where no booking rate is locked
 * (SOP: at least 20% of interested replies should book). Shown as assumed.
 */
export const REPLY_TO_BOOKING = 0.2;

export const CLOSE = { floor: 0.2, target: 0.3 };
export const SHOW = { floor: 0.7, target: 0.8 };

export type PlanChannel = {
  key: "instagram" | "linkedin" | "dream100" | "calls" | "email";
  label: string;
  send: KpiKey;
  reply: KpiKey;
  /** Locked floor volume per weekday (full ramp). */
  volume: number;
  /** Reply (or pick-up) rate: floor and target. */
  replyRate: { floor: number; target: number };
  /** Booking per send: floor and target. */
  book: { floor: number; target: number };
  /** True where the booking rate is derived with REPLY_TO_BOOKING. */
  assumed: boolean;
  /** Bookings counted directly, when a KPI exists for them. */
  booked?: KpiKey;
  started: boolean;
};

export const PLAN_CHANNELS: PlanChannel[] = [
  { key: "instagram", label: "Instagram DMs", send: "ig_dms", reply: "ig_replies", booked: "ig_booked", volume: 30, replyRate: { floor: 0.05, target: 0.05 }, book: { floor: 0.01, target: 0.02 }, assumed: false, started: true },
  { key: "linkedin", label: "LinkedIn DMs", send: "li_dms", reply: "li_replies", volume: 30, replyRate: { floor: 0.05, target: 0.05 }, book: { floor: 0.05 * REPLY_TO_BOOKING, target: 0.05 * REPLY_TO_BOOKING }, assumed: true, started: true },
  { key: "dream100", label: "Dream 100 Looms", send: "looms", reply: "loom_replies", volume: 3, replyRate: { floor: 1 / 5, target: 1 / 3 }, book: { floor: (1 / 5) * REPLY_TO_BOOKING, target: (1 / 3) * REPLY_TO_BOOKING }, assumed: true, started: true },
  { key: "calls", label: "Cold call dials", send: "dials", reply: "pickups", booked: "call_bookings", volume: 150, replyRate: { floor: 0.2, target: 0.2 }, book: { floor: 1 / 200, target: 1 / 200 }, assumed: false, started: true },
  { key: "email", label: "Cold emails", send: "emails", reply: "email_replies", volume: 150, replyRate: { floor: 0.003, target: 0.005 }, book: { floor: 0.003 * REPLY_TO_BOOKING, target: 0.005 * REPLY_TO_BOOKING }, assumed: true, started: EMAIL_SENDING_START !== null },
];

export type Basis = "floor" | "target" | "actual";

export type ChannelNeed = {
  key: PlanChannel["key"];
  label: string;
  share: number;
  bookingsPerWeekday: number;
  rate: number;
  sendsPerBooking: number;
  perWeekday: number;
  perWeek: number;
  /** For "actual": whether the channel's own data was used. */
  measured?: boolean;
};

export type PlanResult = {
  basis: Basis;
  clientsPerMonth: number;
  close: number;
  show: number;
  heldPerMonth: number;
  bookedPerMonth: number;
  bookedPerWeekday: number;
  channels: ChannelNeed[];
};

export type ActualRates = {
  close?: number;
  show?: number;
  /** Booking per send, only for channels with enough sends. */
  book: Partial<Record<PlanChannel["key"], number>>;
};

/** Each started channel's share of bookings: floor volume × floor booking rate. */
export function channelShares(channels = PLAN_CHANNELS): Map<PlanChannel["key"], number> {
  const live = channels.filter((c) => c.started);
  const total = live.reduce((t, c) => t + c.volume * c.book.floor, 0);
  return new Map(live.map((c) => [c.key, total ? (c.volume * c.book.floor) / total : 0]));
}

export function planNeeds(
  clientsPerMonth: number,
  basis: Basis,
  actual: ActualRates = { book: {} },
  channels = PLAN_CHANNELS,
): PlanResult {
  const pick = (r: { floor: number; target: number }, a?: number) =>
    basis === "target" ? r.target : basis === "actual" && a !== undefined ? a : r.floor;
  const close = pick(CLOSE, actual.close);
  const show = pick(SHOW, actual.show);
  const heldPerMonth = clientsPerMonth / close;
  const bookedPerMonth = heldPerMonth / show;
  const bookedPerWeekday = bookedPerMonth / WEEKDAYS_PER_MONTH;
  const shares = channelShares(channels);

  return {
    basis,
    clientsPerMonth,
    close,
    show,
    heldPerMonth,
    bookedPerMonth,
    bookedPerWeekday,
    channels: channels
      .filter((c) => c.started)
      .map((c) => {
        const measured = basis === "actual" && actual.book[c.key] !== undefined && actual.book[c.key]! > 0;
        const rate = measured ? actual.book[c.key]! : pick(c.book);
        const share = shares.get(c.key) ?? 0;
        const bookingsPerWeekday = bookedPerWeekday * share;
        const perWeekday = bookingsPerWeekday / rate;
        return {
          key: c.key,
          label: c.label,
          share,
          bookingsPerWeekday,
          rate,
          sendsPerBooking: 1 / rate,
          perWeekday,
          perWeek: perWeekday * 5,
          ...(basis === "actual" ? { measured } : {}),
        };
      }),
  };
}

/**
 * Measured rates from KPI entries (any span of days), used only where there is
 * enough data: ACTUAL_MIN_SENDS sends for a channel, 20 bookings for show-up,
 * 10 held calls for close rate.
 */
export function actualRates(values: Values): ActualRates {
  const sum = (k: KpiKey) => Object.values(values).reduce((t, day) => t + (day[k] ?? 0), 0);
  const book: ActualRates["book"] = {};
  for (const c of PLAN_CHANNELS) {
    if (!c.started) continue;
    const sends = sum(c.send);
    if (sends < ACTUAL_MIN_SENDS) continue;
    book[c.key] = c.booked ? sum(c.booked) / sends : (sum(c.reply) / sends) * REPLY_TO_BOOKING;
  }
  const booked = sum("calls_booked");
  const held = sum("calls_held");
  return {
    book,
    show: booked >= 20 ? held / booked : undefined,
    close: held >= 10 ? sum("clients_won") / held : undefined,
  };
}

export function hasActualData(a: ActualRates): boolean {
  return Object.keys(a.book).length > 0 || a.show !== undefined || a.close !== undefined;
}

/* ------------------------------ Needed today ------------------------------ */

export type Need =
  | { kind: "count"; today: number; week: number; entered: number | null; weekTotal: number }
  | { kind: "rate"; today: number | null; week: number | null; entered: number | null; weekTotal: number; label: string }
  | { kind: "starts"; label: string }
  | { kind: "rest" }
  | { kind: "tracked" };

function daysBefore(ymd: string, days: string[]) {
  return days.filter((d) => d <= ymd);
}

/** First day on or after `ymd` (within ~4 months) with a floor, as "4 Jan". */
function startLabel(def: KpiDef, ymd: string): string | null {
  for (let i = 1; i < 130; i++) {
    const d = addDaysYmd(ymd, i);
    if (dailyFloor(def, d) !== null) {
      return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    }
  }
  return null;
}

/**
 * What a KPI needs on `ymd`: the higher of its locked floor and what the
 * monthly client goal needs at floor rates (same maths as "Numbers you need").
 */
export function kpiNeed(def: KpiDef, ymd: string, values: Values, clientsPerMonth: number): Need {
  const days = weekDays(ymd);
  const weekTotal = daysBefore(ymd, days).reduce((t, d) => t + (values[d]?.[def.key] ?? 0), 0);
  const entered = values[ymd]?.[def.key] ?? null;

  if (def.kind === "count") {
    if (def.noFloor) return { kind: "tracked" };
    const plan = planNeeds(clientsPerMonth, "floor");
    const channel = PLAN_CHANNELS.find((c) => c.send === def.key);
    const planned = def.key === "calls_booked" ? plan.bookedPerWeekday : channel ? plan.channels.find((c) => c.key === channel.key)?.perWeekday ?? 0 : 0;
    const needOn = (d: string) => {
      const floor = dailyFloor(def, d);
      return floor === null ? null : Math.max(floor, Math.ceil(planned));
    };
    const today = needOn(ymd);
    if (today === null) {
      if (def.days === "weekdays" && !isWeekday(ymd) && days.some((d) => needOn(d) !== null)) return { kind: "rest" };
      const start = startLabel(def, ymd);
      return { kind: "starts", label: start ? `Starts ${start}` : def.key === "emails" ? "Starts when sending starts" : "No floor yet" };
    }
    const week = days.reduce((t, d) => t + (needOn(d) ?? 0), 0);
    return { kind: "count", today, week, entered, weekTotal };
  }

  if (def.from === null) return { kind: "starts", label: "Starts when sending starts" };
  if (def.from && ymd < def.from) {
    const d = new Date(`${def.from}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    return { kind: "starts", label: `Starts ${d}` };
  }
  const baseToday = values[ymd]?.[def.of];
  const baseWeek = daysBefore(ymd, days).reduce((t, d) => t + (values[d]?.[def.of] ?? 0), 0);
  return {
    kind: "rate",
    today: baseToday ? Math.ceil(baseToday * def.floorRate - 1e-9) : null,
    week: baseWeek ? Math.ceil(baseWeek * def.floorRate - 1e-9) : null,
    entered,
    weekTotal,
    label: def.floorLabel,
  };
}

/** green / amber / red against a need; neutral before anything is entered. */
export function needTone(done: number | null, need: number | null): "positive" | "warning" | "negative" | "neutral" {
  if (done === null || !need) return "neutral";
  if (done >= need) return "positive";
  return done >= need * 0.8 ? "warning" : "negative";
}
