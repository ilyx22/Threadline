import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  Clock,
  FileText,
  Inbox,
  ListChecks,
  MessageSquare,
  Plus,
  ScrollText,
  Target,
  Telescope,
  Users,
} from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { KpiInput } from "./_components/kpi-input";
import { routineToday } from "@/lib/data/owner-kpis";
import { currentBlock, ukTimeNow } from "@/lib/owner/routine";
import { requireInternal } from "@/lib/auth/guard";
import { can } from "@/lib/auth/roles";
import { listClients } from "@/lib/data/admin";
import { cockpit } from "@/lib/data/cockpit";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, SectionHeading } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/feedback";
import { StatCard } from "@/components/ui/data";
import { WEDGE_STATE_META, metaOf } from "@/lib/domain/enums";
import { formatTime, greeting, relativeTime } from "@/lib/utils/dates";
import { kpiValues } from "@/lib/data/owner-kpis";
import { KPIS, MANUAL_KPIS, ukToday, weekResult } from "@/lib/owner/kpis";
import { RoutinePanel } from "./_components/routine-panel";

export const metadata: Metadata = { title: "Today" };

/**
 * The operating cockpit.
 *
 * The founder opens Threadline and this answers one question: what matters now.
 * Everything is a queue of work rather than a chart, ordered by what can still
 * change the commercial outcome today — replies first, then dated commitments,
 * then calls, then the activity the target requires, then delivery.
 *
 * The portfolio view that used to live here is at /admin/clients, which is
 * where managing clients belongs. This page is for deciding what to do next.
 */
export default async function TodayPage() {
  const admin = await requireInternal("admin.view");
  const sees = can(admin.role, "acquisition.view");

  // A role without the acquisition capability sees the delivery side only,
  // rather than an empty version of a page that is not theirs.
  if (!sees) return <DeliveryOnly />;

  const today = ukToday();
  const [view, clients, values] = await Promise.all([cockpit(), listClients(), kpiValues(today)]);
  const kpisBelow = KPIS.filter((k) => ["below", "close"].includes(weekResult(k, today, values).status)).length;
  const { plan, quota } = { plan: view.plan, quota: view.plan.quota };
  const needsAttention = clients.filter((c) => c.alerts.length > 0 || c.health < 70);

  const routine = await routineToday(today);
  const nowKey = currentBlock(routine.rows, ukTimeNow());
  const nowItem = routine.rows.find((r) => r.key === nowKey && !r.done) ?? routine.rows.find((r) => !r.done);
  const routineDone = routine.rows.filter((r) => r.done).length;
  const due = MANUAL_KPIS.filter((k) => values[today]?.[k.key] === undefined);
  const overdue = view.groups.reduce((n, g) => n + g.items.filter((i) => i.overdue).length, 0);
  const unprepared = view.callsToday.filter((c) => !c.prepared).length;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Today"
        title={greeting()}
        description={
          view.actions.length === 0
            ? "Nothing is waiting on you."
            : `${view.actions.length} ${view.actions.length === 1 ? "record needs" : "records need"} you, most urgent first.`
        }
        actions={
          <>
            <ButtonLink href="/admin/prospects?new=1" variant="secondary" icon={Plus}>
              Add prospect
            </ButtonLink>
            <ButtonLink href="/admin/kpis" variant="accent" icon={ListChecks}>
              Enter today&rsquo;s numbers
            </ButtonLink>
          </>
        }
      />

      {/* The day at a glance: four things, each one click from doing it. */}
      <section aria-label="At a glance" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <GlanceTile
          href="#routine"
          label="Now"
          value={nowItem ? nowItem.time.slice(0, 5) : "Done"}
          detail={nowItem ? nowItem.label : `All ${routine.rows.length} routine blocks ticked`}
          meta={`${routineDone}/${routine.rows.length} routine`}
          icon={Clock}
          emphasis
        />
        <GlanceTile
          href="#numbers"
          label="Numbers due"
          value={due.length}
          detail={due.length ? `${due.length} of ${MANUAL_KPIS.length} to log today` : "All logged"}
          meta={kpisBelow > 0 ? `${kpisBelow} below floor this week` : "No KPI below floor"}
          icon={ListChecks}
          tone={kpisBelow > 0 ? "warning" : undefined}
        />
        <GlanceTile
          href="#work"
          label="Overdue"
          value={overdue}
          detail={overdue ? "follow-ups past their date" : "Nothing overdue"}
          meta={`${view.actions.length} records need you`}
          icon={AlertTriangle}
          tone={overdue > 0 ? "negative" : undefined}
        />
        <GlanceTile
          href="/admin/calendar"
          label="Calls today"
          value={view.callsToday.length}
          detail={view.callsToday.length === 0 ? "Nothing booked" : unprepared ? `${unprepared} not prepared` : "All prepared"}
          meta="Open calendar"
          icon={CalendarClock}
          tone={unprepared > 0 ? "warning" : undefined}
        />
      </section>

      <nav aria-label="Today's batches" className="flex flex-wrap gap-2">
        <QuickLink href="/admin/prospects/instagram" icon={Inbox} label="Instagram: to DM today" />
        <QuickLink href="/admin/prospects?state=replied" icon={MessageSquare} label="Replies to handle" />
        <QuickLink href="/admin/applications" icon={Users} label="Applications" />
        <QuickLink href="/admin/sops/instagram-dms-email-replies" icon={FileText} label="DM + email SOP" />
        <QuickLink href="/admin/scripts" icon={ScrollText} label="Call scripts" />
      </nav>

      {view.breaches.length > 0 ? (
        <Notice tone="warning" title={`${view.breaches.length} active ${view.breaches.length === 1 ? "record has" : "records have"} no next action`}>
          Give each a next step and a date:{" "}
          {view.breaches.slice(0, 4).map((b) => b.label).join(", ")}
          {view.breaches.length > 4 ? ` and ${view.breaches.length - 4} more` : ""}.
        </Notice>
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-8">
          <section id="numbers" className="scroll-mt-20">
            <SectionHeading
              title={due.length ? `Numbers due · ${due.length}` : "Numbers logged"}
              description={due.length ? "Log them here or on the KPIs page. Enter saves." : "Everything you log by hand is in for today."}
              action={
                <ButtonLink href="/admin/kpis" variant="ghost" size="sm" iconRight={ArrowRight}>
                  All KPIs
                </ButtonLink>
              }
            />
            {due.length ? (
              <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-elevated">
                {due.map((k) => (
                  <li key={k.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                    <span className="text-[13px] text-ink">{k.label}</span>
                    <KpiInput date={today} kpiKey={k.key} label={k.label} value={null} />
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          {quota ? (
            <section className="rounded-lg border border-line bg-elevated px-4 py-3">
              <p className="text-[13px] text-ink">
                <span className="font-medium">First touches today: {quota.remainingToday}</span>
                <span className="text-muted">
                  {" "}
                  · {quota.perDay ? `${quota.completedToday} of ${quota.perDay} done` : "no pacing yet"} ·{" "}
                  {quota.remaining} left in period · {quota.workdaysRemaining} workdays
                  {plan.target?.label ? ` · ${plan.target.label}` : ""}
                </span>
              </p>
              <p className="mt-1 text-[11.5px] text-faint">
                {plan.measured.ok
                  ? plan.measured.containsAssumption
                    ? "From recorded rates (one still assumed)."
                    : "From recorded rates."
                  : "From planning assumptions until there is enough recorded data."}
              </p>
              {quota.warning ? <p className="mt-1.5 text-[12px] text-warning">{quota.warning}</p> : null}
            </section>
          ) : (
            <Notice
              tone="info"
              title="No acquisition target set"
              action={
                <ButtonLink href="/admin/acquisition" variant="secondary" size="sm" icon={Target}>
                  Set target
                </ButtonLink>
              }
            >
              A target gives you a daily first-touch number.
            </Notice>
          )}

          <h2 id="work" className="scroll-mt-20 border-b border-line pb-2 text-[17px] font-medium tracking-tight text-ink">
            Prospect work
          </h2>
          {view.groups.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No prospect work is due"
              description="Everything is dated for later, or the pipeline is empty."
              action={
                <ButtonLink href="/admin/prospects" variant="secondary">
                  Open prospects
                </ButtonLink>
              }
            />
          ) : (
            view.groups.map((group) => (
              <section key={group.key}>
                <SectionHeading
                  title={`${group.label} · ${group.items.length}`}
                  description={group.reason}
                />
                <div className="overflow-hidden rounded-lg border border-line bg-elevated">
                  <ul className="divide-y divide-line">
                    {group.items.map((row) => (
                      <li key={row.id}>
                        <Link
                          href={row.href}
                          className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-raised/50"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-medium text-ink">{row.title}</p>
                            <p className="mt-0.5 truncate text-[12px] text-muted">{row.detail}</p>
                          </div>
                          {row.dueAt ? (
                            <span
                              className={`shrink-0 text-[11.5px] ${row.overdue ? "text-negative" : "text-faint"}`}
                            >
                              {row.overdue ? "Overdue " : ""}
                              {relativeTime(row.dueAt)}
                            </span>
                          ) : (
                            <span className="shrink-0 text-[11.5px] text-warning">No date</span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            ))
          )}
        </div>

        <aside className="space-y-6">
          <div id="routine" className="scroll-mt-20">
            <RoutinePanel showLink />
          </div>

          {view.callsToday.length > 0 ? (
            <Card accent>
              <CardHeader title="Calls today" />
              <CardBody className="space-y-2">
                {view.callsToday.map((call) => (
                  <Link
                    key={call.id}
                    href={`/admin/prospects/${call.prospectId}`}
                    className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2 transition-colors hover:bg-raised/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-ink">{call.company}</p>
                      <p className="text-[11.5px] text-faint">{formatTime(call.scheduledAt)}</p>
                    </div>
                    <Badge tone={call.prepared ? "positive" : "warning"}>
                      {call.prepared ? "Ready" : "Prep"}
                    </Badge>
                  </Link>
                ))}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Active wedge" />
            <CardBody>
              {view.wedge ? (
                <Link href={`/admin/market/${view.wedge.id}`} className="block space-y-2">
                  <p className="text-[13.5px] text-ink">{view.wedge.label}</p>
                  <div className="flex items-center gap-2">
                    <Badge tone={metaOf(WEDGE_STATE_META, view.wedge.state).tone}>
                      {metaOf(WEDGE_STATE_META, view.wedge.state).label}
                    </Badge>
                    <span className="text-[11.5px] text-faint">
                      {view.wedge.conversations} conversation
                      {view.wedge.conversations === 1 ? "" : "s"}
                    </span>
                  </div>
                  {!view.wedge.frozen ? (
                    <p className="text-[12px] leading-relaxed text-warning">
                      Not frozen yet. Freeze it before scaling outreach.
                    </p>
                  ) : null}
                </Link>
              ) : (
                <div className="space-y-2">
                  <p className="text-[12.5px] leading-relaxed text-muted">
                    No wedge is active. Pick one market to write to.
                  </p>
                  <ButtonLink href="/admin/market" variant="secondary" size="sm" icon={Telescope}>
                    Choose one
                  </ButtonLink>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Delivery"
              action={
                view.delivery.total > 0 ? (
                  <ButtonLink href="/admin/queue" variant="ghost" size="sm">
                    Queue
                  </ButtonLink>
                ) : null
              }
            />
            <CardBody className="space-y-1.5 text-[12.5px]">
              <Row label="Overdue approvals" value={view.delivery.overdueApprovals} />
              <Row label="Blocked production" value={view.delivery.blockedProduction} />
              <Row label="Reports due" value={view.delivery.reportsDue} />
              <Row label="Open issues" value={view.delivery.issues} />
              {needsAttention.length > 0 ? (
                <Link
                  href="/admin/clients"
                  className="mt-2 flex items-center gap-1.5 text-[12px] text-warning hover:underline"
                >
                  <AlertTriangle className="size-3.5" aria-hidden />
                  {needsAttention.length} client{needsAttention.length === 1 ? "" : "s"} need
                  attention
                </Link>
              ) : null}
            </CardBody>
          </Card>

          {view.results.length > 0 ? (
            <Card>
              <CardHeader
                title="Measurement"
                description="Can the results prove anything yet?"
              />
              <CardBody className="space-y-2.5">
                {view.results.slice(0, 5).map((alert, i) => (
                  <Link
                    key={i}
                    href={`/app/${alert.slug}/performance/proof`}
                    className="block rounded-md border border-line px-3 py-2 transition-colors hover:bg-raised/50"
                  >
                    <p className="text-[12.5px] font-medium text-ink">{alert.name}</p>
                    <p
                      className={`mt-0.5 text-[11.5px] leading-relaxed ${
                        alert.severity === "warning" ? "text-warning" : "text-muted"
                      }`}
                    >
                      {alert.message}
                    </p>
                  </Link>
                ))}
              </CardBody>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function GlanceTile({
  href,
  label,
  value,
  detail,
  meta,
  icon: Icon,
  tone,
  emphasis,
}: {
  href: string;
  label: string;
  value: React.ReactNode;
  detail: string;
  meta: string;
  icon: React.ElementType;
  tone?: "warning" | "negative";
  emphasis?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`block rounded-lg border bg-elevated p-4 transition-colors hover:border-line-strong ${emphasis ? "border-accent-line" : "border-line"}`}
    >
      <div className="flex items-center justify-between">
        <p className="text-eyebrow text-faint">{label}</p>
        <Icon className={`size-4 ${emphasis ? "text-accent" : "text-ghost"}`} aria-hidden />
      </div>
      <p
        className={`mt-2 text-[26px] font-medium leading-none tabular ${
          tone === "negative" ? "text-negative" : tone === "warning" ? "text-warning" : emphasis ? "text-accent" : "text-ink"
        }`}
      >
        {value}
      </p>
      <p className="mt-2 line-clamp-2 text-[12.5px] leading-snug text-ink">{detail}</p>
      <p className="mt-1 text-[11.5px] text-faint">{meta}</p>
    </Link>
  );
}

function QuickLink({ href, icon: Icon, label }: { href: string; icon: React.ElementType; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2 rounded-full border border-line bg-elevated px-3 py-1.5 text-[12.5px] text-muted transition-colors hover:border-line-strong hover:text-ink"
    >
      <Icon className="size-3.5 text-faint" aria-hidden />
      {label}
    </Link>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span className={value > 0 ? "tabular text-ink" : "tabular text-faint"}>{value}</span>
    </div>
  );
}

/** What an internal role without the acquisition capability sees. */
async function DeliveryOnly() {
  const clients = await listClients();
  const needsAttention = clients.filter((c) => c.alerts.length > 0 || c.health < 70);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-section">{greeting()}</h1>
        <p className="mt-2 text-[14px] text-muted">Client delivery across the portfolio.</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Clients" value={clients.length} icon={Building2} />
        <StatCard label="Needing attention" value={needsAttention.length} icon={AlertTriangle} />
        <StatCard label="Queue" value={0} icon={Inbox} href="/admin/queue" />
      </section>

      <ButtonLink href="/admin/clients" variant="secondary">
        Open clients
      </ButtonLink>
    </div>
  );
}
