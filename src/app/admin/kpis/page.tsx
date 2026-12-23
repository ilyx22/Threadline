import type { Metadata } from "next";
import type * as React from "react";
import { ChevronLeft, ChevronRight, RefreshCcw } from "lucide-react";
import { requireInternal } from "@/lib/auth/guard";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/feedback";
import { PageHeader } from "@/components/admin/page-header";
import { autoKpiValues, connectedAutoKpis, kpiValues, typedKeys } from "@/lib/data/owner-kpis";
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
import { cn } from "@/lib/utils/cn";
import { KpiInput } from "../_components/kpi-input";
import { ExpandAll, KpiGroup } from "../_components/kpi-group";
import { acquisitionOverview, clientsPerMonth, fixFirst } from "@/lib/data/acquisition-overview";
import { kpiNeed, needTone, type Need } from "@/lib/owner/plan";
import { KpiBars } from "../_components/kpi-bars";
import { RoutinePanel } from "../_components/routine-panel";

export const metadata: Metadata = { title: "Numbers" };

const STATUS: Record<WeekStatus, { label: string; tone: "positive" | "warning" | "negative" | "outline" | "neutral" }> = {
  on_floor: { label: "On floor", tone: "positive" },
  close: { label: "Close to floor", tone: "warning" },
  below: { label: "Below floor", tone: "negative" },
  no_data: { label: "No numbers yet", tone: "neutral" },
  no_floor: { label: "No floor yet", tone: "outline" },
};

/** Each channel group sits on its own pastel tile (tokens in admin-theme.css). */
const CHANNEL: Record<string, string> = {
  Instagram: "instagram",
  LinkedIn: "linkedin",
  "Dream 100": "dream100",
  "Cold calls": "calls",
  "Sales calls": "sales",
  Content: "content",
  "Cold email": "email",
};
function channelStyle(group: string): React.CSSProperties {
  const ch = CHANNEL[group] ?? "linkedin";
  return { backgroundColor: `var(--ch-${ch})`, color: `var(--ch-${ch}-ink)` };
}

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

  const [values, goal, typed, countedAll] = await Promise.all([kpiValues(date), clientsPerMonth(), typedKeys(date), autoKpiValues(date, date)]);
  const fix = fixFirst(await acquisitionOverview());
  const counted = countedAll[date] ?? {};
  const flagged = KPIS.filter((k) => belowTwoWeeksRunning(k, date, values));
  const isFriday = weekdayOf(date) === 5;
  const entered = KPIS.filter((k) => values[date]?.[k.key] !== undefined).length;

  const connected = connectedAutoKpis();
  const groupsOf = (list: KpiDef[]) =>
    [...new Set(list.map((k) => k.group))].map((g) => ({ name: g, kpis: list.filter((k) => k.group === g) }));
  const sections = [
    { id: "manual", title: "Your outreach", hint: "Counted as you tick people off. Type a number only for what the app can't see; a typed number wins.", groups: groupsOf(MANUAL_KPIS) },
    { id: "auto", title: "From other tools", hint: "Fill themselves once each tool is connected. Until then, type them in.", groups: groupsOf(AUTO_KPIS) },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Numbers"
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

      <section aria-labelledby="fix-h" className={cn("flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-elevated p-5 sm:p-6", fix.state === "fix" ? "border-2 border-accent" : "border-line")}>
        <div className="min-w-0 max-w-2xl">
          <h2 id="fix-h" className="text-[14px] font-semibold text-faint">
            Fix this first
          </h2>
          <p className="text-[20px] font-semibold leading-tight text-ink">{fix.title}</p>
          <p className="mt-1 text-[14.5px] text-muted">{fix.detail}</p>
        </div>
        {fix.href ? (
          <ButtonLink href={fix.href} variant="accent" size="lg">
            Fix it
          </ButtonLink>
        ) : null}
      </section>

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
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-2">
                <div>
                  <h2 id={`s-${section.id}`} className="font-serif text-[26px] leading-none text-ink">
                    {section.title}
                  </h2>
                  <p className="mt-1 text-[12.5px] text-faint">{section.hint}</p>
                </div>
                {section.id === "manual" ? <ExpandAll /> : null}
              </div>
              {section.groups.map((group) => {
                const g = groupSummary(group.name, group.kpis, date, values, goal);
                return (
                  <KpiGroup
                    key={group.name}
                    id={CHANNEL[group.name] ?? group.name}
                    title={group.name}
                    summary={g.summary}
                    summaryTone={g.tone}
                    defaultOpen={g.due}
                    style={channelStyle(group.name)}
                  >
                    {group.kpis.map((def) => (
                      <KpiSection
                        key={def.key}
                        def={def}
                        date={date}
                        values={values}
                        goal={goal}
                        flagged={flagged.includes(def)}
                        connected={connected.has(def.key)}
                        counted={counted[def.key] ?? null}
                        typed={typed.has(def.key)}
                      />
                    ))}
                  </KpiGroup>
                );
              })}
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
  goal,
  flagged,
  connected,
  counted,
  typed,
}: {
  def: KpiDef;
  date: string;
  values: Values;
  goal: number;
  flagged: boolean;
  connected: boolean;
  counted: number | null;
  typed: boolean;
}) {
  const value = values[date]?.[def.key] ?? null;
  const week = weekResult(def, date, values);
  const need = kpiNeed(def, date, values, goal);
  const status =
    def.kind === "count" && def.noFloor ? { label: "Tracked", tone: "outline" as const } : STATUS[week.status];
  const last7 = Array.from({ length: 7 }, (_, i) => addDaysYmd(date, i - 6)).map((ymd) => ({
    ymd,
    value: values[ymd]?.[def.key] ?? null,
    floor: dailyFloor(def, ymd),
  }));

  // Small print: the locked floors and targets, and the week so far.
  let floorLine: string;
  let weekLine: string;
  if (def.kind === "count") {
    const floor = dailyFloor(def, date);
    const target = dailyTarget(def, date);
    floorLine = def.noFloor
      ? "Tracked for the Instagram funnel"
      : floor === null
        ? def.note ?? "No floor today"
        : `Floor ${floor.toLocaleString("en-GB")}${target && target !== floor ? ` · target ${target.toLocaleString("en-GB")}` : ""}${def.note ? ` · ${def.note}` : ""}`;
    weekLine =
      week.floorWeek === null
        ? `${week.total.toLocaleString("en-GB")} this week`
        : `${week.total.toLocaleString("en-GB")} this week vs floor ${(week.floorToDate ?? 0).toLocaleString("en-GB")} so far`;
  } else {
    const base = kpiDef(def.of)!;
    floorLine = `Floor ${def.floorLabel}${def.targetLabel ? ` · target ${def.targetLabel}` : ""}`;
    weekLine = week.base
      ? `${week.total} from ${week.base} ${base.label} this week = ${formatRate(week.total / week.base)}`
      : `${week.total} this week · no ${base.label} yet`;
  }

  return (
    <article
      id={def.key}
      className={`scroll-mt-24 rounded-[18px] border bg-elevated p-4 text-ink shadow-sm sm:p-5 ${flagged ? "border-negative/50" : "border-transparent"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="inline-block rounded-full px-2 py-0.5 text-[11px] font-medium" style={channelStyle(def.group)}>
            {def.group}
          </span>
          <h3 className="mt-1.5 text-[20px] font-semibold leading-tight tracking-tight text-ink">{def.label}</h3>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <Badge tone={status.tone}>{status.label}</Badge>
          {def.source.kind === "auto" ? (
            <Badge tone="info">{connected ? `Auto · ${def.source.label}` : `Auto: ${def.source.label}`}</Badge>
          ) : null}
        </div>
      </div>

      <NeedBlock need={need} />

      <div className="mt-4 flex items-end justify-between gap-4">
        <KpiInput date={date} kpiKey={def.key} label={def.label} value={value} counted={counted} typed={typed} />
        <KpiBars days={last7} />
      </div>

      <div className="mt-3 space-y-0.5 border-t border-line pt-3 text-[12px] text-faint">
        <p className="tabular">{weekLine}</p>
        <p>{floorLine}</p>
      </div>
    </article>
  );
}

const TONE_BAR = { positive: "bg-positive", warning: "bg-warning", negative: "bg-negative", neutral: "bg-line-strong" } as const;
const TONE_TEXT = { positive: "text-positive", warning: "text-warning", negative: "text-negative", neutral: "text-muted" } as const;

/** "Need 10 today", what is entered against it, and a coloured progress bar. */
function NeedBlock({ need }: { need: Need }) {
  if (need.kind === "starts" || need.kind === "rest" || need.kind === "tracked") {
    const text = need.kind === "starts" ? need.label : need.kind === "rest" ? "No sends today (weekend)" : "Log it when it happens";
    return <p className="mt-3 text-[22px] font-semibold tracking-tight text-muted">{text}</p>;
  }
  const today = need.today;
  const tone = needTone(need.entered, today);
  const weekTone = needTone(need.weekTotal, need.week);
  const pctBar = today ? Math.min(100, ((need.entered ?? 0) / today) * 100) : 0;
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-[26px] font-semibold leading-none tracking-tight tabular text-ink">
          {today !== null ? (
            <>
              Need {today.toLocaleString("en-GB")} <span className="text-[15px] font-medium text-muted">today</span>
            </>
          ) : need.week !== null ? (
            <>
              Need {need.week} <span className="text-[15px] font-medium text-muted">this week</span>
            </>
          ) : (
            <span className="text-[18px] text-muted">{need.kind === "rate" ? `Need ${need.label}` : ""}</span>
          )}
        </p>
        <p className={`text-[17px] font-semibold tabular ${TONE_TEXT[today !== null ? tone : weekTone]}`}>
          {today !== null ? `${need.entered ?? 0} / ${today}` : need.week !== null ? `${need.weekTotal} / ${need.week}` : ""}
        </p>
      </div>
      {today !== null || need.week !== null ? (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-raised" aria-hidden>
          <div
            className={`h-full rounded-full ${TONE_BAR[today !== null ? tone : weekTone]}`}
            style={{ width: `${today !== null ? pctBar : Math.min(100, (need.weekTotal / (need.week || 1)) * 100)}%` }}
          />
        </div>
      ) : null}
      {need.kind === "count" ? (
        <p className="mt-1 text-[12px] text-faint tabular">
          Week: {need.weekTotal.toLocaleString("en-GB")} / {need.week.toLocaleString("en-GB")}
        </p>
      ) : null}
    </div>
  );
}

/** Group header line: the main KPI's entered / needed today, and how the week stands. */
function groupSummary(name: string, kpis: KpiDef[], date: string, values: Values, goal: number) {
  const main = kpis.find((k) => k.kind === "count" && !k.noFloor) ?? kpis[0];
  const need = kpiNeed(main, date, values, goal);
  const week = weekResult(main, date, values);
  const due = kpis.some((k) => {
    const n = kpiNeed(k, date, values, goal);
    return (n.kind === "count" && (n.entered ?? 0) < n.today) || (n.kind === "rate" && n.today !== null && (n.entered ?? 0) < n.today);
  });
  if (need.kind === "count") {
    const st = STATUS[week.status];
    return {
      summary: `${need.entered ?? 0} / ${need.today} today · ${st.label.toLowerCase()}`,
      tone: needTone(need.entered, need.today) === "neutral" ? (week.status === "on_floor" ? "positive" : week.status === "close" ? "warning" : week.status === "below" ? "negative" : "neutral") : needTone(need.entered, need.today),
      due,
    } as const;
  }
  const label = need.kind === "starts" ? need.label : need.kind === "rest" ? "Weekend" : "Nothing due";
  return { summary: label, tone: "neutral" as const, due };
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
    <section aria-labelledby="ig-funnel" className="rounded-[24px] p-4 sm:p-5" style={channelStyle("Instagram")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ig-funnel" className="font-serif text-[24px] leading-none">Instagram DM funnel · this week</h2>
        <p className="text-[12.5px]">Targets: 6% positive, 2% booked (minimums 4% and 1%)</p>
      </div>
      <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {results.map((stage, i) => {
          const share = openers > 0 ? stage.total / openers : null;
          const goal = goals[stage.key];
          const tone =
            goal && share !== null && openers > 0
              ? share >= goal.min
                ? "text-positive"
                : share >= goal.min * 0.8
                  ? "text-warning"
                  : "text-negative"
              : "text-ink";
          return (
            <li key={stage.key} className="rounded-[14px] bg-elevated px-3 py-2.5 shadow-sm">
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
      <p className="mt-3 text-[12px]">
        Review on Friday. On 24 Jan, stop Instagram DMs if replies are under 3% or nothing is booked.
      </p>
    </section>
  );
}
