"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { CopyButton } from "@/components/ui/copy-button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { moveWeekOneAction, saveWonNoteAction, sendLoginAction, setNextFilmingAction, tickWeekOneAction } from "@/lib/actions/won";
import { cn } from "@/lib/utils/cn";

export type StepRow = { key: string; title: string; how: string; due: string; done: boolean; late: boolean; messages: { label: string; text: string }[] };

export function StepList({ orgId, steps }: { orgId: string; steps: StepRow[] }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const tick = (s: StepRow) =>
    start(async () => {
      try {
        const r = await tickWeekOneAction(orgId, s.key, !s.done);
        if (!r.ok) toast.error(r.error);
      } catch {
        toast.error("That did not reach the server. Nothing was saved.");
      }
      router.refresh();
    });
  return (
    <ol className="mt-1 divide-y divide-line-soft">
      {steps.map((s) => (
        <li key={s.key} className="flex gap-3 py-3.5">
          <button
            type="button"
            role="checkbox"
            aria-checked={s.done}
            aria-label={s.title}
            disabled={pending}
            onClick={() => tick(s)}
            className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors", s.done ? "border-positive bg-positive text-on-ink" : "border-line-strong hover:border-accent")}
          >
            {s.done ? <Check className="size-4" aria-hidden /> : null}
          </button>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap justify-between gap-x-4">
              <span className={cn("text-[15.5px] font-semibold", s.done ? "text-faint line-through" : "text-ink")}>{s.title}</span>
              <span className={cn("text-[13.5px] tabular", s.late ? "font-medium text-negative" : "text-faint")}>{s.late ? `Late, ${s.due}` : s.due}</span>
            </p>
            {s.done ? null : <p className="text-[14px] leading-relaxed text-muted">{s.how}</p>}
            {s.done
              ? null
              : s.messages.map((m) => (
                  <div key={m.label} className="mt-2.5 rounded-[14px] bg-surface p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13px] font-semibold text-faint">{m.label}</span>
                      <CopyButton value={m.text} />
                    </div>
                    {m.text.length > 260 ? (
                      <details>
                        <summary className="cursor-pointer py-1 text-[14px] text-accent">Read it</summary>
                        <Words text={m.text} />
                      </details>
                    ) : (
                      <Words text={m.text} />
                    )}
                  </div>
                ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

const Words = ({ text }: { text: string }) => <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-ink">{text}</p>;

export function MoveDates({ orgId, setupCall, session }: { orgId: string; setupCall: string; session: string }) {
  return (
    <ActionForm action={moveWeekOneAction.bind(null, orgId)} className="mt-3 space-y-3">
      <Field label="Setup call" htmlFor="m-setup">
        <Input id="m-setup" name="setupCall" type="datetime-local" defaultValue={setupCall} />
      </Field>
      <Field label="First filming session" htmlFor="m-session">
        <Input id="m-session" name="session" type="datetime-local" defaultValue={session} />
      </Field>
      <SubmitButton variant="outline">Move them</SubmitButton>
    </ActionForm>
  );
}

export function NextFilming({ orgId, value }: { orgId: string; value: string }) {
  return (
    <ActionForm action={setNextFilmingAction.bind(null, orgId)} className="mt-3 space-y-3">
      <Field label="Day and time" htmlFor="m-next">
        <Input id="m-next" name="next" type="datetime-local" defaultValue={value} />
      </Field>
      <SubmitButton variant="outline">Save</SubmitButton>
    </ActionForm>
  );
}

export function NoteForm({ orgId, fields }: { orgId: string; fields: { key: string; label: string; value: string }[] }) {
  return (
    <ActionForm action={saveWonNoteAction.bind(null, orgId)} className="mt-4">
      <div className="grid gap-4 md:grid-cols-2">
        {fields.map((f) => (
          <Field key={f.key} label={f.label} htmlFor={`n-${f.key}`}>
            <Textarea id={`n-${f.key}`} name={f.key} rows={3} defaultValue={f.value} />
          </Field>
        ))}
      </div>
      <SubmitButton className="mt-4" variant="accent">
        Save the note
      </SubmitButton>
    </ActionForm>
  );
}

export function LoginForm({ orgId, name, email, sent }: { orgId: string; name: string; email: string; sent: { email: string; joined: boolean } | null }) {
  if (sent) return <p className="mt-1 text-[14px] text-muted">{sent.joined ? `${sent.email} has signed in.` : `Sent to ${sent.email}. They haven't used it yet.`}</p>;
  return (
    <ActionForm action={sendLoginAction.bind(null, orgId)} className="mt-1 space-y-3">
      <p className="text-[14px] text-muted">This emails them a link to choose a password.</p>
      <Field label="Name" htmlFor="l-name">
        <Input id="l-name" name="name" defaultValue={name} />
      </Field>
      <Field label="Email" htmlFor="l-email">
        <Input id="l-email" name="email" type="email" defaultValue={email} />
      </Field>
      <SubmitButton variant="outline">Email their login</SubmitButton>
    </ActionForm>
  );
}
