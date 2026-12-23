"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { moveContentAction } from "@/lib/actions/content";
import { bulkApproveAction } from "@/lib/actions/review";
import { sendScriptBackAction } from "@/lib/actions/scripts";
import { SCRIPT_REASONS, VIDEO_REASONS } from "@/lib/client/simple";

/** Yes, or say what's wrong. The yes only counts for exactly what's on screen. */
export function Decide({ slug, kind, id, hash, canDecide }: { slug: string; kind: "content" | "script"; id: string; hash: string; canDecide: boolean }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [asking, setAsking] = React.useState(false);
  const [other, setOther] = React.useState("");
  const video = kind === "content";
  if (!canDecide) return <p className="text-[16px] text-muted">Someone else on your team says yes to {video ? "videos" : "scripts"}. You can look, but there&rsquo;s nothing for you to do.</p>;

  const run = (f: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      try {
        const r = await f();
        if (r.ok) toast.success(done);
        else toast.error(r.error ?? "That didn't save. Try again.");
      } catch {
        toast.error("That didn't save. Check your internet and try again.");
      }
      setAsking(false);
      setOther("");
      router.refresh();
    });
  const yes = () =>
    run(async () => {
      const r = await bulkApproveAction(slug, [{ kind, id, hash }]);
      if (r.ok && r.data.changed.length) return { ok: false, error: `We just changed this ${video ? "video" : "script"}. Have another look.` };
      return r;
    }, video ? "Great. We'll post it." : "Great. We'll film it.");
  const change = (reason: string) =>
    run(async () => {
      if (video) return moveContentAction(slug, id, "changes_requested", reason);
      const f = new FormData();
      f.set("note", reason);
      return sendScriptBackAction(slug, id, null, f);
    }, "Got it. We'll fix it and show you again.");

  if (asking)
    return (
      <div className="space-y-3">
        <p className="text-[18px] font-semibold text-ink">What should we change?</p>
        <div className="flex flex-col items-stretch gap-2.5 sm:items-start">
          {(video ? VIDEO_REASONS : SCRIPT_REASONS).map((r) => (
            <Button key={r} variant="outline" size="lg" disabled={pending} className="h-[52px] justify-start px-6 text-[16px]" onClick={() => change(r)}>
              {r}
            </Button>
          ))}
        </div>
        <form
          className="space-y-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (other.trim().length >= 5) change(other.trim());
          }}
        >
          <label htmlFor="other" className="block text-[16px] font-medium text-ink">
            Or tell us in your own words
          </label>
          <textarea id="other" rows={3} maxLength={2000} value={other} onChange={(e) => setOther(e.target.value)} className="w-full rounded-[14px] border border-line-strong bg-surface p-3.5 text-[16px] text-ink" />
          <div className="flex flex-wrap gap-2.5">
            <Button type="submit" size="lg" variant="accent" disabled={pending || other.trim().length < 5} className="h-[52px] px-7 text-[16px]">
              Send
            </Button>
            <Button type="button" size="lg" variant="ghost" disabled={pending} className="h-[52px] text-[16px]" onClick={() => setAsking(false)}>
              Go back
            </Button>
          </div>
        </form>
      </div>
    );
  return (
    <div className="flex flex-col gap-2.5 sm:flex-row">
      <Button size="lg" variant="accent" disabled={pending} className="h-[56px] px-8 text-[17px]" onClick={yes}>
        {video ? "Yes, post it" : "Yes, I'll say this"}
      </Button>
      <Button size="lg" variant="outline" disabled={pending} className="h-[56px] px-8 text-[17px]" onClick={() => setAsking(true)}>
        Change something
      </Button>
    </div>
  );
}
