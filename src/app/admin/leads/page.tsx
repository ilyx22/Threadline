import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireInternal } from "@/lib/auth/guard";
import { can } from "@/lib/auth/roles";
import { leadBoard, leadInbox, leadRecord, type BoardPerson } from "@/lib/leads/applications";
import { formatDate, formatDateTime } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { LeadButtons, MarkSeen, ReviewCall } from "./lead-buttons";

export const metadata: Metadata = { title: "Leads" };

const FIT = { good: { label: "Good fit", className: "bg-positive-soft text-positive" }, not_yet: { label: "Not a fit yet", className: "bg-warning-soft text-warning" } } as const;

/** Who applied, and everyone you are talking to. */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const admin = await requireInternal("admin.applications");
  const canWin = can(admin.role, "admin.clients.manage");
  const { lead: leadId } = await searchParams;
  const [inbox, board, record] = await Promise.all([leadInbox(), leadBoard(), leadId ? leadRecord(leadId) : null]);
  // Same rule as the count in the menu. A bad fit we already answered isn't "new".
  const fresh = inbox.filter((l) => l.isNew);
  const rest = inbox.filter((l) => !l.isNew);

  return (
    <div className="space-y-6">
      <PageHeader title="Leads" />
      <section className="rounded-lg border border-line bg-elevated p-5 sm:p-6">
        <h2 className="text-[19px] font-semibold text-ink">{fresh.length ? `${fresh.length} new` : "No new applications"}</h2>
        <p className="text-[14px] text-muted">People who filled in the form.</p>
        <LeadList leads={fresh} openId={leadId} />
        {rest.length ? (
          <>
            <h3 className="mt-5 text-[14px] font-semibold text-muted">Already opened or answered ({rest.length})</h3>
            <LeadList leads={rest} openId={leadId} />
          </>
        ) : null}
      </section>

      {record ? <Record record={record} canWin={canWin} /> : null}

      <section className="rounded-lg border border-line bg-elevated p-5 sm:p-6">
        <h2 className="text-[19px] font-semibold text-ink">Everyone you&rsquo;re talking to</h2>
        <p className="text-[14px] text-muted">People land here when they reply, on any channel.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Column title="Replied" count={board.counts.replied} people={board.replied} />
          <Column title="Call booked" count={board.counts.booked} people={board.booked} canWin={canWin} />
          <Column title="Deciding" count={board.counts.deciding} people={board.deciding} canWin={canWin} />
          <Column title="Keep warm" count={board.counts.warm} people={board.warm} empty="Nobody set aside for later." />
        </div>
      </section>
    </div>
  );
}

function LeadList({ leads, openId }: { leads: Awaited<ReturnType<typeof leadInbox>>; openId?: string }) {
  if (!leads.length) return null;
  return (
    <ul className="mt-2 divide-y divide-line-soft">
      {leads.map((l) => (
        <li key={l.id}>
          <Link href={`/admin/leads?lead=${l.id}`} scroll={false} aria-current={l.id === openId ? "true" : undefined} className={cn("-mx-2 flex min-h-[60px] flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md px-2 py-3 transition-colors", l.id === openId ? "bg-accent-soft" : "hover:bg-hover")}>
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[15px] text-ink", l.unread ? "font-semibold" : "font-medium")}>
                {l.name}
                {l.company !== l.name ? `, ${l.company}` : ""}
              </span>
              <span className="block text-[13.5px] text-faint">{l.info || "Only their contact details so far"}</span>
            </span>
            <span className="text-[13px] text-faint">{formatDate(l.createdAt, "short")}</span>
            <FitPill fit={l.fit} askAgain={l.askAgain} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function FitPill({ fit, askAgain }: { fit: "good" | "not_yet" | null; askAgain?: boolean }) {
  if (askAgain) return <span className="rounded-full bg-accent-soft px-3 py-1 text-[13px] font-medium text-accent">Ask again now</span>;
  if (!fit) return <span className="rounded-full bg-raised px-3 py-1 text-[13px] font-medium text-ink">Read and decide</span>;
  return <span className={cn("rounded-full px-3 py-1 text-[13px] font-medium", FIT[fit].className)}>{FIT[fit].label}</span>;
}

function Record({ record, canWin }: { record: NonNullable<Awaited<ReturnType<typeof leadRecord>>>; canWin: boolean }) {
  const { app: a, history } = record;
  const asked = (v: string | null) => (v && v !== "Not asked" ? v : null);
  const askAgain = a.fit === "not_yet" && a.recheckAt !== null && a.recheckAt <= new Date();
  const answers = [
    ["What they sell", asked(a.whatYouSell)],
    ["Revenue", asked(a.revenueRange) ? `${a.revenueRange}${a.source === "tally" ? " a month" : ""}` : null],
    ["Marketing spend", a.marketingSpend],
    ["Wants to start", a.startWhen ?? asked(a.urgency)],
    ["Followers", a.followers],
    ["Biggest problem", asked(a.biggestBottleneck)],
    ["Success looks like", asked(a.successLooksLike)],
    ["Anything else", a.extra],
  ].filter((r): r is [string, string] => Boolean(r[1]));
  const email = a.emailState === "unsubscribed" ? "Unsubscribed. Don't email them." : a.emailState === "ok" ? "Saved for future emails. They can unsubscribe at any time." : null;
  const next = a.orgId ? "They are a client now." : a.outcome ? "Closed." : askAgain ? "It's been 90 days. Ask if they're over $30K a month now." : a.fit === "not_yet" ? `Nothing for you to do. We ask again on ${a.recheckAt ? formatDate(a.recheckAt) : "a later date"}.` : a.status === "call_booked" ? "Prepare for the call." : a.fit === "good" ? "They qualify but haven't booked. Call them, or send the booking link." : "Read their answers and decide if they fit.";
  return (
    <section aria-label={`${a.name}'s record`} className="space-y-5 rounded-lg border-2 border-accent bg-elevated p-5 sm:p-6">
      {a.status === "new" ? <MarkSeen id={a.id} /> : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[21px] font-semibold leading-tight text-ink">{a.company !== a.name ? `${a.name}, ${a.company}` : a.name}</h2>
          <p className="break-words text-[14px] text-faint">{[a.email, a.phone, a.website].filter(Boolean).join(", ")}</p>
          {email ? <p className={cn("text-[14px]", a.emailState === "unsubscribed" ? "font-medium text-negative" : "text-muted")}>{email}</p> : null}
        </div>
        <FitPill fit={a.fit as "good" | "not_yet" | null} askAgain={askAgain} />
      </div>
      <div className="rounded-[14px] bg-surface p-4">
        <p className="text-[13px] font-semibold text-faint">What&rsquo;s next</p>
        <p className="mt-0.5 text-[15.5px] text-ink">{next}</p>
        {canWin && a.orgId ? (
          <ButtonLink href={`/admin/leads/won?application=${a.id}`} variant="outline" className="mt-3">
            Open their first week
          </ButtonLink>
        ) : canWin && !a.outcome && a.status === "call_booked" ? (
          <ButtonLink href={`/admin/leads/won?application=${a.id}`} variant="accent" size="lg" className="mt-3">
            They said yes
          </ButtonLink>
        ) : null}
        {a.status === "call_booked" || a.prospectId ? <ReviewCall id={a.id} /> : null}
        <LeadButtons id={a.id} fit={a.fit} status={a.status} closed={Boolean(a.outcome || a.orgId)} askAgain={askAgain} emailState={a.emailState} roadmapEmailed={a.roadmapHow === "email"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="text-[15px] font-semibold text-ink">What&rsquo;s happened</h3>
          <ol className="mt-1 divide-y divide-line-soft">
            {history.map((h, i) => (
              <li key={i} className="flex flex-wrap gap-x-4 py-2.5 text-[14px]">
                <span className="w-32 shrink-0 tabular text-faint">{formatDateTime(h.at)}</span>
                <span className="min-w-[180px] flex-1 text-muted">{h.text}</span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3 className="text-[15px] font-semibold text-ink">What they told us</h3>
          {answers.length ? (
            <dl className="mt-1 divide-y divide-line-soft">
              {answers.map(([k, v]) => (
                <div key={k} className="flex flex-wrap gap-x-4 py-2.5 text-[14px]">
                  <dt className="w-32 shrink-0 text-faint">{k}</dt>
                  <dd className="min-w-[180px] flex-1 whitespace-pre-wrap text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-1 text-[14px] text-muted">Only their contact details. They stopped after the first page of the form.</p>
          )}
        </div>
      </div>
      <Link href={`/admin/applications?open=${a.id}`} className="inline-block text-[13.5px] text-accent underline underline-offset-4">
        More options for this application
      </Link>
    </section>
  );
}

function Column({ title, count, people, canWin, empty = "Nobody right now." }: { title: string; count: number; people: BoardPerson[]; canWin?: boolean; empty?: string }) {
  return (
    <div className="rounded-[14px] bg-surface p-3.5">
      <h3 className="flex justify-between px-0.5 text-[14.5px] font-semibold text-ink">
        <span>{title}</span>
        <span className="tabular">{count}</span>
      </h3>
      {people.length ? (
        <ul className="mt-2 space-y-2">
          {people.map((p) => (
            <li key={p.key}>
              <Link href={p.href} className="block rounded-md bg-elevated p-3 transition-colors hover:bg-hover">
                <span className="block text-[14.5px] font-medium text-ink">{p.name}</span>
                <span className="block text-[13px] text-faint">{p.from}</span>
                <span className={cn("block pt-0.5 text-[13px]", p.late ? "font-medium text-negative" : "text-muted")}>{p.next}</span>
              </Link>
              {canWin ? (
                <Link href={`/admin/leads/won?${p.key.startsWith("a") ? "application" : "prospect"}=${p.key.slice(1)}`} aria-label={`${p.name} said yes`} className="mt-1 inline-block px-3 py-1 text-[13.5px] font-medium text-accent hover:underline">
                  They said yes
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 px-0.5 text-[13.5px] text-faint">{empty}</p>
      )}
      {count > people.length ? <p className="mt-2 px-0.5 text-[13px] text-faint">and {count - people.length} more</p> : null}
    </div>
  );
}
