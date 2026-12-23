"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { disqualifyAction, markBookedAction, redraftAction, snoozeAction } from "@/lib/actions/inbox";
import { findContactedAction, logReplyAction, markAnsweredAction, undoTickAction } from "@/lib/actions/outreach";
import type { ActionResult } from "@/lib/actions/shared";
import { clockLabel, replyClock, type WorkingHours } from "@/lib/inbox/availability";
import { REPLY_ANSWERS, REPLY_ANSWER_LABEL, type ReplyAnswer } from "@/lib/owner/outreach";
import { cn } from "@/lib/utils/cn";

async function undo(eventId: string) {
  const r = await undoTickAction(eventId);
  if (r.ok) toast.success(r.message ?? "Undone.");
  else toast.error(r.error);
}

const failed = () => toast.error("That did not reach the server. Nothing was saved, so try again.");

/** A live countdown. Red once late, and says so when it is paused. */
export function WaitingClock({ since, hours, big }: { since: string; hours: WorkingHours; big?: boolean }) {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  // Rendered on the client only: a server time would never match.
  if (!now) return <span className="tabular">waiting</span>;
  const c = replyClock(new Date(since), now, undefined, hours);
  return <span className={cn("whitespace-nowrap font-medium tabular", c.late ? "text-negative" : "text-ink", big && "rounded-full px-3 py-1 text-[14px]", big && (c.late ? "bg-negative-soft" : "bg-raised"))}>{clockLabel(c)}</span>;
}

/** The suggested answer, and what to do with the person. Nothing here sends anything. */
export function AnswerPanel({ inquiryId, stage, waiting, canManage, canDraft, draft }: { inquiryId: string; stage: string; waiting: boolean; canManage: boolean; canDraft: boolean; draft: { body: string } | null }) {
  const router = useRouter();
  const [body, setBody] = React.useState(draft?.body ?? "");
  const [asking, setAsking] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [pending, start] = React.useTransition();
  const closed = stage === "lost" || stage === "won";

  const run = (fn: () => Promise<ActionResult<unknown>>, onOk?: (data: unknown) => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) return void toast.error(r.error);
        if (onOk) onOk(r.data);
        else toast.success(r.message ?? "Done.");
        router.refresh();
      } catch {
        failed();
      }
    });

  if (closed) return <p className="text-[14px] text-muted">This conversation is closed.</p>;
  return (
    <div className="space-y-3">
      <div className="rounded-[14px] bg-surface p-4">
        <label htmlFor="reply" className="text-[13px] font-semibold text-faint">
          {draft ? "Suggested reply" : "Your reply"}
        </label>
        <Textarea id="reply" value={body} onChange={(e) => setBody(e.target.value)} rows={Math.min(16, Math.max(4, body.split("\n").length + 3))} disabled={!canManage} placeholder="Write what you'll send, or answer them on the channel and press Answered." className="mt-1.5 text-[15.5px] leading-relaxed" />
        {/\d{1,2}:\d{2}(am|pm)? ET/.test(body) ? <p className="mt-1.5 text-[13px] text-faint">Check those times against your calendar before you send it.</p> : null}
      </div>
      {canManage ? (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            {body.trim() ? <CopyButton value={body} label="Copy reply" className="h-11 rounded-full border border-line-strong px-4 text-[14px] font-medium text-ink" /> : null}
            <Button
              size="lg"
              variant="accent"
              loading={pending}
              onClick={() =>
                run(
                  () => markAnsweredAction(inquiryId, body),
                  (d) => toast({ title: "Answered. The clock has stopped.", variant: "info", duration: 8000, action: { label: "Undo", onClick: () => void undo((d as { eventId: string }).eventId).then(() => router.refresh()) } }),
                )
              }
            >
              {waiting ? "Answered" : "Sent another message"}
            </Button>
            {stage !== "call_booked" ? (
              <Button size="lg" variant="outline" disabled={pending} onClick={() => run(() => markBookedAction(inquiryId))}>
                Booked a call
              </Button>
            ) : null}
          </div>
          <p className="text-[13px] text-faint">Nothing is sent from here. Send it yourself, then press Answered.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]">
            {canDraft ? (
              <button type="button" disabled={pending} onClick={() => run(() => redraftAction(inquiryId))} className="py-1.5 text-accent hover:underline">
                Suggest another
              </button>
            ) : null}
            <button type="button" disabled={pending} onClick={() => run(() => snoozeAction(inquiryId, 1))} className="py-1.5 text-accent hover:underline">
              Tomorrow
            </button>
            <button type="button" disabled={pending} onClick={() => run(() => snoozeAction(inquiryId, 7))} className="py-1.5 text-accent hover:underline">
              Next week
            </button>
            <button type="button" disabled={pending} onClick={() => setAsking(!asking)} aria-expanded={asking} className="py-1.5 text-negative hover:underline">
              Not a fit
            </button>
          </div>
          {asking ? (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="why" className="sr-only">
                Why not a fit
              </label>
              <Input id="why" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? (optional)" className="max-w-xs" />
              <Button variant="danger" disabled={pending} onClick={() => run(() => disqualifyAction(inquiryId, reason))}>
                Close them
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

type Found = { id: string; name: string; firm: string; channel: string };

/** One tap to record a reply the app could not see. */
export function LogReply({ startOpen, preset }: { startOpen: boolean; preset: Found | null }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(startOpen);
  const [who, setWho] = React.useState<Found | null>(preset);
  const [query, setQuery] = React.useState("");
  const [found, setFound] = React.useState<Found[] | null>(null);
  const [text, setText] = React.useState("");
  const [result, setResult] = React.useState<{ eventId: string; name: string; message: string; suggested: string | null; answer: ReplyAnswer } | null>(null);
  const [pending, start] = React.useTransition();

  React.useEffect(() => {
    if (!open || who) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const rows = await findContactedAction(query);
        if (live) setFound(rows);
      } catch {
        if (live) setFound([]);
      }
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, who, query]);

  if (!open)
    return (
      <Button variant="outline" size="lg" onClick={() => setOpen(true)}>
        Someone replied? Log it
      </Button>
    );

  const log = (answer: ReplyAnswer) =>
    start(async () => {
      if (!who) return;
      try {
        const r = await logReplyAction({ prospectId: who.id, answer, text: text || undefined });
        if (!r.ok) return void toast.error(r.error);
        setResult({ ...r.data, name: who.name, answer });
        setWho(null);
        setText("");
        setQuery("");
        router.refresh();
      } catch {
        failed();
      }
    });

  return (
    <section aria-label="Log a reply" className="space-y-4 rounded-lg border border-line bg-elevated p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[18px] font-semibold text-ink">Log a reply</h2>
          <p className="text-[14px] text-muted">For replies the app can&rsquo;t see, like a LinkedIn message.</p>
        </div>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>

      {result ? (
        <div role="status" className="rounded-[14px] bg-positive-soft p-4 text-[14.5px] text-ink">
          <p>
            <span className="font-medium">{result.name}:</span> {result.message}{" "}
            <button type="button" onClick={() => void undo(result.eventId).then(() => (setResult(null), router.refresh()))} className="text-accent underline underline-offset-4">
              Undo
            </button>
          </p>
          {result.suggested && (result.answer === "no" || result.answer === "not_now") ? (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-muted">
              Send them: &ldquo;{result.suggested}&rdquo; <CopyButton value={result.suggested} />
            </p>
          ) : null}
        </div>
      ) : null}

      {who ? (
        <>
          <p className="text-[15px] text-ink">
            <span className="font-semibold">{who.name}</span>
            {who.firm ? `, ${who.firm}` : ""}{" "}
            <button type="button" onClick={() => setWho(null)} className="ml-1 text-[13.5px] text-accent underline underline-offset-4">
              Change
            </button>
          </p>
          <div>
            <label htmlFor="log-what" className="block text-[13.5px] font-medium text-ink">
              What they said (paste it, or skip)
            </label>
            <Textarea id="log-what" rows={2} value={text} onChange={(e) => setText(e.target.value)} className="mt-1" />
          </div>
          <div className="flex flex-wrap gap-2.5">
            {REPLY_ANSWERS.map((a) => (
              <Button key={a} size="lg" variant="outline" disabled={pending} onClick={() => log(a)}>
                {REPLY_ANSWER_LABEL[a]}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <div>
          <label htmlFor="log-who" className="block text-[13.5px] font-medium text-ink">
            Who replied?
          </label>
          <Input id="log-who" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, company or @handle" autoComplete="off" className="mt-1 max-w-md" />
          {found === null ? null : found.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted">{query ? "Nobody you've contacted matches that." : "You haven't contacted anyone yet."}</p>
          ) : (
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {found.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setWho(f);
                      setResult(null);
                    }}
                    className="block min-h-11 w-full rounded-md border border-line px-3 py-2 text-left text-[14px] text-ink hover:border-line-hover"
                  >
                    {f.name}
                    <span className="block text-[12.5px] text-faint">{[f.firm, f.channel].filter(Boolean).join(", ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
