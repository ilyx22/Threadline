"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Phone, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { tickOffAction, undoTickAction } from "@/lib/actions/outreach";
import type { Person } from "@/lib/data/workday";
import { STEPS } from "@/lib/owner/outreach";
import { CALL_ANGLES, CALL_OBJECTIONS, CALL_SCRIPT } from "@/lib/owner/outreach-copy";
import { allowedByLaw, theirTime } from "@/lib/owner/us-time";
import { cn } from "@/lib/utils/cn";

type Done = { id: string; name: string; outcome: string; time: string };
const OUTCOMES = STEPS.call.outcomes;
const WHEN: Record<Person["callable"], string | null> = {
  now: null,
  early: "Too early to call them",
  late: "Too late to call them today",
  weekend: "It's the weekend there",
  unknown: "Their state is missing, so check the time there first",
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * The cold call desk. The Call button hands the number to whatever dialler this
 * computer uses; the timer, script and results live here. One press on a result
 * counts the call and brings up the next person.
 */
export function CallDesk({ people, later, done, tries, slots, booking, canManage, noNumber }: { people: Person[]; later: number; done: Done[]; tries: Record<string, string[]>; slots: Record<string, string>; booking: string; canManage: boolean; noNumber: number }) {
  const router = useRouter();
  // The person on screen stays until a result is saved. The list behind them is
  // re-sorted whenever the page refreshes, which can happen in the middle of a call.
  const [held, setHeld] = React.useState<Person | null>(people[0] ?? null);
  const [just, setJust] = React.useState<string | null>(null);
  const tag = (p: Person) => `${p.id}:${p.count}`;
  const waiting = people.filter((p) => tag(p) !== just);
  const person = (held && (people.find((p) => tag(p) === tag(held)) ?? held)) ?? waiting[0] ?? null;
  React.useEffect(() => {
    if (!held && person) setHeld(person);
  }, [held, person]);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)]">
      <section aria-label="People" className="rounded-lg border border-line bg-elevated p-4">
        <h2 className="px-2 pb-1.5 text-[16px] font-semibold text-ink">Call these next</h2>
        {people.length === 0 ? <p className="px-2 py-3 text-[14px] text-muted">{done.length ? "Nobody left for today." : "Nobody is on your call list yet. Add a list below."}</p> : null}
        <ul className="max-h-[272px] overflow-y-auto lg:max-h-[640px]">
          {people.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setHeld(p)} aria-pressed={p.id === person?.id} className={cn("flex min-h-[58px] w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent", p.id === person?.id ? "bg-accent-soft" : "hover:bg-hover")}>
                <span className="min-w-0">
                  <span className="block truncate text-[14.5px] font-medium text-ink">{p.name}</span>
                  <span className="block truncate text-[13px] text-faint">{p.callAt ? `Asked for ${p.callAt} UK` : `${p.firm}${p.count ? `, try ${p.count + 1}` : ""}`}</span>
                </span>
                <span className={cn("shrink-0 text-[13px] tabular", p.callable === "now" ? "text-positive" : "text-faint")}>{p.theirTime ?? "no state"}</span>
              </button>
            </li>
          ))}
        </ul>
        {later > 0 ? <p className="px-2.5 pt-2 text-[13px] text-faint">{later} more on the list for later.</p> : null}
        {noNumber > 0 ? <p className="px-2.5 pt-2 text-[13px] text-faint">{noNumber} {noNumber === 1 ? "person needs" : "people need"} a working number.</p> : null}
        {done.length ? (
          <details className="mt-2 border-t border-line-soft px-2.5 pt-3">
            <summary className="cursor-pointer text-[13px] text-muted">{done.length} called today</summary>
            <ul className="mt-1 max-h-56 overflow-y-auto">
              {done.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-1 text-[13px] text-faint">
                  <span className="min-w-0 truncate">{d.name}: {d.outcome.toLowerCase()}, {d.time}</span>
                  {canManage ? <button type="button" onClick={() => void undo(d.id).then(() => router.refresh())} className="shrink-0 rounded px-1.5 py-1 text-accent hover:underline">Undo</button> : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      <section aria-label="This call" className="rounded-lg border border-line bg-elevated p-5 sm:p-6">
        {person ? <Call key={`${person.id}:${person.count}`} person={person} tries={tries[person.id] ?? []} slots={slots[person.usState ?? ""] ?? slots.ET} booking={booking} canManage={canManage} onDone={() => (setJust(tag(person)), setHeld(null))} onGone={() => setHeld(null)} /> : <p className="text-[14.5px] text-muted">The next person to ring shows here, with the script.</p>}
      </section>
    </div>
  );
}

async function undo(eventId: string) {
  try {
    const r = await undoTickAction(eventId);
    if (r.ok) toast.success(r.message ?? "Undone.");
    else toast.error(r.error);
  } catch {
    toast.error("That did not reach the server. Nothing was changed.");
  }
}

function Call({ person, tries, slots, booking, canManage, onDone, onGone }: { person: Person; tries: string[]; slots: string; booking: string; canManage: boolean; onDone: () => void; /** Changed in another tab: let the list move on. */ onGone: () => void }) {
  const router = useRouter();
  const [started, setStarted] = React.useState<number | null>(null);
  const [ended, setEnded] = React.useState<number | null>(null);
  const [now, setNow] = React.useState(0);
  const [angle, setAngle] = React.useState<string | null>(null);
  const [note, setNote] = React.useState("");
  const [asking, setAsking] = React.useState(false);
  const [when, setWhen] = React.useState("");
  const [pending, start] = React.useTransition();
  const sent = React.useRef(false);

  React.useEffect(() => {
    if (!started || ended) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [started, ended]);
  const seconds = started ? Math.max(0, Math.floor(((ended ?? now) - started) / 1000)) : 0;
  const askedAt = when && !Number.isNaN(new Date(when).getTime()) ? new Date(when) : null;
  const badTime = askedAt !== null && !allowedByLaw(askedAt, person.usState);
  const blocked = person.callable === "early" || person.callable === "late" || person.callable === "weekend";

  const save = React.useCallback(
    (outcome: string) => {
      if (sent.current || !canManage) return;
      const o = OUTCOMES.find((x) => x.key === outcome)!;
      const at = o.asksWhen ? new Date(when) : null;
      if (o.asksWhen && (!when || Number.isNaN(at!.getTime()))) return setAsking(true);
      sent.current = true;
      start(async () => {
        const f = new FormData();
        for (const [k, v] of Object.entries({ id: person.id, step: "call", count: String(person.count), outcome, ...(note.trim() ? { note } : {}), ...(angle ? { angle } : {}), ...(started ? { seconds: String(Math.floor(((ended ?? Date.now()) - started) / 1000)) } : {}), ...(at ? { when: at.toISOString() } : {}) })) f.set(k, v);
        try {
          const r = await tickOffAction(null, f);
          if (!r.ok) {
            sent.current = false;
            toast.error(r.error);
            if (/already ticked off|no longer exists/.test(r.error)) onGone();
          } else {
            const id = r.data.eventId;
            toast({ title: `${person.name}: ${o.label.toLowerCase()}`, variant: "info", duration: 8000, action: { label: "Undo", onClick: () => void undo(id).then(() => router.refresh()) } });
            onDone();
          }
          router.refresh();
        } catch {
          sent.current = false;
          toast.error("That did not reach the server. Nothing was saved, so try again.");
        }
      });
    },
    [angle, canManage, ended, note, onDone, onGone, person, router, started, when],
  );

  // Number keys, so a no-answer takes one press. Only once they've been rung, and never while typing.
  React.useEffect(() => {
    if (!started) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector("[role=dialog]")) return;
      const o = OUTCOMES[Number(e.key) - 1];
      if (o && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        save(o.key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, started]);

  const fill = (s: string) => s.replaceAll("{name}", person.name.trim().split(/\s+/)[0]).replaceAll("{firm}", person.firm).replaceAll("{slots}", slots);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[21px] font-semibold leading-tight text-ink">{person.name}</h2>
          <p className="text-[14px] text-faint">{[person.firm, person.usState ? `${person.usState}, ${person.theirTime} there` : null].filter(Boolean).join(". ")}</p>
          {person.note ? <p className="mt-1 text-[14px] text-muted">{person.note}</p> : null}
          {tries.length ? <p className="mt-1 text-[13px] text-faint">Tried before at {tries.slice(-4).join(", ")} their time. Try a different hour.</p> : null}
        </div>
        <Link href={`/admin/prospects/${person.id}`} className="text-[13.5px] text-accent underline underline-offset-4">Full record</Link>
      </div>

      {person.waitUntil ? <p className="rounded-md bg-warning-soft px-3 py-2 text-[14px] text-ink">They asked for {person.callAt} UK. Ring them then.</p> : null}
      {WHEN[person.callable] ? <p className="rounded-md bg-warning-soft px-3 py-2 text-[14px] text-ink">{WHEN[person.callable]}.</p> : null}
      {person.stricter ? <p className="rounded-md bg-warning-soft px-3 py-2 text-[14px] text-ink">This state may have stricter calling rules. Check them before you ring.</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        {person.phone && !blocked ? (
          <a href={`tel:${person.phone}`} onClick={() => (setStarted(Date.now()), setEnded(null))} className="inline-flex h-12 items-center gap-2 rounded-full bg-accent px-6 text-[16px] font-medium text-on-accent hover:bg-accent-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <Phone className="size-4" aria-hidden /> Call {person.phoneLabel}
          </a>
        ) : null}
        {started && !ended ? <Button size="lg" variant="outline" icon={Square} onClick={() => setEnded(Date.now())}>Hung up</Button> : null}
        {started ? <span role="timer" className={cn("text-[20px] font-semibold tabular", seconds >= 420 ? "text-negative" : "text-ink")}>{mmss(seconds)}{seconds >= 420 && !ended ? <span className="ml-2 text-[13px] font-medium">Over 7 minutes, wrap up</span> : null}</span> : null}
        {person.phoneLabel ? <CopyButton value={person.phone!} label="Copy number" /> : null}
      </div>

      {canManage ? (
        <div className="space-y-3">
          <h3 className="text-[15px] font-semibold text-ink">What happened?</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {OUTCOMES.map((o, i) => (
              <Button key={o.key} size="lg" disabled={pending} variant={o.key === "booked" ? "accent" : "outline"} onClick={() => (o.asksWhen ? setAsking(!asking) : save(o.key))} aria-expanded={o.asksWhen ? asking : undefined} className="justify-between px-4 text-[14px]">
                <span className="truncate">{o.label}</span>
                <kbd aria-hidden className="text-[12px] opacity-60">{i + 1}</kbd>
              </Button>
            ))}
          </div>
          {asking ? (
            <div className="flex flex-wrap items-end gap-2 rounded-md bg-surface p-3">
              <label className="text-[13.5px] font-medium text-ink">
                When? UK time
                <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1" />
              </label>
              <Button size="lg" variant="accent" disabled={pending || !when || badTime} onClick={() => save("callback")}>Save the time</Button>
              {askedAt ? <p className={cn("w-full text-[13.5px]", badTime ? "font-medium text-negative" : "text-muted")}>{badTime ? "That's before 8am or after 9pm for them. Pick another time." : person.usState ? `That is ${theirTime(askedAt, person.usState)} for them.` : ""}</p> : null}
            </div>
          ) : null}
          <label className="block text-[13.5px] font-medium text-ink">
            Notes (optional)
            <Textarea rows={1} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1" />
          </label>
          <p className="text-[13px] text-faint">Once you&rsquo;ve pressed Call, the number keys work too. Each press counts the call and brings up the next person.</p>
        </div>
      ) : null}

      <ol className="divide-y divide-line-soft rounded-[14px] bg-surface px-4 sm:px-5">
        {CALL_SCRIPT.map((s) => (
          <li key={s.key} className="py-3.5">
            <h3 className="text-[13px] font-semibold text-faint">{s.title}</h3>
            {s.say.map((l) => <p key={l} className="mt-1 max-w-[62ch] text-[16px] leading-relaxed text-ink">{fill(l)}</p>)}
            <p className="mt-1 text-[13px] text-muted">{s.tip}</p>
            {s.key === "hook" ? (
              <div role="group" aria-label="Which one they picked" className="mt-2 flex flex-wrap gap-2">
                {CALL_ANGLES.map((a) => (
                  <button key={a.key} type="button" aria-pressed={angle === a.key} onClick={() => setAngle(angle === a.key ? null : a.key)} className={cn("h-11 rounded-full border px-4 text-[14px]", angle === a.key ? "border-accent bg-accent-soft font-medium text-ink" : "border-line-strong text-ink hover:bg-hover")}>{a.label}</button>
                ))}
              </div>
            ) : null}
            {s.key === "book" ? <a href={booking} target="_blank" rel="noreferrer" className="mt-2 inline-block py-1 text-[14px] text-accent underline underline-offset-4">Open your booking page</a> : null}
          </li>
        ))}
      </ol>

      <div className="border-t border-line-soft pt-4">
        <h3 className="text-[15px] font-semibold text-ink">{CALL_OBJECTIONS.title}</h3>
        <dl className="mt-1 divide-y divide-line-soft">
          {CALL_OBJECTIONS.rows.map((r) => (
            <div key={r.when} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2.5 text-[14.5px]">
              <dt className="w-40 shrink-0 font-medium text-ink">{r.when}</dt>
              <dd className="min-w-[220px] flex-1 text-muted">{fill(r.say)}</dd>
            </div>
          ))}
        </dl>
        <Link href={CALL_OBJECTIONS.href!} className="mt-2 inline-block text-[13.5px] text-accent underline underline-offset-4">{CALL_OBJECTIONS.hrefLabel}</Link>
      </div>
    </div>
  );
}
