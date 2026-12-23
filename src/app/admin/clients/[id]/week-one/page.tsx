import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { requireInternal } from "@/lib/auth/guard";
import { PAYMENTS, dayLabel, keyDays, messagesFor, type Payment } from "@/lib/won/plan";
import { NOTE_FIELDS, weekOneView } from "@/lib/won/won";
import { LoginForm, MoveDates, NextFilming, NoteForm, StepList, type StepRow } from "./week-one";

export const metadata: Metadata = { title: "First week" };

const panel = "rounded-lg border border-line bg-elevated p-5 sm:p-6";

/** One client's first week: every step with its date, and the words to copy. */
export default async function WeekOnePage({ params }: { params: Promise<{ id: string }> }) {
  await requireInternal("admin.clients.manage");
  const { id } = await params;
  const v = await weekOneView(id);
  if (!v) notFound();
  const { week, org, tasks } = v;
  const tz = org.timezone;
  const now = new Date();
  const name = v.founder || org.name;
  const first = name.split(" ")[0];
  const plan = { wonAt: week.wonAt, setupCallAt: week.setupCallAt, sessionAt: week.sessionAt, timeZone: tz };
  const days = keyDays(plan);
  const when = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
  const row = (t: (typeof tasks)[number]): StepRow => ({
    key: t.entityId!,
    title: t.title,
    how: t.description ?? "",
    due: t.dueDate ? when(t.dueDate) : "",
    done: t.status === "done",
    late: t.status !== "done" && t.dueDate !== null && t.dueDate < now,
    messages: messagesFor(t.entityId!, { ...plan, firstName: first, kitAddress: week.kitAddress }),
  });
  const mine = tasks.filter((t) => t.audience === "internal").map(row);
  const theirs = tasks.filter((t) => t.audience === "client").map(row);
  const left = mine.filter((s) => !s.done).length;
  const local = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d).replace(" ", "T");
  const facts = [
    ["How they paid", PAYMENTS[week.payment as Payment]?.label ?? week.payment],
    ["Kit goes to", week.kitAddress],
    ["Phone", week.phoneModel],
    ["Accounts they have", week.accounts],
    ["Also in Slack", week.slackPeople],
    ["A good first month", week.firstWin],
  ].filter((f): f is [string, string] => Boolean(f[1]));
  const invite = org.invitations[0];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={org.name} title="First week" description={`${left ? `${left} ${left === 1 ? "step" : "steps"} left for you.` : "All your steps are done."} Their 7 days end ${dayLabel(days.refund)}. Times are ${first}'s.`} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className={panel}>
          <h2 className="text-[19px] font-semibold text-ink">Yours</h2>
          <StepList orgId={org.id} steps={mine} />
        </section>
        <div className="space-y-6">
          <section className={panel}>
            <h2 className="text-[19px] font-semibold text-ink">Their login</h2>
            <LoginForm orgId={org.id} name={name === org.name ? "" : name} email={week.clientEmail} sent={invite ? { email: invite.email, joined: invite.state === "accepted" } : null} />
          </section>
          <section className={panel}>
            <h2 className="text-[19px] font-semibold text-ink">Theirs</h2>
            <p className="text-[14px] text-muted">Tick one here if they did it another way.</p>
            <StepList orgId={org.id} steps={theirs} />
          </section>
          <section className={panel}>
            <h2 className="text-[19px] font-semibold text-ink">Move the dates</h2>
            <p className="text-[14px] text-muted">Every open step moves too, and so does the refund date.</p>
            <MoveDates key={`${week.setupCallAt.toISOString()}${week.sessionAt.toISOString()}`} orgId={org.id} setupCall={local(week.setupCallAt)} session={local(week.sessionAt)} />
          </section>
          <section className={panel}>
            <h2 className="text-[19px] font-semibold text-ink">Next filming</h2>
            <p className="text-[14px] text-muted">The date on their Home and Film pages. Change it after each session.</p>
            <NextFilming key={org.nextFilmingAt?.toISOString() ?? "none"} orgId={org.id} value={org.nextFilmingAt ? local(org.nextFilmingAt) : ""} />
          </section>
          <section className={panel}>
            <h2 className="text-[19px] font-semibold text-ink">From the call</h2>
            <dl className="mt-1 divide-y divide-line-soft">
              {facts.map(([k, val]) => (
                <div key={k} className="py-2.5 text-[14px]">
                  <dt className="text-faint">{k}</dt>
                  <dd className="whitespace-pre-wrap text-ink">{val}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
      <section id="note" className={panel}>
        <h2 className="text-[19px] font-semibold text-ink">Hand-off note</h2>
        <p className="text-[14px] text-muted">For you in month four, or whoever helps you later. The client never sees it.</p>
        <NoteForm orgId={org.id} fields={NOTE_FIELDS.map(([key, label]) => ({ key, label, value: v.note[key] ?? (key === "win" ? (week.firstWin ?? "") : "") }))} />
      </section>
      <Link href={`/admin/clients/${org.id}`} className="inline-block text-[14px] text-accent underline underline-offset-4">
        Everything else about {org.name}
      </Link>
    </div>
  );
}
