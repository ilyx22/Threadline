import type { Metadata } from "next";
import { ChevronLeft, ChevronRight, RefreshCcw } from "lucide-react";
import { requireInternal } from "@/lib/auth/guard";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { kpiValues } from "@/lib/data/owner-kpis";
import {
  KPIS,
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

  const groups = [...new Set(KPIS.map((k) => k.group))].map((g) => ({
    name: g,
    kpis: KPIS.filter((k) => k.group === g),
  }));

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-eyebrow text-faint">KPIs</p>
          <h1 className="text-section mt-1">{date === today ? "Today's numbers" : prettyDate(date)}</h1>
          <p className="mt-2 text-[14px] text-muted">
            {entered} of {KPIS.length} entered
            {date === today ? ` · ${prettyDate(date)}` : ""}
            {date < OUTREACH_START ? " · outreach floors start Mon 4 Jan" : ""}
          </p>
        </div>
        <nav className="flex items-center gap-2" aria-label="Choose day">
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
        </nav>
      </header>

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
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.name} aria-labelledby={`g-${group.name}`}>
              <h2 id={`g-${group.name}`} className="text-eyebrow mb-3 text-faint">
                {group.name}
              </h2>
              <div className="grid gap-3 xl:grid-cols-2">
                {group.kpis.map((def) => (
                  <KpiSection key={def.key} def={def} date={date} values={values} flagged={flagged.includes(def)} />
                ))}
              </div>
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
}: {
  def: KpiDef;
  date: string;
  values: Values;
  flagged: boolean;
}) {
  const value = values[date]?.[def.key] ?? null;
  const week = weekResult(def, date, values);
  const status = STATUS[week.status];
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
      floor === null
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
    weekLine =
      week.rate === null
        ? `${week.total} · no ${base.label} yet`
        : `${week.total} from ${week.base} ${base.label} = ${formatRate(week.rate)}`;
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
        <Badge tone={status.tone}>{status.label}</Badge>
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

