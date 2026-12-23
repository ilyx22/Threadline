import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Notice } from "@/components/ui/feedback";
import { requireInternal } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { inboxList, inboxThread, INBOX_VIEWS, type InboxView } from "@/lib/inbox";
import { REPLY_HOURS, REPLY_TARGET_MINUTES } from "@/lib/inbox/config";
import { slackStatus } from "@/lib/inbox/notify";
import { CHANNEL_NAME, personHistory, usualReplyMinutes, waitingPeople } from "@/lib/inbox/waiting";
import { workday, nextUp } from "@/lib/data/workday";
import { formatDateTime } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { AnswerPanel, LogReply, WaitingClock } from "./inbox-client";

export const metadata: Metadata = { title: "Inbox" };
export const dynamic = "force-dynamic";

const VIEW_LABEL: Record<InboxView, string> = { open: "Waiting on you", snoozed: "Later", booked: "Booked", closed: "Closed", all: "Everyone" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Everyone waiting on the owner, from every channel, most urgent first. */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ view?: string; lead?: string; log?: string; who?: string }> }) {
  const admin = await requireInternal("acquisition.view");
  const params = await searchParams;
  const view = (INBOX_VIEWS as readonly string[]).includes(params.view ?? "") ? (params.view as InboxView) : "open";
  const canManage = admin.can("acquisition.manage");
  const internal = await prisma.organization.findFirst({ where: { kind: "internal" }, select: { id: true } });
  if (!internal) return <Notice tone="warning" title="The inbox isn't ready">There is no internal Threadline workspace to hold replies.</Notice>;

  const [waiting, usual] = await Promise.all([waitingPeople(), usualReplyMinutes()]);
  const others = view === "open" ? [] : await inboxList({ view });
  const list = view === "open" ? waiting.map((w) => ({ id: w.id, name: w.name, company: w.company, channelName: w.channelName, since: w.since })) : others.map((o) => ({ id: o.id, name: o.name, company: o.company, channelName: CHANNEL_NAME[o.channel] ?? o.channel, since: null }));
  const selectedId = params.lead ?? list[0]?.id ?? null;
  const [thread, history] = selectedId ? await Promise.all([inboxThread(selectedId), personHistory(selectedId)]) : [null, []];
  const selected = waiting.find((w) => w.id === thread?.inquiry.id) ?? null;
  const said = selected?.said ?? [...(thread?.inquiry.messages ?? [])].reverse().find((m) => m.direction === "in" && m.body)?.body ?? null;
  const waitingNow = waiting.filter((w) => w.since).length;
  const next = nextUp({ waiting: [], methods: (await workday()).methods });
  const slack = slackStatus();
  const who = params.who ? await prisma.prospect.findUnique({ where: { id: params.who }, select: { id: true, company: true, contactName: true, channel: true } }) : null;
  const hours = `${DAYS[REPLY_HOURS.days[0]]} to ${DAYS[REPLY_HOURS.days.at(-1)!]}, ${REPLY_HOURS.startHour}:00 to ${REPLY_HOURS.endHour}:00 ${REPLY_HOURS.timeZone === "America/New_York" ? "Eastern" : REPLY_HOURS.timeZone}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inbox"
        description="Everyone waiting on you, from every channel, most urgent first."
        actions={
          <dl className="flex flex-wrap gap-x-7 gap-y-3">
            {[
              { v: String(waitingNow), k: "waiting now" },
              { v: usual ? `${usual.minutes} min` : "None yet", k: "your usual reply time" },
              { v: `${REPLY_TARGET_MINUTES} min`, k: "the target" },
            ].map((s) => (
              <div key={s.k} className="flex flex-col-reverse">
                <dt className="text-[13px] text-faint">{s.k}</dt>
                <dd className="text-[24px] font-semibold leading-tight tabular text-ink">{s.v}</dd>
              </div>
            ))}
          </dl>
        }
      />

      {canManage ? <LogReply key={who?.id ?? "none"} startOpen={params.log === "1"} preset={who ? { id: who.id, name: who.contactName || who.company, firm: who.contactName ? who.company : "", channel: who.channel ?? "" } : null} /> : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
        <section aria-label="People" className="rounded-lg border border-line bg-elevated p-4">
          <h2 className="px-2 pb-1.5 text-[16px] font-semibold text-ink">{VIEW_LABEL[view]}</h2>
          {list.length === 0 ? (
            <div className="px-2 py-3 text-[14px] text-muted">
              {view === "open" ? "Nobody is waiting on you." : "Nobody here."}
              {view === "open" && next ? (
                <Link href={next.href} className="mt-2 block text-accent underline underline-offset-4">
                  Next: {next.label}
                </Link>
              ) : null}
            </div>
          ) : (
            <ul className="max-h-[272px] overflow-y-auto lg:max-h-[580px]">
              {list.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/admin/inbox?${view === "open" ? "" : `view=${view}&`}lead=${p.id}`}
                    aria-current={p.id === selectedId ? "true" : undefined}
                    className={cn("block min-h-[58px] rounded-md px-2.5 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-accent", p.id === selectedId ? "bg-accent-soft" : "hover:bg-hover")}
                  >
                    <span className="block truncate text-[14.5px] font-medium text-ink">{p.name}</span>
                    <span className="block text-[13px] text-faint">
                      {p.channelName}, {p.since ? <WaitingClock since={p.since.toISOString()} hours={REPLY_HOURS} /> : view === "open" ? "follow-up due" : (p.company ?? "no company")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <nav aria-label="Show" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-line-soft px-2.5 pt-3 text-[13px]">
            {INBOX_VIEWS.map((v) => (
              <Link key={v} href={v === "open" ? "/admin/inbox" : `/admin/inbox?view=${v}`} aria-current={v === view ? "page" : undefined} className={v === view ? "font-medium text-ink" : "text-accent hover:underline"}>
                {VIEW_LABEL[v]}
              </Link>
            ))}
          </nav>
        </section>

        <section aria-label="Selected person" className="space-y-5 rounded-lg border border-line bg-elevated p-5 sm:p-6">
          {!thread ? (
            <p className="text-[14.5px] text-muted">When someone replies, what they said and a suggested answer show up here.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[21px] font-semibold leading-tight text-ink">{thread.inquiry.name}</h2>
                  <p className="text-[14px] text-faint">{[thread.inquiry.company !== thread.inquiry.name ? thread.inquiry.company : null, CHANNEL_NAME[thread.inquiry.channel] ?? thread.inquiry.channel].filter(Boolean).join(", ")}</p>
                </div>
                <div className="flex items-center gap-3 text-[13.5px]">
                  {selected?.since ? <WaitingClock since={selected.since.toISOString()} hours={REPLY_HOURS} big /> : null}
                  {thread.inquiry.link && /^https?:/.test(thread.inquiry.link) ? (
                    <a href={thread.inquiry.link} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">
                      Their profile
                    </a>
                  ) : null}
                  {thread.inquiry.prospectId ? (
                    <Link href={`/admin/prospects/${thread.inquiry.prospectId}`} className="text-accent underline underline-offset-4">
                      Full record
                    </Link>
                  ) : null}
                </div>
              </div>
              <div>
                <p className="text-[13px] font-semibold text-faint">They said</p>
                <p className="mt-1 max-w-[62ch] whitespace-pre-wrap text-[15.5px] leading-relaxed text-ink">{said || "Nothing written down. Open the conversation to read it."}</p>
              </div>
              <AnswerPanel
                key={`${thread.inquiry.id}:${thread.draft?.id ?? "none"}:${thread.inquiry.answeredAt?.toISOString() ?? ""}`}
                inquiryId={thread.inquiry.id}
                stage={thread.inquiry.stage}
                waiting={Boolean(selected)}
                canManage={canManage}
                canDraft={thread.inquiry.category === "interested" || thread.inquiry.category === "question"}
                draft={thread.draft ? { body: thread.draft.body } : null}
              />
              <div className="border-t border-line-soft pt-4">
                <h3 className="text-[15px] font-semibold text-ink">Everything so far</h3>
                <ol className="mt-1 divide-y divide-line-soft">
                  {history.map((h, i) => (
                    <li key={i} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2.5 text-[14px]">
                      <span className="w-36 shrink-0 tabular text-faint">{formatDateTime(h.at)}</span>
                      <span className="min-w-[200px] flex-1 whitespace-pre-wrap text-muted">{h.text}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </section>
      </div>

      <p className="text-[13px] text-faint">
        The clock runs {hours}.{" "}
        {slack === "connected" ? "Slack reminds you at 0, 5 and 15 minutes." : slack === "bad_url" ? "Slack reminders are off: the webhook address isn't a Slack one." : "Slack reminders: not connected."}
      </p>
    </div>
  );
}
