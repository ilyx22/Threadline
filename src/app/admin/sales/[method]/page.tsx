import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireInternal } from "@/lib/auth/guard";
import { typedKeys } from "@/lib/data/owner-kpis";
import { methodWorkday, nextUp } from "@/lib/data/workday";
import { openerOfDay } from "@/lib/owner/ig-batch";
import { kpiDef, weekResult } from "@/lib/owner/kpis";
import { STEPS, methodBySlug } from "@/lib/owner/outreach";
import { GUIDES } from "@/lib/owner/outreach-copy";
import { doneToday } from "@/lib/owner/outreach-log";
import { METHOD_SOPS, fileSop } from "@/lib/sops/files";
import { formatTime } from "@/lib/utils/dates";
import { KpiInput } from "../../_components/kpi-input";
import { ImportIgBatchButton } from "../../prospects/ig-import";
import { ImportDream100Button } from "./dream-page";
import { Workspace } from "./workspace";

export async function generateMetadata({ params }: { params: Promise<{ method: string }> }): Promise<Metadata> {
  return { title: methodBySlug((await params).method)?.label ?? "Sales" };
}

const SHORT: Record<string, string> = { ig_replies: "replies", ig_positive: "said yes", ig_booked: "booked", loom_replies: "replies", li_replies: "replies", pickups: "picked up", call_bookings: "booked", email_replies: "replies" };

/** One sales method: who to contact, what to say, tick them off, move on. */
export default async function MethodPage({ params, searchParams }: { params: Promise<{ method: string }>; searchParams: Promise<{ who?: string | string[] }> }) {
  const admin = await requireInternal("acquisition.view");
  const m = methodBySlug((await params).method);
  if (!m) notFound();
  const { who } = await searchParams;
  const day = await methodWorkday(m.key);
  const { current, today, values } = day;
  const [done, typed] = await Promise.all([doneToday(m.key, today), typedKeys(today)]);
  const next = nextUp(day, m.key);
  const canManage = admin.can("acquisition.manage");
  const guide = GUIDES[m.key];
  const sops = (METHOD_SOPS[m.key] ?? []).flatMap((k) => fileSop(k) ?? []);
  const finished = current.target !== null && current.left === 0;
  const emailWaiting = day.waiting.filter((w) => w.channel === "email");

  const stats = [
    { value: current.target === null ? String(current.done) : `${current.done} of ${current.target}`, label: `${m.unit} today` },
    ...m.also.map((k) => ({ value: String(weekResult(kpiDef(k)!, today, values).total), label: `${SHORT[k] ?? kpiDef(k)!.label.toLowerCase()} this week` })),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={m.label}
        description={current.startsOn ? `Starts ${current.startsOn}. You can get the list ready now.` : undefined}
        actions={
          <dl className="flex flex-wrap gap-x-7 gap-y-3">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse">
                <dt className="text-[13px] text-faint">{s.label}</dt>
                <dd className="text-[24px] font-semibold leading-tight tabular text-ink">{s.value}</dd>
              </div>
            ))}
          </dl>
        }
      />

      {finished ? (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-positive-soft p-6">
          <div>
            <h2 className="text-[20px] font-semibold text-ink">{m.label}: done for today</h2>
            <p className="text-[14px] text-muted">Follow-ups show up here on the day they are due.</p>
          </div>
          <ButtonLink href={next?.href ?? "/admin"} variant="primary" size="lg" iconRight={ArrowRight}>
            {next ? `Next: ${next.label}` : "Back to today"}
          </ButtonLink>
        </section>
      ) : null}

      {m.key === "email" ? (
        <section className="rounded-lg border border-line bg-elevated p-6">
          <h2 className="text-[17px] font-semibold text-ink">{emailWaiting.length ? `${emailWaiting.length} ${emailWaiting.length === 1 ? "reply" : "replies"} to answer` : "No replies to answer"}</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-muted">Emails send from Smartlead on their own. The only work here is answering people who reply.</p>
          {emailWaiting.length ? (
            <ButtonLink href={`/admin/inbox?lead=${emailWaiting[0].id}`} variant="accent" className="mt-4">
              Answer them
            </ButtonLink>
          ) : null}
        </section>
      ) : (
        <Workspace
          key={m.key}
          people={current.people}
          later={current.later}
          done={done.map((d) => ({ id: d.id, name: d.name, outcome: STEPS[d.step as keyof typeof STEPS]?.outcomes.find((o) => o.key === d.outcome)?.label ?? d.outcome.replace(/_/g, " "), time: formatTime(d.at) }))}
          method={{ key: m.key, label: m.label }}
          opener={openerOfDay(today)}
          canManage={canManage}
          guide={guide}
          finished={finished}
          who={typeof who === "string" ? who : undefined}
        />
      )}

      {m.key === "email" && guide ? <GuideCard guide={guide} /> : null}

      {sops.length ? (
        <section className="rounded-lg border border-line bg-elevated p-5">
          <h2 className="text-[16px] font-semibold text-ink">Guides</h2>
          <ul className="mt-2 divide-y divide-line-soft">
            {sops.map((s) => (
              <li key={s.key}>
                <Link href={`/admin/sops/${s.key}`} className="group flex min-h-[56px] flex-col justify-center py-2.5 focus-visible:outline-2 focus-visible:outline-accent">
                  <span className="text-[14.5px] font-medium text-accent underline-offset-4 group-hover:underline">{s.title.replace(/^[^:]+: /, "").replace(/^./, (c) => c.toUpperCase())}</span>
                  <span className="text-[13.5px] text-muted">{s.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-wrap items-end justify-between gap-5 rounded-lg border border-line bg-elevated p-5">
        <div className="space-y-2">
          <h2 className="text-[14.5px] font-medium text-ink">{m.key === "calls" ? "Used a dialler? Type today's total" : `Did some outside the app? Type today's total ${m.unit}`}</h2>
          {canManage ? <KpiInput date={today} kpiKey={m.send} label={kpiDef(m.send)!.label} value={values[today]?.[m.send] ?? null} counted={done.length ? done.length : null} typed={typed.has(m.send)} /> : null}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
          {m.key === "instagram" && canManage ? <ImportIgBatchButton /> : null}
          {m.key === "dream100" && canManage ? <ImportDream100Button /> : null}
          <Link href="/admin/prospects" className="text-accent underline underline-offset-4">
            All prospects
          </Link>
        </div>
      </section>
    </div>
  );
}

function GuideCard({ guide }: { guide: NonNullable<(typeof GUIDES)[keyof typeof GUIDES]> }) {
  return (
    <section className="rounded-lg border border-line bg-elevated p-6">
      <h2 className="text-[16px] font-semibold text-ink">{guide.title}</h2>
      <dl className="mt-2 divide-y divide-line-soft">
        {guide.rows.map((r) => (
          <div key={r.when} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2.5 text-[14px]">
            <dt className="w-40 shrink-0 font-medium text-ink">{r.when}</dt>
            <dd className="min-w-[220px] flex-1 text-muted">{r.say}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
