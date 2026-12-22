import type { Metadata } from "next";
import { ChevronLeft, ChevronRight, RefreshCcw } from "lucide-react";
import { requireInternal } from "@/lib/auth/guard";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { PageHeader } from "@/components/admin/page-header";
import { connectedAutoKpis, kpiValues } from "@/lib/data/owner-kpis";
import {
  AUTO_KPIS,
  IG_FUNNEL,
  KPIS,
  MANUAL_KPIS,
  OUTREACH_START,
  addDaysYmd,
  belowTwoWeeksRunning,
  dailyFloor,
  dailyTarget,
  formatRate,
  isYmd,
  kpiDef,
  ukToday,
  weekResult,
  weekdayOf,
  type KpiDef,
  type Values,
  type WeekStatus,
} from "@/lib/owner/kpis";
import { KpiInput } from "../_components/kpi-input";
import { KpiBars } from "../_components/kpi-bars";
import { RoutinePanel } from "../_components/routine-panel";

export const metadata: Metadata = { title: "KPIs" };

const STATUS: Record<WeekStatus, { label: string; tone: "positive" | "negative" | "outline" | "neutral" }> = {
  on_floor: { label: "On floor", tone: "positive" },
  below: { label: "Below floor", tone: "negative" },
  no_data: { label: "No numbers yet", tone: "neutral" },
  no_floor: { label: "No floor yet", tone: "outline" },
};

function prettyDate(ymd: string) {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

export default async function KpisPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireInternal("acquisition.view");
  const params = await searchParams;
  const today = ukToday();
  const date = params.date && isYmd(params.date) && params.date <= today ? params.date : today;

  const values = await kpiValues(date);
  const flagged = KPIS.filter((k) => belowTwoWeeksRunning(k, date, values));
  const isFriday = weekdayOf(date) === 5;
  const entered = KPIS.filter((k) => values[date]?.[k.key] !== undefined).length;

  const connected = connectedAutoKpis();
  const groupsOf = (list: KpiDef[]) =>
    [...new Set(list.map((k) => k.group))].map((g) => ({ name: g, kpis: list.filter((k) => k.group === g) }));
  const sections = [
    { id: "manual", title: "Logged by you", hint: "Type the number in once a day (or at each sitting).", groups: groupsOf(MANUAL_KPIS) },
    { id: "auto", title: "Automatic", hint: "These will fill themselves once each tool is connected. Until then, type them in; a typed number always wins.", groups: groupsOf(AUTO_KPIS) },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="KPIs"
        title={date === today ? "Today's numbers" : prettyDate(date)}
        description={`${entered} of ${KPIS.length} entered${date === today ? ` · ${prettyDate(date)}` : ""}${date < OUTREACH_START ? " · outreach floors start Mon 4 Jan" : ""}`}
        actions={
          <>
            <ButtonLink href={`/admin/kpis?date=${addDaysYmd(date, -1)}`} variant="secondary" size="sm" icon={ChevronLeft}>
              Previous day
            </ButtonLink>
            {date !== today ? (
              <>
                <ButtonLink href={`/admin/kpis?date=${addDaysYmd(date, 1)}`} variant="secondary" size="sm" iconRight={ChevronRight}>
                  Next
                </ButtonLink>
                <ButtonLink href="/admin/kpis" variant="primary" size="sm">
                  Today
                </ButtonLink>
              </>
            ) : null}
          </>
        }
      />

      {flagged.length > 0 ? (
        <Notice tone="warning" icon={RefreshCcw} title={isFriday ? "Friday review: change one thing" : "Below floor two weeks running"}>
          {flagged.map((k) => k.label).join(", ")}. Pick one and change one thing about it this week
          (message, list, time of day or volume), then watch the number.
        </Notice>
      ) : isFriday ? (
        <Notice tone="positive" title="Friday review">
          Nothing has been below floor two weeks running.
        </Notice>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-10">
          <IgFunnel date={date} values={values} />

          {sections.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`s-${section.id}`} className="space-y-5">
              <div className="border-b border-line pb-2">
                <h2 id={`s-${section.id}`} className="text-[17px] font-medium tracking-tight text-ink">
                  {section.title}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-faint">{section.hint}</p>
              </div>
              {section.groups.map((group) => (
                <div key={group.name}>
                  <h3 className="text-eyebrow mb-2.5 text-faint">{group.name}</h3>
                  <div className="grid gap-3 xl:grid-cols-2">
                    {group.kpis.map((def) => (
                      <KpiSection
                        key={def.key}
                        def={def}
                        date={date}
                        values={values}
                        flagged={flagged.includes(def)}
                        connected={connected.has(def.key)}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>

        <aside className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <RoutinePanel date={date} />
          <p className="px-1 text-[12px] leading-relaxed text-faint">
            Weeks run Monday to Sunday. Outreach floors count weekdays only. A day counts towards
            the week once its number is in.
          </p>
        </aside>
      </div>
    </div>
  );
}

function KpiSection({
  def,
  date,
  values,
  flagged,
  connected,
}: {
  def: KpiDef;
  date: string;
  values: Values;
  flagged: boolean;
  connected: boolean;
}) {
  const value = values[date]?.[def.key] ?? null;
  const week = weekResult(def, date, values);
  const status =
    def.kind === "count" && def.noFloor ? { label: "Tracked", tone: "outline" as const } : STATUS[week.status];
  const last7 = Array.from({ length: 7 }, (_, i) => addDaysYmd(date, i - 6)).map((ymd) => ({
    ymd,
    value: values[ymd]?.[def.key] ?? null,
    floor: dailyFloor(def, ymd),
  }));

  let todayLine: string;
  let weekLine: string;
  if (def.kind === "count") {
    const floor = dailyFloor(def, date);
    const target = dailyTarget(def, date);
    todayLine =
      def.noFloor
        ? "Tracked for the Instagram funnel"
        : floor === null
        ? "No floor today"
        : `Floor ${floor.toLocaleString("en-GB")}${target && target !== floor ? ` · target ${target.toLocaleString("en-GB")}` : ""}`;
    weekLine =
      week.floorWeek === null
        ? week.total.toLocaleString("en-GB")
        : `${week.total.toLocaleString("en-GB")} so far vs floor ${(week.floorToDate ?? 0).toLocaleString("en-GB")} · week ${week.floorWeek.toLocaleString("en-GB")}`;
  } else {
    const base = kpiDef(def.of)!;
    const baseToday = values[date]?.[def.of];
    todayLine = `Floor ${def.floorLabel}${def.targetLabel ? ` · target ${def.targetLabel}` : ""}`;
    if (baseToday) todayLine += ` (${Math.ceil(baseToday * def.floorRate)} today)`;
    weekLine = week.base
      ? `${week.total} from ${week.base} ${base.label} = ${formatRate(week.total / week.base)}`
      : `${week.total} · no ${base.label} yet`;
  }

  return (
    <article
      id={def.key}
      className={`rounded-lg border bg-elevated p-4 sm:p-5 ${flagged ? "border-negative/40" : "border-line"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-[16px] font-medium leading-tight text-ink">{def.label}</h3>
          <p className="mt-1 text-[12.5px] text-muted">{todayLine}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {def.source.kind === "auto" ? (
            <Badge tone="info">{connected ? `Auto · ${def.source.label}` : `Auto: connects to ${def.source.label}`}</Badge>
          ) : null}
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
      </div>

      <div className="mt-4 flex items-end justify-between gap-4">
        <KpiInput date={date} kpiKey={def.key} label={def.label} value={value} />
        <KpiBars days={last7} />
      </div>

      <div className="mt-3 border-t border-line pt-3">
        <p className="text-[13px] tabular text-ink">
          <span className="text-faint">This week · </span>
          {weekLine}
        </p>
        {def.kind === "count" && def.note ? (
          <p className="mt-0.5 text-[11.5px] text-faint">{def.note}</p>
        ) : null}
      </div>
    </article>
  );
}


/** Instagram DM funnel for the week (SOP section D): totals, share of openers, targets. */
function IgFunnel({ date, values }: { date: string; values: Values }) {
  const results = IG_FUNNEL.map((stage) => ({ ...stage, total: weekResult(kpiDef(stage.key)!, date, values).total }));
  const openers = results[0].total;
  const goals: Record<string, { min: number; target: number }> = {
    ig_positive: { min: 0.04, target: 0.06 },
    ig_booked: { min: 0.01, target: 0.02 },
  };
  return (
    <section aria-labelledby="ig-funnel" className="rounded-lg border border-line bg-elevated p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ig-funnel" className="text-[15px] font-medium text-ink">Instagram DM funnel · this week</h2>
        <p className="text-[12px] text-faint">Targets: 6% positive, 2% booked (minimums 4% and 1%)</p>
      </div>
      <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {results.map((stage, i) => {
          const share = openers > 0 ? stage.total / openers : null;
          const goal = goals[stage.key];
          const tone =
            goal && share !== null ? (share >= goal.target ? "text-positive" : share >= goal.min ? "text-ink" : "text-negative") : "text-ink";
          return (
            <li key={stage.key} className="rounded-md border border-line bg-surface px-3 py-2.5">
              <a href={`#${stage.key}`} className="block">
                <p className="text-[11px] text-faint">
                  {i + 1}. {stage.label}
                </p>
                <p className={`mt-1 text-[20px] font-medium tabular ${tone}`}>{stage.total}</p>
                <p className="text-[11.5px] tabular text-faint">
                  {i === 0 ? "openers" : share === null ? "–" : `${formatRate(share)} of openers`}
                </p>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-raised" aria-hidden>
                  <div className="h-full bg-accent" style={{ width: `${i === 0 ? (openers ? 100 : 0) : Math.min(100, (share ?? 0) * 100)}%` }} />
                </div>
              </a>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-[11.5px] text-faint">
        Review on Friday. On 24 Jan, stop Instagram DMs if replies are under 3% or nothing is booked.
      </p>
    </section>
  );
}
