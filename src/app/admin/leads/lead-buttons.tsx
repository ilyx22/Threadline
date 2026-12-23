"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { openCallReviewAction } from "@/lib/actions/call-review";
import { moveLeadAction } from "@/lib/actions/lead-moves";

/** Opening a new lead takes it off the "new" count. */
export function MarkSeen({ id }: { id: string }) {
  const router = useRouter();
  React.useEffect(() => {
    void moveLeadAction(id, "seen").then(() => router.refresh()).catch(() => undefined);
  }, [id, router]);
  return null;
}

export function LeadButtons({ id, fit, status, closed, askAgain, emailState, roadmapEmailed }: { id: string; fit: string | null; status: string; closed: boolean; askAgain: boolean; emailState: string; roadmapEmailed: boolean }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  if (closed) return null;
  const go = (move: string) =>
    start(async () => {
      try {
        const r = await moveLeadAction(id, move);
        if (r.ok) toast.success(r.message ?? "Saved.");
        else toast.error(r.error);
      } catch {
        toast.error("That did not reach the server. Nothing was saved.");
      }
      router.refresh();
    });
  const b = (move: string, label: string, variant: "accent" | "outline" = "outline") => (
    <Button key={move} size="lg" variant={variant} disabled={pending} onClick={() => go(move)}>
      {label}
    </Button>
  );
  const link = (move: string, label: string) => (
    <button key={move} type="button" disabled={pending} onClick={() => go(move)} className="py-1.5 text-accent hover:underline">
      {label}
    </button>
  );
  const main = askAgain
    ? [b("good_fit", "They're over $30K now", "accent"), b("still_not", "Still not a fit")]
    : fit === "not_yet"
      ? []
      : fit === "good"
        ? status === "call_booked"
          ? []
          : [b("booked", "Call booked", "accent"), b("not_a_fit", "Not a fit")]
        : [b("good_fit", "Good fit", "accent"), b("not_a_fit", "Not a fit yet")];
  return (
    <>
      {main.length ? <div className="mt-3 flex flex-wrap gap-2.5">{main}</div> : null}
      <div className="mt-2 flex flex-wrap gap-x-4 text-[13.5px]">
        {fit === "not_yet" && !askAgain ? link("good_fit", "Actually, they're a fit") : null}
        {fit === "not_yet" && !roadmapEmailed && emailState !== "unsubscribed" ? link("roadmap_emailed", "I emailed them the roadmap") : null}
        {emailState !== "unsubscribed" ? link("unsubscribed", "They unsubscribed") : null}
        {fit !== "not_yet" ? link("lost", "They said no") : null}
      </div>
    </>
  );
}

/** Had the call? Opens the page where the transcript goes. */
export function ReviewCall({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      variant="outline"
      size="lg"
      className="mt-3 sm:ml-2.5"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            const r = await openCallReviewAction(id);
            if (r.ok) router.push(r.data.href);
            else toast.error(r.error);
          } catch {
            toast.error("That did not reach the server. Try again.");
          }
        })
      }
    >
      Review the call
    </Button>
  );
}
