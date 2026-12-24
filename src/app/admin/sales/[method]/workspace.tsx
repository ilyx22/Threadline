"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Undo2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { CopyButton } from "@/components/ui/copy-button";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { linkedInAction, tickOffAction, undoTickAction } from "@/lib/actions/outreach";
import type { Person } from "@/lib/data/workday";
import type { IgStage } from "@/lib/owner/ig-batch";
import { STEPS, type MethodKey } from "@/lib/owner/outreach";
import type { Guide } from "@/lib/owner/outreach-copy";
import { cn } from "@/lib/utils/cn";
import { DreamPage } from "./dream-page";
import { DetailField } from "./parts";
import { IgRowActions } from "../../prospects/instagram/ig-row-actions";

/** Puts the picked person's name and firm into a line from the guide. */
function fill(say: string, person: Person | null, slots: string): string {
  return say.replaceAll("{slots}", slots).replaceAll("{firm}", person?.firm ?? "their firm").replaceAll("{name}", person?.name.trim().split(/\s+/)[0] ?? "[name]");
}

type Done = { id: string; name: string; outcome: string; time: string };

function useUndo() {
  const router = useRouter();
  return React.useCallback(
    async (eventId: string) => {
      try {
        const r = await undoTickAction(eventId);
        if (r.ok) toast.success(r.message ?? "Undone.");
        else toast.error(r.error);
      } catch {
        toast.error("That did not reach the server. Nothing was changed.");
      }
      router.refresh();
    },
    [router],
  );
}

export function Workspace({ people, later, done, method, opener, canManage, guide, finished, who, slots }: { people: Person[]; later: number; done: Done[]; method: { key: MethodKey; label: string }; opener: "B" | "C"; canManage: boolean; guide: Guide | null; finished: boolean; who?: string; /** Two call times to offer. */ slots: string }) {
  const undo = useUndo();
  const [picked, setPicked] = React.useState<string | null>(who ?? null);
  const [useOther, setUseOther] = React.useState(false);
  const person = people.find((p) => p.id === picked) ?? people[0] ?? null;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
      <section aria-label="People" className="rounded-lg border border-line bg-elevated p-4">
        <h2 className="px-2 pb-1.5 text-[16px] font-semibold text-ink">Contact these people</h2>
        {people.length === 0 ? (
          <p className="px-2 py-3 text-[14px] text-muted">
            {finished || done.length ? "Nobody left for today." : "Nobody is on this list yet. People appear here once they are on this channel in All prospects and checked for fit."}
          </p>
        ) : (
          <ul className="max-h-[272px] overflow-y-auto lg:max-h-[580px]">
            {people.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    setPicked(p.id);
                    setUseOther(false);
                  }}
                  aria-pressed={p.id === person?.id}
                  className={cn("flex min-h-[58px] w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent", p.id === person?.id ? "bg-accent-soft" : "hover:bg-hover")}
                >
                  <span aria-hidden className="size-[18px] shrink-0 rounded-[6px] border-2 border-line-hover" />
                  <span className="min-w-0">
                    <span className="block truncate text-[14.5px] font-medium text-ink">{p.name}</span>
                    <span className="block truncate text-[13px] text-faint">
                      {p.firm !== p.name ? `${p.firm}, ` : ""}
                      <span className={p.late ? "font-medium text-negative" : undefined}>
                        {p.stepLabel}
                        {p.late ? ", overdue" : ""}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {later > 0 ? <p className="px-2.5 pt-2 text-[13px] text-faint">{later} more on the list for later days.</p> : null}
        {done.length ? (
          <details className="mt-2 border-t border-line-soft px-2.5 pt-3" open={done.length <= 3}>
            <summary className="cursor-pointer text-[13px] text-muted">{done.length} ticked off today</summary>
            <ul className="mt-1 max-h-56 overflow-y-auto">
              {done.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-1 text-[13px] text-faint">
                  <span className="min-w-0 truncate">
                    {d.name}: {d.outcome.toLowerCase()}, {d.time}
                  </span>
                  {canManage ? (
                    <button type="button" onClick={() => void undo(d.id)} className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-accent hover:underline">
                      <Undo2 className="size-3.5" aria-hidden /> Undo
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section aria-label="Selected person" className="space-y-5 rounded-lg border border-line bg-elevated p-5 sm:p-6">
        {person ? <Panel person={person} opener={opener} useOther={useOther} setUseOther={setUseOther} canManage={canManage} instagram={method.key === "instagram"} dream={method.key === "dream100"} linkedin={method.key === "linkedin"} /> : <p className="text-[14.5px] text-muted">Tick people off and they move here for their next step.</p>}
        <div className="border-t border-line-soft pt-4">
          <h3 className="text-[15px] font-semibold text-ink">{guide?.title ?? "If they reply"}</h3>
          {guide ? (
            <>
              <dl className="mt-1 divide-y divide-line-soft">
                {guide.rows.map((r) => (
                  <div key={r.when} className="flex flex-wrap items-start gap-x-4 gap-y-0.5 py-2.5 text-[14px]">
                    <dt className="w-32 shrink-0 font-medium text-ink">{r.when}</dt>
                    <dd className="min-w-[200px] flex-1 text-muted">{fill(r.say, person, slots)}</dd>
                    <CopyButton value={fill(r.say, person, slots)} label="Copy" />
                  </div>
                ))}
              </dl>
              {guide.href ? (
                <Link href={guide.href} className="mt-2 inline-block text-[13.5px] text-accent underline underline-offset-4">
                  {guide.hrefLabel}
                </Link>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-[14px] text-muted">Not written yet. Log the reply and answer it from your inbox.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function Panel({ person, opener, useOther, setUseOther, canManage, instagram, dream, linkedin }: { person: Person; opener: "B" | "C"; useOther: boolean; setUseOther: (v: boolean) => void; canManage: boolean; instagram: boolean; dream: boolean; linkedin: boolean }) {
  const router = useRouter();
  const undo = useUndo();
  const step = STEPS[person.step];
  const message = useOther && person.messageB ? person.messageB : person.message;
  const variant = useOther ? (opener === "B" ? "C" : "B") : opener;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[21px] font-semibold leading-tight text-ink">{person.name}</h2>
          <p className="text-[14px] text-faint">{[person.firm !== person.name ? person.firm : null, person.note].filter(Boolean).join(". ") || step.action}</p>
        </div>
        <div className="flex items-center gap-3 text-[13.5px]">
          {person.link ? (
            <a href={person.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent underline underline-offset-4">
              {person.link.label} <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
          <Link href={`/admin/prospects/${person.id}`} className="text-accent underline underline-offset-4">
            Full record
          </Link>
        </div>
      </div>

      {dream ? <DreamPage person={person} canManage={canManage} /> : null}
      {linkedin && canManage && person.step === "li_message" && !person.engagedWith ? <DetailField key={person.id} id={person.id} value={person.note ?? ""} label="What did you notice about them?" hint={variant === "B" ? "just opened a second office" : "pricing a fixed-fee project"} /> : null}

      {LINKEDIN_TIP[person.step] ? (
        <p className="rounded-[14px] bg-surface p-4 text-[15px] leading-relaxed text-ink sm:p-5">{LINKEDIN_TIP[person.step]}</p>
      ) : (
      <div className="rounded-[14px] bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-faint">{!message ? "What to say" : message.includes("[") ? "Fill in the [brackets], then paste" : "Message, ready to paste"}</p>
          {person.messageB ? (
            <button type="button" onClick={() => setUseOther(!useOther)} className="text-[13px] text-accent underline underline-offset-4">
              Use opener {useOther ? opener : opener === "B" ? "C" : "B"} instead
            </button>
          ) : null}
        </div>
        {message ? <p className="mt-1.5 max-w-[62ch] whitespace-pre-line text-[16px] leading-relaxed text-ink">{message}</p> : <p className="mt-1.5 text-[14.5px] text-muted">{person.step === "loom_followup" ? "They've opened it before. Pick the line that fits from the list below." : "This script is not written yet."}</p>}
      </div>
      )}
      {person.step === "li_message" ? <p className="text-[13.5px] text-muted">Before you send it, like one of their posts and follow their company. It takes 30 seconds.</p> : null}

      {canManage ? (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            {message ? <CopyButton value={message} label="Copy message" className="h-11 rounded-full border border-line-strong px-4 text-[14px] font-medium text-ink" /> : null}
            {person.side ? <SideRequest person={person} onUndo={undo} /> : step.outcomes.map((o, i) => (
              <ActionForm key={`${person.id}-${person.step}-${o.key}`} action={tickOffAction} successMessage="" onSuccess={(d) => {
                  toast({ title: `${person.name}: ${o.label.toLowerCase()}`, variant: "info", duration: 8000, action: { label: "Undo", onClick: () => void undo(d.eventId) } });
                  router.refresh();
                }}>
                <input type="hidden" name="id" value={person.id} />
                <input type="hidden" name="step" value={person.step} />
                <input type="hidden" name="count" value={person.count} />
                <input type="hidden" name="outcome" value={o.key} />
                {person.step === "ig_opener" || (person.step === "li_message" && !person.engagedWith) ? <input type="hidden" name="variant" value={variant} /> : null}
                <SubmitButton size="lg" variant={i === step.outcomes.length - 1 ? "accent" : "outline"}>
                  {o.label}
                </SubmitButton>
              </ActionForm>
            ))}
            {person.step === "li_connect" || person.step === "li_withdraw" ? null : (
              <Link href={`/admin/inbox?log=1&who=${person.id}`} className="px-2 py-2 text-[14px] text-accent underline underline-offset-4">
                They replied
              </Link>
            )}
          </div>
          <p className="text-[13px] text-faint">Ticking this counts it and sets the next step. You can undo it.</p>
          {instagram ? (
            <details>
              <summary className="cursor-pointer text-[13px] text-muted">Something else happened</summary>
              <div className="mt-2">
                <IgRowActions id={person.id} stage={stageOf(person)} />
              </div>
            </details>
          ) : null}
        </>
      ) : null}
    </>
  );
}

const LINKEDIN_TIP: Partial<Record<Person["step"], string>> = {
  li_connect: "Send a blank request, no note. 1pm to 3pm UK is best: that's 8am to 10am Eastern.",
  li_withdraw: "They haven't accepted in 14 days. On LinkedIn, open My Network, then Manage invitations, then Sent, and take the request back.",
};

/** A request to someone being worked on another list: it's recorded, and their real next step stays put. */
function SideRequest({ person, onUndo }: { person: Person; onUndo: (eventId: string) => Promise<void> }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <Button
      size="lg"
      variant="accent"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await linkedInAction(person.id, "requested");
          if (!r.ok) toast.error(r.error);
          else toast({ title: r.message ?? "Saved", variant: "info", duration: 8000, action: { label: "Undo", onClick: () => void onUndo(r.data.eventId) } });
          router.refresh();
        } catch {
          toast.error("That did not reach the server. Nothing was saved, so try again.");
        }
        setBusy(false);
      }}
    >
      Request sent
    </Button>
  );
}

/** The stage the picker starts on, from the step they are on. */
function stageOf(p: Person): IgStage {
  if (p.step === "ig_opener") return "to_dm";
  if (p.step === "ig_script") return "positive";
  if (p.step === "ig_script_nudge") return "script_sent";
  if (p.step === "ig_link_nudge") return "link_sent";
  return "opener_sent";
}
