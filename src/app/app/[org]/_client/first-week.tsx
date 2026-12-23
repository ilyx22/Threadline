"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Button, ButtonLink } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { joinedSlackAction, saveAccountsAction, testVideoSentAction } from "@/lib/actions/client-week";
import { ACCOUNTS } from "@/lib/client/simple";
import { directUpload } from "@/lib/storage/direct-client";
import { cn } from "@/lib/utils/cn";

type Key = "c_slack" | "c_form" | "c_accounts" | "c_test";
const STEPS: Record<Key, { name: string; time: string; help: string }> = {
  c_slack: { name: "Join your Slack channel", time: "1 minute", help: "Look for an email from Slack and press the button in it. That's where you reach Ilyas." },
  c_form: { name: "Tell us about your business", time: "10 minutes", help: "A few short questions so your videos sound like you. It saves as you go." },
  c_accounts: { name: "Tell us your accounts", time: "2 minutes", help: "Which of these do you have? If you don't have one, that's fine. We'll make it together on our call." },
  c_test: { name: "Send a 30 second test video", time: "5 minutes", help: "Stand where you'll film and say what you do. It doesn't need to be good. We'll check the light and sound and tell you what to change." },
};

/** The four things to do before we film. Only the next one is open. */
export function FirstWeek({ slug, steps }: { slug: string; steps: { key: Key; done: boolean }[] }) {
  const next = steps.find((s) => !s.done)?.key ?? null;
  const [open, setOpen] = React.useState<Key | null>(next);
  React.useEffect(() => setOpen(next), [next]);
  const done = steps.filter((s) => s.done).length;
  return (
    <section>
      <p className="mb-3 text-[15px] font-medium text-muted">{done} of 4 steps done</p>
      <ol className="space-y-3">
        {steps.map((s, i) => {
          const t = STEPS[s.key];
          const isOpen = open === s.key && !s.done;
          return (
            <li key={s.key} className={cn("rounded-[22px] border bg-elevated p-5 sm:p-6", isOpen ? "border-2 border-accent" : "border-line")}>
              <button type="button" disabled={s.done} aria-expanded={s.done ? undefined : isOpen} onClick={() => setOpen(isOpen ? null : s.key)} className="flex w-full items-center gap-4 text-left">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-[16px] font-semibold", s.done ? "bg-positive-soft text-positive" : "bg-raised text-ink")}>{s.done ? <Check className="size-5" aria-label="Done" /> : i + 1}</span>
                <span className="flex-1">
                  <span className={cn("block text-[18px] font-semibold leading-snug", s.done ? "text-muted" : "text-ink")}>{t.name}</span>
                  <span className="block text-[15px] text-faint">{s.done ? "Done" : t.time}</span>
                </span>
              </button>
              {isOpen ? (
                <div className="mt-4 space-y-4">
                  <p className="text-[16px] leading-relaxed text-muted">{t.help}</p>
                  {s.key === "c_slack" ? <Joined slug={slug} /> : null}
                  {s.key === "c_form" ? (
                    <ButtonLink href={`/onboarding/${slug}`} size="lg" variant="accent" className="h-[52px] px-7 text-[16px]">
                      Start
                    </ButtonLink>
                  ) : null}
                  {s.key === "c_accounts" ? <Accounts slug={slug} /> : null}
                  {s.key === "c_test" ? <TestVideo slug={slug} /> : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Joined({ slug }: { slug: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="lg"
      variant="accent"
      className="h-[52px] px-7 text-[16px]"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            const r = await joinedSlackAction(slug);
            if (!r.ok) toast.error(r.error);
          } catch {
            toast.error("That didn't save. Check your internet and try again.");
          }
          router.refresh();
        })
      }
    >
      I&rsquo;ve joined
    </Button>
  );
}

function Accounts({ slug }: { slug: string }) {
  const [has, setHas] = React.useState<Record<string, string>>({});
  return (
    <ActionForm action={saveAccountsAction.bind(null, slug)} className="space-y-4">
      {ACCOUNTS.map(([key, label]) => (
        <fieldset key={key}>
          <legend className="text-[16px] font-medium text-ink">{label}</legend>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {(["yes", "no"] as const).map((v) => (
              <label key={v} className={cn("inline-flex h-11 cursor-pointer items-center rounded-full border px-5 text-[15px] font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent", has[key] === v ? "border-ink bg-ink text-on-ink" : "border-line-strong bg-elevated text-ink")}>
                <input type="radio" name={`has_${key}`} value={v} className="sr-only" onChange={() => setHas((h) => ({ ...h, [key]: v }))} />
                {v === "yes" ? "I have it" : "I don't"}
              </label>
            ))}
            {has[key] === "yes" ? <input name={`name_${key}`} aria-label={`Your ${label} name or link`} placeholder="Name or link" className="h-11 min-w-[180px] flex-1 rounded-[10px] border border-line-strong bg-surface px-3.5 text-[16px] text-ink" /> : null}
          </div>
        </fieldset>
      ))}
      <SubmitButton size="lg" variant="accent" className="h-[52px] px-7 text-[16px]">
        Save
      </SubmitButton>
    </ActionForm>
  );
}

export function TestVideo({ slug }: { slug: string }) {
  const router = useRouter();
  const [progress, setProgress] = React.useState<number | null>(null);
  const send = async (file: File) => {
    setProgress(0);
    try {
      const id = await directUpload(slug, file, { category: "test_clip", title: "Test video" }, (f) => setProgress(Math.round(f * 100)));
      const r = await testVideoSentAction(slug, id);
      if (r.ok) toast.success(r.message ?? "Got it.");
      else toast.error(r.error);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "The video didn't send. Check your internet and try again.");
    }
    setProgress(null);
  };
  const pick = (capture: boolean) => (
    <label className={cn("inline-flex h-[52px] cursor-pointer items-center rounded-full px-7 text-[16px] font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent", capture ? "bg-accent text-on-accent" : "border border-line-strong bg-elevated text-ink")}>
      {capture ? "Record it now" : "Choose a video"}
      <input
        type="file"
        accept="video/*"
        {...(capture ? { capture: "environment" as const } : {})}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void send(f);
        }}
      />
    </label>
  );
  if (progress !== null)
    return (
      <div role="status">
        <p className="text-[16px] text-ink">Sending your video, {progress}%. Keep this page open.</p>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-raised">
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      </div>
    );
  return (
    <div className="flex flex-wrap gap-2.5">
      {pick(true)}
      {pick(false)}
    </div>
  );
}
