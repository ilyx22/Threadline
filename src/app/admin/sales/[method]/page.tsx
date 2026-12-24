import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireInternal } from "@/lib/auth/guard";
import { typedKeys } from "@/lib/data/owner-kpis";
import { callTries, methodWorkday, nextUp, openRequests } from "@/lib/data/workday";
import { prisma } from "@/lib/db/client";
import { inboxThread } from "@/lib/inbox";
import { proposeCallSlots } from "@/lib/inbox/availability";
import { REPLY_HOURS } from "@/lib/inbox/config";
import { SETUP } from "@/lib/owner/setup";
import { zoneOf } from "@/lib/owner/us-time";
import { AnswerPanel, WaitingClock } from "../../inbox/inbox-client";
import { openerOfDay } from "@/lib/owner/ig-batch";
import { kpiDef, weekResult } from "@/lib/owner/kpis";
import { STEPS, methodBySlug } from "@/lib/owner/outreach";
import { CALL_REPLIER, GUIDES } from "@/lib/owner/outreach-copy";
import { doneToday } from "@/lib/owner/outreach-log";
import { METHOD_SOPS, fileSop } from "@/lib/sops/files";
import { formatTime } from "@/lib/utils/dates";
import { KpiInput } from "../../_components/kpi-input";
import { ImportIgBatchButton } from "../../prospects/ig-import";
import { ImportDream100Button } from "./dream-page";
import { CallDesk } from "./call-desk";
import { AddPeople, OpenRequests, SetupCard } from "./parts";
import { Workspace } from "./workspace";

export async function generateMetadata({ params }: { params: Promise<{ method: string }> }): Promise<Metadata> {
  return { title: methodBySlug((await params).method)?.label ?? "Sales" };
}

const SHORT: Record<string, string> = { ig_replies: "replies", ig_positive: "said yes", ig_booked: "booked", loom_replies: "replies", li_replies: "replies", pickups: "picked up", call_bookings: "booked", email_replies: "replies", li_accepted: "accepted", li_dms: "messaged", call_convos: "good talks" };

/** Your booking page. The setting wins, so it can change without a release. */
const BOOKING = process.env.NEXT_PUBLIC_BOOKING_URL?.trim() || "https://calendly.com/ilyas-threadlinehq/diagnosis-call";

/** Two times to offer, in someone's own time zone. */
function slotText(zone: string, label: string): string {
  return proposeCallSlots(new Date(), 2)
    .map((s) => `${new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(s.start)} at ${new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(s.start)}`)
    .join(" or ") + ` ${label}`;
}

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
  const waitingHere = day.waiting.filter((w) => (m.key === "email" ? w.channel === "email" : m.key === "linkedin" ? w.channel === "linkedin_dm" : m.key === "instagram" ? w.channel === "instagram_dm" : m.key === "calls" ? w.channel === "phone" : false));
  const setup = SETUP[m.key];
  const ticked = setup ? new Set((await prisma.setupTick.findMany({ where: { key: { in: setup.map((s) => s.key) } }, select: { key: true } })).map((t) => t.key)) : null;
  const requests = m.key === "linkedin" ? await openRequests() : [];
  const tries = m.key === "calls" ? await callTries(current.people.map((p) => p.id)) : {};
  const slots = m.key === "calls" ? { ET: slotText("America/New_York", "Eastern"), ...Object.fromEntries([...new Set(current.people.flatMap((p) => p.usState ?? []))].map((s) => [s, slotText(zoneOf(s) ?? "America/New_York", "your time")])) } : { ET: slotText("America/New_York", "Eastern") };
  const answering = m.key === "email" ? await Promise.all(waitingHere.slice(0, 3).map(async (w) => ({ w, thread: await inboxThread(w.id), phone: w.prospectId ? (await prisma.prospect.findUnique({ where: { id: w.prospectId }, select: { phone: true } }))?.phone : null }))) : [];

  const doneRows = done.map((d) => ({ id: d.id, name: d.name, outcome: STEPS[d.step as keyof typeof STEPS]?.outcomes.find((o) => o.key === d.outcome)?.label ?? d.outcome.replace(/_/g, " "), time: formatTime(d.at) }));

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

      {m.key !== "email" && waitingHere.length ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-elevated p-4 sm:p-5">
          <p className="text-[15px] text-ink">
            <span className="font-semibold">{waitingHere.length === 1 ? `${waitingHere[0].name} is waiting on you` : `${waitingHere.length} people are waiting on you`}</span>
            {waitingHere[0].since ? <span className="ml-3"><WaitingClock since={waitingHere[0].since.toISOString()} hours={REPLY_HOURS} /></span> : null}
          </p>
          <ButtonLink href={`/admin/inbox?lead=${waitingHere[0].id}`} variant="accent" size="lg">Answer {waitingHere.length === 1 ? "them" : "the first"}</ButtonLink>
        </section>
      ) : null}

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
        <section className="space-y-4 rounded-lg border border-line bg-elevated p-5 sm:p-6">
          <div>
            <h2 className="text-[17px] font-semibold text-ink">{waitingHere.length ? `${waitingHere.length} ${waitingHere.length === 1 ? "reply" : "replies"} to answer` : "No replies to answer"}</h2>
            <p className="mt-1 max-w-2xl text-[14px] text-muted">Smartlead sends the emails. Your job is answering within 15 minutes. If they have a number, ring them first.</p>
          </div>
          {answering.map(({ w, thread, phone }) =>
            thread ? (
              <article key={w.id} className="space-y-3 border-t border-line-soft pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-[16px] font-semibold text-ink">
                    {w.name}
                    {w.company && w.company !== w.name ? <span className="font-normal text-faint">, {w.company}</span> : null}
                  </h3>
                  <span className="flex items-center gap-3">
                    {phone ? <a href={`tel:${phone}`} className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-[15px] font-medium text-on-accent">Ring them</a> : null}
                    {w.since ? <WaitingClock since={w.since.toISOString()} hours={REPLY_HOURS} big /> : <span className="text-[13.5px] text-faint">follow-up due</span>}
                  </span>
                </div>
                <p className="text-[13px] font-semibold text-faint">They said</p>
                <p className="max-w-[62ch] whitespace-pre-wrap text-[15.5px] leading-relaxed text-ink">{w.said || "Nothing written down. Open the conversation to read it."}</p>
                {phone ? <p className="text-[14px] text-muted"><span className="font-semibold text-ink">If you ring:</span> {CALL_REPLIER.replace("{name}", w.name.split(/\s+/)[0])}</p> : null}
                {/* Only the first is open to edit: one answer at a time, most urgent first. */}
                {w.id === waitingHere[0].id ? <AnswerPanel key={`${w.id}:${thread.draft?.id ?? "none"}:${thread.inquiry.answeredAt?.toISOString() ?? ""}`} inquiryId={w.id} stage={thread.inquiry.stage} waiting canManage={canManage} canDraft={thread.inquiry.category === "interested" || thread.inquiry.category === "question"} draft={thread.draft ? { body: thread.draft.body } : null} /> : <Link href={`/admin/inbox?lead=${w.id}`} className="inline-block py-1 text-[14px] text-accent underline underline-offset-4">Answer them</Link>}
              </article>
            ) : null,
          )}
        </section>
      ) : m.key === "calls" ? (
        <CallDesk people={current.people} later={current.later} done={doneRows} tries={tries} slots={slots} booking={BOOKING} canManage={canManage} noNumber={current.noNumber} />
      ) : (
        <Workspace
          key={m.key}
          people={current.people}
          later={current.later}
          done={doneRows}
          method={{ key: m.key, label: m.label }}
          opener={openerOfDay(today)}
          canManage={canManage}
          guide={guide}
          finished={finished}
          who={typeof who === "string" ? who : undefined}
          slots={slots.ET}
        />
      )}

      {m.key === "linkedin" ? <OpenRequests rows={requests} canManage={canManage} /> : null}
      {m.key === "email" && guide ? <GuideCard guide={guide} slots={slots.ET} /> : null}
      {setup && ticked ? <SetupCard items={setup.map((s) => ({ ...s, done: ticked.has(s.key) }))} canManage={canManage} /> : null}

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
          {(m.key === "linkedin" || m.key === "calls") && canManage ? <AddPeople method={m.key} /> : null}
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

function GuideCard({ guide, slots }: { slots: string; guide: NonNullable<(typeof GUIDES)[keyof typeof GUIDES]> }) {
  return (
    <section className="rounded-lg border border-line bg-elevated p-6">
      <h2 className="text-[16px] font-semibold text-ink">{guide.title}</h2>
      <dl className="mt-2 divide-y divide-line-soft">
        {guide.rows.map((r) => (
          <div key={r.when} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2.5 text-[14px]">
            <dt className="w-40 shrink-0 font-medium text-ink">{r.when}</dt>
            <dd className="min-w-[220px] flex-1 text-muted">{r.say.replaceAll("{slots}", slots).replaceAll("{firm}", "their firm")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
