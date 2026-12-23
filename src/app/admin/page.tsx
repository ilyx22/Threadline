import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireInternal } from "@/lib/auth/guard";
import { can } from "@/lib/auth/roles";
import { listClients } from "@/lib/data/admin";
import { todayRows, type TodayRow } from "@/lib/data/workday";
import { cn } from "@/lib/utils/cn";
import { RoutineTick } from "./_components/routine-tick";

export const metadata: Metadata = { title: "Today" };

const TIMES = [
  { key: "all", label: "All day", minutes: null },
  { key: "45", label: "45 minutes", minutes: 45 },
  { key: "15", label: "15 minutes", minutes: 15 },
] as const;

function prettyDay(ymd: string) {
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/** The day as one list, in time order, with one button for what comes next. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ time?: string }> }) {
  const admin = await requireInternal("admin.view");
  if (!can(admin.role, "acquisition.view")) return <DeliveryOnly />;
  const params = await searchParams;
  const time = TIMES.find((t) => t.key === params.time) ?? TIMES[0];
  const { today, rows, next } = await todayRows();
  const shown = time.minutes === null ? rows : rows.filter((r) => !r.finished && r.minutes <= time.minutes);
  const upNext = time.minutes === null ? next : (shown[0] ?? null);
  const targets = rows.filter((r) => r.target !== null);
  const open = targets.filter((r) => !r.finished).length;
  const left = rows.filter((r) => !r.finished).length;
  const title = open > 0 ? `${open} sales ${open === 1 ? "target" : "targets"} left to hit` : left > 0 ? `${left} ${left === 1 ? "thing" : "things"} left today` : "All done for today";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={prettyDay(today)}
        title={title}
        actions={
          upNext ? (
            <ButtonLink href={upNext.href} variant="accent" size="lg" iconRight={ArrowRight}>
              Next: {upNext.title}
            </ButtonLink>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[14px] text-muted">How long have you got?</span>
        {TIMES.map((t) => (
          <Link
            key={t.key}
            href={t.key === "all" ? "/admin" : `/admin?time=${t.key}`}
            aria-current={t.key === time.key ? "true" : undefined}
            className={cn("inline-flex h-10 items-center rounded-full border px-4 text-[14px] font-medium transition-colors", t.key === time.key ? "border-ink bg-ink text-on-ink" : "border-line-strong bg-elevated text-ink hover:border-line-hover")}
          >
            {t.label}
          </Link>
        ))}
        <Link href="/admin/inbox?log=1" className="inline-flex h-10 items-center px-2 text-[14px] font-medium text-accent underline underline-offset-4">
          Someone replied? Log it
        </Link>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-lg border border-line bg-elevated p-6 text-[15px] text-muted">Nothing left that fits in {time.label.toLowerCase()}.</p>
      ) : (
        <ol className="divide-y divide-line-soft rounded-lg border border-line bg-elevated px-4 sm:px-6">
          {shown.map((r) => (
            <Row key={r.key} row={r} date={today} next={r.key === upNext?.key} />
          ))}
        </ol>
      )}
    </div>
  );
}

function Row({ row, date, next }: { row: TodayRow; date: string; next: boolean }) {
  const pct = row.target ? Math.min(100, Math.round(((row.done ?? 0) / row.target) * 100)) : row.finished ? 100 : 0;
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5">
      <span className="w-[92px] shrink-0 text-[14px] tabular text-faint">{row.time}</span>
      <span className="min-w-[180px] flex-1">
        <span className={cn("block text-[15.5px] font-semibold", row.finished ? "text-muted" : "text-ink")}>{row.title}</span>
        {row.detail ? <span className={cn("block text-[13.5px]", row.key === "inbox" ? "font-medium text-negative" : "text-faint")}>{row.detail}</span> : null}
      </span>
      {row.target !== null ? (
        <span className="flex items-center gap-3">
          <span className="hidden h-2 w-28 overflow-hidden rounded-full bg-raised sm:block" aria-hidden>
            <span className={cn("block h-full rounded-full", pct >= 100 ? "bg-positive" : "bg-accent")} style={{ width: `${pct}%` }} />
          </span>
          <span className="text-[14px] font-semibold tabular text-ink sm:w-20">
            {row.done} of {row.target}
          </span>
        </span>
      ) : null}
      <span className="ml-auto flex items-center gap-2">
        {row.tickKey ? <RoutineTick date={date} tickKey={row.tickKey} label={row.title} done={row.finished} /> : row.finished ? <Check className="size-4 text-positive" aria-label="Done" /> : null}
        <ButtonLink href={row.href} variant={next ? "accent" : "outline"} className="min-w-[92px]">
          {row.finished ? "Open" : "Start"}
        </ButtonLink>
      </span>
    </li>
  );
}

/** What an internal role without the acquisition capability sees. */
async function DeliveryOnly() {
  const clients = await listClients();
  const needing = clients.filter((c) => c.alerts.length > 0 || c.health < 70).length;
  return (
    <div className="space-y-6">
      <PageHeader title="Clients today" description={`${clients.length} ${clients.length === 1 ? "client" : "clients"}, ${needing} needing attention.`} />
      <ButtonLink href="/admin/clients">Open clients</ButtonLink>
    </div>
  );
}
