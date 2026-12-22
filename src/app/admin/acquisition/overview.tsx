import Link from "next/link";
import { ArrowRight, Target } from "lucide-react";
import { weakestStep, type AcquisitionOverview, type ChannelRow } from "@/lib/data/acquisition-overview";
import { ACTUAL_MIN_SENDS, REPLY_TO_BOOKING, hasActualData, planNeeds, type PlanResult } from "@/lib/owner/plan";
import { GoalForm } from "./goal-form";

const CH_VAR: Record<string, string> = {
  instagram: "instagram",
  linkedin: "linkedin",
  dream100: "dream100",
  calls: "calls",
  email: "email",
  inbound: "content",
};

const one = (n: number) => (n >= 10 ? Math.round(n).toLocaleString("en-GB") : n.toFixed(1));
const sends = (n: number) => Math.ceil(n).toLocaleString("en-GB");
const pct = (n: number) => `${(n * 100).toFixed(n < 0.01 ? 2 : n < 0.1 ? 1 : 0)}%`;

/** Works back from the monthly client goal to sends per channel. */
export function NumbersYouNeed({ overview }: { overview: AcquisitionOverview }) {
  const floor = planNeeds(overview.clientsPerMonth, "floor");
  const target = planNeeds(overview.clientsPerMonth, "target");
  const showActual = hasActualData(overview.actual);
  const actual = showActual ? planNeeds(overview.clientsPerMonth, "actual", overview.actual) : null;
  const plans: [string, PlanResult][] = [["At floor rates", floor], ["At target rates", target], ...(actual ? [["At your actual rates", actual] as [string, PlanResult]] : [])];

  return (
    <section aria-labelledby="needs" className="rounded-[24px] bg-elevated p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="needs" className="font-serif text-[28px] leading-none text-ink">
            Numbers you need
          </h2>
          <p className="mt-1.5 text-[13px] text-muted">Worked back from your monthly client goal.</p>
        </div>
        <GoalForm clients={overview.clientsPerMonth} />
      </div>

      <div className={`mt-5 grid gap-3 ${actual ? "lg:grid-cols-3" : "md:grid-cols-2"}`}>
        {plans.map(([label, p]) => (
          <div key={label} className="rounded-[16px] border border-line bg-surface p-4">
            <p className="text-[12px] font-medium text-faint">{label}</p>
            <p className="mt-1 text-[12.5px] text-muted">
              {pct(p.close)} close · {pct(p.show)} show-up
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div>
                <dt className="text-[11px] text-faint">Held / month</dt>
                <dd className="text-[22px] font-medium tabular text-ink">{one(p.heldPerMonth)}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-faint">Booked / month</dt>
                <dd className="text-[22px] font-medium tabular text-ink">{one(p.bookedPerMonth)}</dd>
              </div>
              <div>
                <dt className="text-[11px] text-faint">Booked / weekday</dt>
                <dd className="text-[22px] font-medium tabular text-accent">{p.bookedPerWeekday.toFixed(2)}</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-faint">
              <th className="py-2 pr-3 font-medium">Channel</th>
              <th className="py-2 pr-3 font-medium">Sends per booking</th>
              {plans.map(([label]) => (
                <th key={label} className="py-2 pr-3 text-right font-medium">
                  {label.replace("At ", "")}
                  <span className="block font-normal">per weekday · week</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {floor.channels.map((c) => (
              <tr key={c.key}>
                <td className="py-2.5 pr-3">
                  <span className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ backgroundColor: `var(--ch-${CH_VAR[c.key]}-ink)` }} aria-hidden />
                  <span className="text-ink">{c.label}</span>
                  <span className="ml-2 text-[11.5px] text-faint">{Math.round(c.share * 100)}% of bookings</span>
                </td>
                <td className="py-2.5 pr-3 tabular text-muted">
                  {sends(c.sendsPerBooking)}
                  {["linkedin", "dream100", "email"].includes(c.key) ? <span className="ml-1 text-[11px] text-warning">assumed</span> : null}
                </td>
                {plans.map(([label, p]) => {
                  const x = p.channels.find((y) => y.key === c.key)!;
                  return (
                    <td key={label} className="py-2.5 pr-3 text-right tabular text-ink">
                      <strong className="font-medium">{sends(x.perWeekday)}</strong>
                      <span className="text-muted"> · {sends(x.perWeek)}</span>
                      {p.basis === "actual" && x.measured ? <span className="ml-1 text-[11px] text-positive">yours</span> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11.5px] text-faint">
        Bookings split by what each channel yields at its floor. &ldquo;Assumed&rdquo; = {Math.round(REPLY_TO_BOOKING * 100)}% of replies book.
        {showActual ? "" : ` Your own rates appear after ${ACTUAL_MIN_SENDS} sends on a channel.`}
      </p>
    </section>
  );
}

function Cell({ now, last }: { now: number | null; last: number | null }) {
  if (now === null) return <td className="py-2.5 pr-3 text-right text-ghost">–</td>;
  return (
    <td className="py-2.5 pr-3 text-right tabular">
      <span className="text-ink">{now.toLocaleString("en-GB")}</span>
      <span className="text-[11.5px] text-faint"> / {last ?? 0}</span>
    </td>
  );
}

/** This week by channel, the weakest step, and the calls funnel. */
export function ChannelWeek({ overview }: { overview: AcquisitionOverview }) {
  const weak = weakestStep(overview);
  const c = overview.calls;
  return (
    <section className="space-y-4">
      {weak ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-[var(--ch-calls)] px-5 py-4 text-[var(--ch-calls-ink)]">
          <div className="flex items-start gap-3">
            <Target className="mt-1 size-4 shrink-0" aria-hidden />
            <div>
              <p className="text-[11.5px] font-medium uppercase tracking-wide">Weakest step this week</p>
              <p className="font-serif text-[24px] leading-tight">{weak.title}</p>
              <p className="text-[13px]">{weak.detail}</p>
            </div>
          </div>
          {weak.title.startsWith("Instagram") ? (
            <Link href="/admin/prospects/instagram" className="inline-flex items-center gap-1.5 rounded-full bg-elevated px-4 py-2 text-[13px] font-medium text-ink shadow-sm">
              Open to-DM list <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="rounded-[18px] bg-[var(--ch-sales)] px-5 py-4 text-[var(--ch-sales-ink)]">
          <p className="font-serif text-[22px]">No weak step this week</p>
        </div>
      )}

      <div className="rounded-[24px] bg-elevated p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-[26px] leading-none text-ink">This week by channel</h2>
          <p className="text-[12px] text-faint">this week / last week</p>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead>
              <tr className="text-[11.5px] text-faint">
                <th className="py-2 pr-3 font-medium">Channel</th>
                <th className="py-2 pr-3 text-right font-medium">Sent</th>
                <th className="py-2 pr-3 text-right font-medium">Replies</th>
                <th className="py-2 pr-3 text-right font-medium">Positive</th>
                <th className="py-2 pr-3 text-right font-medium">Booked</th>
                <th className="py-2 pr-3 text-right font-medium">Won</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {overview.rows.map((r: ChannelRow) => (
                <tr key={r.key}>
                  <td className="py-2.5 pr-3">
                    <span className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ backgroundColor: `var(--ch-${CH_VAR[r.key]}-ink)` }} aria-hidden />
                    <span className="text-ink">{r.label}</span>
                    <span className="ml-1.5 text-[11.5px] text-faint">{r.sentLabel}</span>
                  </td>
                  <Cell now={r.thisWeek.sent} last={r.lastWeek.sent} />
                  <Cell now={r.thisWeek.replies} last={r.lastWeek.replies} />
                  <Cell now={r.thisWeek.positive} last={r.lastWeek.positive} />
                  <Cell now={r.thisWeek.booked} last={r.lastWeek.booked} />
                  <Cell now={r.thisWeek.won} last={r.lastWeek.won} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-[24px] bg-elevated p-5 shadow-sm sm:p-6">
        <h2 className="font-serif text-[26px] leading-none text-ink">Calls this week</h2>
        <div className="mt-4 space-y-3">
          <FunnelBar label="Booked" value={c.booked} max={Math.max(c.booked, c.bookedFloorToDate ?? 0, 1)} floor={c.bookedFloorToDate} floorLabel="weekday floor so far" />
          <FunnelBar label="Held" value={c.held} max={Math.max(c.booked, 1)} floor={c.booked ? c.booked * 0.7 : null} floorLabel="70% show-up" />
          <FunnelBar label="Won" value={c.won} max={Math.max(c.booked, 1)} floor={c.held ? c.held * 0.2 : null} floorLabel="20% close" />
        </div>
      </div>
    </section>
  );
}

function FunnelBar({ label, value, max, floor, floorLabel }: { label: string; value: number; max: number; floor: number | null; floorLabel: string }) {
  const status = floor === null || floor === 0 ? "none" : value >= floor ? "ok" : value >= floor * 0.8 ? "close" : "below";
  const bar = status === "ok" ? "bg-positive" : status === "close" ? "bg-warning" : status === "below" ? "bg-negative" : "bg-accent";
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3">
      <span className="text-[13px] text-ink">{label}</span>
      <div className="relative h-3 rounded-full bg-raised">
        <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
        {floor ? (
          <span className="absolute -top-1 h-5 w-0.5 rounded bg-ink" style={{ left: `${Math.min(100, (floor / max) * 100)}%` }} title={`Floor: ${floor.toFixed(1)}`} />
        ) : null}
      </div>
      <span className="text-right text-[12.5px] tabular text-muted">
        <strong className="font-medium text-ink">{value}</strong>
        {floor ? ` vs ${one(floor)} (${floorLabel})` : ""}
      </span>
    </div>
  );
}
