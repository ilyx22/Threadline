import "server-only";
import { prisma } from "@/lib/db/client";
import {
  KPIS,
  addDaysYmd,
  dailyFloor,
  dateToYmd,
  mondayOf,
  ukToday,
  weekDays,
  ymdToDate,
  type KpiKey,
  type Values,
} from "@/lib/owner/kpis";
import { DEFAULT_CLIENTS_PER_MONTH, actualRates, type ActualRates } from "@/lib/owner/plan";

/** Owner settings live in OwnerKpiEntry on a fixed date, keyed "setting.*". */
export const SETTINGS_DATE = "2000-01-01";
export const CLIENTS_SETTING = "setting.clients_per_month";

export async function clientsPerMonth(): Promise<number> {
  const row = await prisma.ownerKpiEntry.findUnique({
    where: { date_key: { date: ymdToDate(SETTINGS_DATE), key: CLIENTS_SETTING } },
  });
  return row?.value ?? DEFAULT_CLIENTS_PER_MONTH;
}

export type ChannelKey = "instagram" | "linkedin" | "dream100" | "calls" | "email" | "inbound";
export type WeekNums = { sent: number; replies: number; positive: number | null; booked: number | null; won: number };
export type ChannelRow = {
  key: ChannelKey;
  label: string;
  sentLabel: string;
  replyLabel: string;
  thisWeek: WeekNums;
  lastWeek: WeekNums;
  /** Weekly send floor to date (this week) and the reply floor rate, when locked. */
  sendFloorToDate: number | null;
  replyFloor: number | null;
};

const ROWS: { key: ChannelKey; label: string; send: KpiKey | null; reply: KpiKey | null; positive?: KpiKey; booked?: KpiKey; sentLabel: string; replyLabel: string }[] = [
  { key: "instagram", label: "Instagram", send: "ig_dms", reply: "ig_replies", positive: "ig_positive", booked: "ig_booked", sentLabel: "openers", replyLabel: "replies" },
  { key: "linkedin", label: "LinkedIn", send: "li_dms", reply: "li_replies", sentLabel: "DMs", replyLabel: "replies" },
  { key: "dream100", label: "Dream 100", send: "looms", reply: "loom_replies", sentLabel: "Looms", replyLabel: "replies" },
  { key: "calls", label: "Cold calls", send: "dials", reply: "pickups", booked: "call_bookings", sentLabel: "dials", replyLabel: "pick-ups" },
  { key: "email", label: "Cold email", send: "emails", reply: "email_replies", sentLabel: "emails", replyLabel: "replies" },
  { key: "inbound", label: "Inbound / content", send: "posts", reply: null, sentLabel: "posts", replyLabel: "applications" },
];

/** Which row a prospect's free-text channel belongs to. */
export function channelOf(channel: string | null, demandSource: string | null): ChannelKey | null {
  const c = (channel ?? "").toLowerCase();
  if (c.includes("instagram") || c === "ig") return "instagram";
  if (c.includes("linkedin")) return "linkedin";
  if (c.includes("loom") || c.includes("dream")) return "dream100";
  if (c.includes("call") || c.includes("phone") || c.includes("dial")) return "calls";
  if (c.includes("email") || c.includes("mail")) return "email";
  if (demandSource && demandSource !== "outbound") return "inbound";
  return null;
}

export type AcquisitionOverview = {
  today: string;
  clientsPerMonth: number;
  rows: ChannelRow[];
  igQueued: number;
  calls: { booked: number; held: number; won: number; bookedFloorToDate: number | null };
  actual: ActualRates;
  values: Values;
};

export async function acquisitionOverview(): Promise<AcquisitionOverview> {
  const today = ukToday();
  const mon = mondayOf(today);
  const lastMon = addDaysYmd(mon, -7);
  const from = addDaysYmd(mon, -56); // eight weeks for measured rates

  const [entries, target, igQueued, won, apps, inboundCalls] = await Promise.all([
    prisma.ownerKpiEntry.findMany({
      where: { date: { gte: ymdToDate(from), lte: ymdToDate(today) } },
      select: { date: true, key: true, value: true },
    }),
    clientsPerMonth(),
    prisma.prospect.count({ where: { igStage: "to_dm" } }),
    prisma.prospect.findMany({
      where: { state: "won", closedAt: { gte: ymdToDate(lastMon) } },
      select: { channel: true, demandSource: true, closedAt: true },
    }),
    prisma.application.findMany({ where: { createdAt: { gte: ymdToDate(lastMon) } }, select: { createdAt: true } }),
    prisma.salesCall.findMany({
      where: { createdAt: { gte: ymdToDate(lastMon) }, prospect: { demandSource: { in: ["content_sourced", "content_assisted", "inbound_other", "referral"] } } },
      select: { createdAt: true },
    }),
  ]);

  const values: Values = {};
  for (const e of entries) (values[dateToYmd(e.date)] ??= {})[e.key] = e.value;

  const inWeek = (d: Date | null, start: string) => {
    if (!d) return false;
    const ymd = dateToYmd(d);
    return ymd >= start && ymd <= addDaysYmd(start, 6);
  };
  const sum = (k: KpiKey, start: string) =>
    weekDays(start).reduce((t, d) => t + (values[d]?.[k] ?? 0), 0);

  const nums = (r: (typeof ROWS)[number], start: string): WeekNums => ({
    sent: r.send ? sum(r.send, start) : 0,
    replies: r.reply ? sum(r.reply, start) : r.key === "inbound" ? apps.filter((a) => inWeek(a.createdAt, start)).length : 0,
    positive: r.positive ? sum(r.positive, start) : null,
    booked: r.booked ? sum(r.booked, start) : r.key === "inbound" ? inboundCalls.filter((c) => inWeek(c.createdAt, start)).length : null,
    won: won.filter((p) => inWeek(p.closedAt, start) && channelOf(p.channel, p.demandSource) === r.key).length,
  });

  const counted = weekDays(today).filter((d) => d < today || values[d] !== undefined);
  const floorToDate = (k: KpiKey | null) => {
    if (!k) return null;
    const def = KPIS.find((x) => x.key === k)!;
    const floors = counted.map((d) => dailyFloor(def, d)).filter((f): f is number => f !== null);
    return floors.length ? floors.reduce((a, b) => a + b, 0) : null;
  };

  const rows: ChannelRow[] = ROWS.map((r) => {
    const replyDef = r.reply ? KPIS.find((x) => x.key === r.reply) : undefined;
    return {
      key: r.key,
      label: r.label,
      sentLabel: r.sentLabel,
      replyLabel: r.replyLabel,
      thisWeek: nums(r, mon),
      lastWeek: nums(r, lastMon),
      sendFloorToDate: floorToDate(r.send),
      replyFloor: replyDef && replyDef.kind === "rate" ? replyDef.floorRate : null,
    };
  });

  return {
    today,
    clientsPerMonth: target,
    rows,
    igQueued,
    calls: {
      booked: sum("calls_booked", mon),
      held: sum("calls_held", mon),
      won: sum("clients_won", mon),
      bookedFloorToDate: floorToDate("calls_booked"),
    },
    actual: actualRates(values),
    values,
  };
}

/** The single weakest step this week, in plain words. Null when nothing is weak. */
export function weakestStep(o: AcquisitionOverview): { title: string; detail: string } | null {
  const ig = o.rows.find((r) => r.key === "instagram")!;
  if (o.igQueued > 0 && ig.thisWeek.sent === 0) {
    return { title: `Instagram: ${o.igQueued} queued, 0 sent yet`, detail: "Open the to-DM list and send today's batch." };
  }
  const candidates: { score: number; title: string; detail: string }[] = [];
  for (const r of o.rows) {
    if (r.sendFloorToDate && r.sendFloorToDate > 0) {
      const ratio = r.thisWeek.sent / r.sendFloorToDate;
      if (ratio < 1)
        candidates.push({ score: ratio, title: `${r.label}: ${r.thisWeek.sent} ${r.sentLabel} vs ${r.sendFloorToDate} floor so far`, detail: "Volume is the gap. Block the time and send." });
    }
    if (r.replyFloor && r.thisWeek.sent >= 20) {
      const rate = r.thisWeek.replies / r.thisWeek.sent;
      const ratio = rate / r.replyFloor;
      if (ratio < 1)
        candidates.push({ score: ratio, title: `${r.label}: ${(rate * 100).toFixed(1)}% ${r.replyLabel} vs ${(r.replyFloor * 100).toFixed(1)}% floor`, detail: "The message is the gap. Change one thing in the opener." });
    }
  }
  const c = o.calls;
  if (c.booked >= 3 && c.held / c.booked < 0.7)
    candidates.push({ score: c.held / c.booked / 0.7, title: `Show-up: ${c.held} of ${c.booked} calls held`, detail: "Confirm the day before and send the reminder." });
  if (c.held >= 3 && c.won / c.held < 0.2)
    candidates.push({ score: c.won / c.held / 0.2, title: `Close rate: ${c.won} won from ${c.held} calls`, detail: "Review the call recordings against the script." });
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0] ? { title: candidates[0].title, detail: candidates[0].detail } : null;
}
