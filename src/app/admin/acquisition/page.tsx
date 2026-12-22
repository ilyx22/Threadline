import type { Metadata } from "next";
import { requireInternal } from "@/lib/auth/guard";
import {
  acquisitionPlan,
  channelBreakdown,
  currentWeekStart,
  latestReviews,
  weekCounts,
} from "@/lib/data/acquisition";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader, SectionHeading } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/feedback";
import { StatCard } from "@/components/ui/data";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { audienceToCallRatio, DEMAND_SOURCE_LABELS, funnelSteps } from "@/lib/domain/funnel";
import { formatDate, toDateInput } from "@/lib/utils/dates";
import { percent } from "@/lib/utils/format";
import { ReviewForm, TargetButton } from "./acquisition-client";
import { PageHeader } from "@/components/admin/page-header";
import { acquisitionOverview } from "@/lib/data/acquisition-overview";
import { ChannelWeek, NumbersYouNeed } from "./overview";

export const metadata: Metadata = { title: "Acquisition" };

/**
 * Reverse-engineered acquisition.
 *
 *   required first touches = target wins / (booking x show x qualified x close)
 *
 * Not a side calculator. It is the control mechanism that turns "did I work
 * hard today" into a number, and it refuses to produce one when the recorded
 * data cannot support it — which, early on, is the correct answer rather than a
 * gap to be filled with something plausible.
 */
export default async function AcquisitionPage() {
  await requireInternal("acquisition.view");

  const weekStart = currentWeekStart();
  const [plan, channels, reviews, thisWeek, overview] = await Promise.all([
    acquisitionPlan(),
    channelBreakdown({ start: new Date(Date.now() - 90 * 86_400_000), end: new Date() }),
    latestReviews(),
    weekCounts(weekStart),
    acquisitionOverview(),
  ]);

  const projection = plan.measured.ok ? plan.measured : plan.assumed;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Acquisition"
        title="What it takes"
        description="Your goal, the numbers it needs, and this week by channel."
        actions={<TargetButton
          target={
            plan.target
              ? {
                  ...plan.target,
                  periodStart: plan.target.periodStart.toISOString(),
                  periodEnd: plan.target.periodEnd.toISOString(),
                  audienceAsOf: plan.target.audienceAsOf?.toISOString() ?? null,
                }
              : null
          }
        />}
      />

      <NumbersYouNeed overview={overview} />

      <ChannelWeek overview={overview} />

      <details className="group rounded-[18px] border border-line bg-elevated shadow-sm">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <span className="font-serif text-[22px] text-ink">Details</span>
          <span className="text-[12.5px] text-faint">Target maths, conversion table, demand sources, weekly review</span>
        </summary>
        <div className="space-y-8 border-t border-line px-5 py-6">

      {!plan.target ? (
        <Notice tone="info" title="No target set">
          Set one to get a daily first-touch number.
        </Notice>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Target"
              value={`${plan.target.targetWins} wins`}
              sublabel={`by ${formatDate(plan.target.periodEnd)}`}
            />
            <StatCard
              label="First touches required"
              value={projection?.ok ? projection.requiredFirstTouches : "—"}
              sublabel={
                plan.measured.ok
                  ? "from measured rates"
                  : plan.assumed?.ok
                    ? "from assumptions"
                    : "not projectable"
              }
              emphasis
            />
            <StatCard
              label="Sent so far"
              value={plan.counts.firstTouches}
              sublabel={plan.quota ? `${plan.quota.remaining} remaining` : ""}
            />
            <StatCard
              label="Per workday"
              value={plan.quota?.perDay ?? "—"}
              sublabel={plan.quota ? `${plan.quota.workdaysRemaining} days left` : ""}
            />
          </section>

          {plan.quota?.warning ? (
            <Notice tone="warning" title="Pace check">
              {plan.quota.warning}
            </Notice>
          ) : null}

          {/* Measured beside assumed, never instead of. While the sample is
              small, one win or one no-show moves the measured figure enough to
              rewrite the plan, and seeing both is what stops that happening. */}
          <section className="grid gap-4 lg:grid-cols-2">
            <RatesCard
              title="From what actually happened"
              description="Counted from prospect and call records."
              projection={plan.measured}
            />
            <RatesCard
              title="From the planning assumptions"
              description="Used until there is enough real data."
              projection={plan.assumed}
            />
          </section>
        </>
      )}

      <section>
        <SectionHeading
          title="The funnel"
          description="Counted from records. Thin steps are marked."
        />
        <div className="overflow-hidden rounded-lg border border-line bg-elevated">
          <Table>
            <THead>
              <TR>
                <TH>Conversion</TH>
                <TH className="text-right">From</TH>
                <TH className="text-right">To</TH>
                <TH className="text-right">Rate</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {plan.steps.map((step) => (
                <TR key={step.key}>
                  <TD>
                    <span className="text-[12.5px] text-ink">{step.label}</span>
                    {plan.weakest?.key === step.key ? (
                      <Badge tone="warning" className="ml-2">
                        Lowest
                      </Badge>
                    ) : null}
                  </TD>
                  <TD className="text-right tabular text-muted">{step.from}</TD>
                  <TD className="text-right tabular text-muted">{step.to}</TD>
                  <TD className="text-right tabular text-ink">
                    {step.rate === null ? "—" : percent(step.rate * 100, 1)}
                  </TD>
                  <TD>
                    {step.thin ? (
                      <span className="text-[11.5px] text-faint">too few to judge</span>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Effort and demand source"
            description="Effort, and where each win came from."
          />
          <CardBody className="space-y-2 text-[12.5px]">
            <div className="flex justify-between"><span className="text-muted">Targeted (added to the list)</span><span className="tabular text-ink">{plan.counts.targeted ?? 0}</span></div>
            <div className="flex justify-between"><span className="text-muted">Touches recorded (first and follow-up)</span><span className="tabular text-ink">{plan.counts.touches ?? 0}</span></div>
            <div className="flex justify-between"><span className="text-muted">Touches per contacted prospect</span><span className="tabular text-ink">{plan.counts.firstTouches > 0 ? ((plan.counts.touches ?? 0) / plan.counts.firstTouches).toFixed(1) : "—"}</span></div>
            <div className="border-t border-line pt-2">
              {(["content_sourced", "content_assisted", "outbound", "referral", "inbound_other", "unknown"] as const).map((k) => (
                <div key={k} className="flex justify-between">
                  <span className="text-muted">Wins: {DEMAND_SOURCE_LABELS[k]}</span>
                  <span className="tabular text-ink">{plan.counts.wonBySource?.[k] ?? 0}</span>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Audience to calls"
            description="Compare with your own earlier periods only."
          />
          <CardBody className="space-y-2 text-[12.5px]">
            {(() => {
              const r = audienceToCallRatio(plan.target?.audienceSize, plan.counts.booked);
              return (
                <>
                  <p className="text-[20px] tabular text-ink">{r.ratio === null ? "—" : `${Math.round(r.ratio).toLocaleString("en-GB")} : 1`}</p>
                  <p className="text-muted">{r.reading}</p>
                  {plan.target?.audienceAsOf ? (
                    <p className="text-faint">Audience recorded {formatDate(plan.target.audienceAsOf)}.</p>
                  ) : null}
                </>
              );
            })()}
          </CardBody>
        </Card>
      </section>

      {channels.length > 0 ? (
        <section>
          <SectionHeading
            title="By channel"
            description="Prospect records, last 90 days."
          />
          <div className="grid gap-4 md:grid-cols-2">
            {channels.map((row) => (
              <Card key={row.channel}>
                <CardHeader
                  title={row.channel}
                  description={`${row.counts.firstTouches} first touches · ${row.counts.booked} booked · ${row.counts.won} won`}
                />
                <CardBody className="space-y-1.5">
                  {row.steps.map((step) => (
                    <div key={step.key} className="flex items-center justify-between text-[12px]">
                      <span className="text-muted">{step.label}</span>
                      <span className={step.thin ? "tabular text-faint" : "tabular text-ink"}>
                        {step.rate === null ? "—" : percent(step.rate * 100, 1)}
                      </span>
                    </div>
                  ))}
                </CardBody>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <Card>
          <CardHeader
            title="Weekly control loop"
            description="Find the broken step, change one thing, note what you expect."
          />
          <CardBody>
            <ReviewForm
              weekStart={toDateInput(weekStart)}
              counts={JSON.stringify(thisWeek)}
              steps={funnelSteps(thisWeek).map((s) => ({ key: s.key, label: s.label }))}
              suggested={plan.weakest?.key ?? null}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Previous weeks" />
          <CardBody>
            {reviews.length === 0 ? (
              <EmptyState
                compact
                title="No reviews yet"
                description="Write the first one now; it is your baseline."
              />
            ) : (
              <ul className="space-y-3">
                {reviews.map((review) => (
                  <li key={review.id} className="rounded-md border border-line px-3 py-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[12.5px] font-medium text-ink">
                        {formatDate(review.weekStart)}
                      </p>
                      {review.brokenStep ? (
                        <Badge tone="warning">{review.brokenStep}</Badge>
                      ) : null}
                    </div>
                    {review.variableChanged ? (
                      <p className="mt-1 text-[12px] leading-relaxed text-muted">
                        Changed: {review.variableChanged}
                      </p>
                    ) : null}
                    {review.learning ? (
                      <p className="mt-1 text-[12px] leading-relaxed text-faint">
                        {review.learning}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </section>
        </div>
      </details>
    </div>
  );
}

function RatesCard({
  title,
  description,
  projection,
}: {
  title: string;
  description: string;
  projection: Awaited<ReturnType<typeof acquisitionPlan>>["measured"] | null;
}) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody className="space-y-3">
        {!projection ? (
          <p className="text-[12.5px] text-muted">No target set.</p>
        ) : (
          <>
            {!projection.ok ? (
              <p className="rounded-md border border-line bg-raised/40 px-3 py-2 text-[12.5px] leading-relaxed text-muted">
                {projection.reason}
              </p>
            ) : (
              <p className="text-[13px] text-ink">
                {projection.requiredFirstTouches.toLocaleString("en-GB")} first touches, at a
                compound conversion of {percent(projection.conversion * 100, 2)}.
              </p>
            )}

            <ul className="space-y-1.5">
              {projection.rates.map((rate) => (
                <li key={rate.key} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12.5px] text-ink">
                      {rate.label}
                      {!rate.measured ? (
                        <span className="ml-1.5 text-[11px] text-warning">assumed</span>
                      ) : null}
                    </p>
                    <p className="text-[11.5px] leading-relaxed text-faint">{rate.basis}</p>
                  </div>
                  <span className="shrink-0 tabular text-[12.5px] text-ink">
                    {rate.value === null ? "—" : percent(rate.value * 100, 1)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}
