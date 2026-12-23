"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { acceptReviewPartAction, reviewCallAction } from "@/lib/actions/call-review";

export function TranscriptForm({ callId, live, again }: { callId: string; live: boolean; again?: boolean }) {
  return (
    <ActionForm action={reviewCallAction.bind(null, callId)} className="mt-3 space-y-3">
      <Field label="Transcript" htmlFor="transcript" hint={again ? "This replaces the review above. Anything you already kept stays on the call." : "Copy it from your call recorder. The whole call works best."}>
        <Textarea id="transcript" name="transcript" rows={12} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="lg" variant="accent" pendingLabel="Reading, about a minute…">
          Review the call
        </SubmitButton>
        <span className="text-[13.5px] text-faint">{live ? "Uses a few cents of AI credit." : "No AI key here, so it only matches words. Free."}</span>
      </div>
    </ActionForm>
  );
}

function useAccept(callId: string) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const accept = (part: unknown) =>
    start(async () => {
      try {
        const r = await acceptReviewPartAction(callId, part);
        if (r.ok) toast.success(r.message ?? "Saved.");
        else toast.error(r.error);
      } catch {
        toast.error("That did not reach the server. Nothing was saved.");
      }
      router.refresh();
    });
  return { pending, accept };
}

export function Accept({ callId, part, index, accepted, label }: { callId: string; part: "stage" | "objection"; index: number; accepted: boolean; label: string }) {
  const { pending, accept } = useAccept(callId);
  if (accepted)
    return (
      <span className="flex shrink-0 items-center gap-1 text-[14px] font-medium text-positive">
        <Check className="size-4" aria-hidden /> Kept
      </span>
    );
  return (
    <Button variant="outline" className="shrink-0" disabled={pending} aria-label={`Keep ${label}`} onClick={() => accept({ part, index })}>
      Keep
    </Button>
  );
}

export function EmailDraft({ callId, text, accepted }: { callId: string; text: string; accepted: boolean }) {
  const { pending, accept } = useAccept(callId);
  const [value, setValue] = React.useState(text);
  const saved = accepted && value === text;
  return (
    <div className="mt-3 space-y-3">
      <Textarea aria-label="Follow-up email" rows={12} value={value} onChange={(e) => setValue(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant={saved ? "outline" : "accent"} disabled={pending || saved} onClick={() => accept({ part: "email", text: value })}>
          {saved ? "Saved" : "Save this email"}
        </Button>
        <CopyButton value={value} />
      </div>
    </div>
  );
}
