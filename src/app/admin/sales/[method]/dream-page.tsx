"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Upload } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { importDream100Action, publishPageAction, setClipAction, setVideoAction } from "@/lib/actions/dream100";
import type { Person } from "@/lib/data/workday";

/** Their page: what we noticed, the video, the link, and whether they opened it. */
export function DreamPage({ person, canManage }: { person: Person; canManage: boolean }) {
  const router = useRouter();
  const p = person.page;
  if (!p) return <p className="text-[14px] text-muted">They have no page. Add them from a Dream 100 file to get one.</p>;
  const link = "inline-flex min-h-[32px] items-center gap-1 text-accent underline underline-offset-4";
  return (
    <section aria-label="Their page" className="space-y-3 rounded-[14px] border border-line p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-[15px] font-semibold text-ink">Their page</h3>
        <p className={p.opened ? "text-[14px] font-medium text-positive" : "text-[14px] text-muted"}>
          {p.opened ? `Opened ${p.opened}${p.opens > 1 ? `, ${p.opens} times` : ""}. ${p.played ? "Played the video." : "Hasn't played the video."}` : p.live ? "Live, not opened yet" : p.ready ? "Draft, only you can see it" : "Package not written yet"}
        </p>
      </div>
      {p.noticed ? <p className="text-[14px] text-muted">{p.noticed}</p> : null}
      {person.linkedIn !== "none" ? <p className="text-[14px] text-muted">{person.linkedIn === "accepted" ? "Connected on LinkedIn." : "LinkedIn request sent, not accepted yet."}</p> : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[14px]">
        {p.ready ? (
          <a href={p.path} target="_blank" rel="noreferrer" className={link}>
            {p.live ? "Open the page" : "Preview"} <ExternalLink className="size-3.5" aria-hidden />
          </a>
        ) : null}
        {p.links.map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className={link}>
            {l.label} <ExternalLink className="size-3.5" aria-hidden />
          </a>
        ))}
        {p.live ? <CopyButton value={p.url} label="Copy link" /> : null}
      </div>
      {canManage && p.ready ? (
        <ActionForm action={setClipAction} onSuccess={() => router.refresh()} className="flex items-end gap-2 border-t border-line-soft pt-3">
          <input type="hidden" name="id" value={person.id} />
          <label className="min-w-0 flex-1 text-[13px] text-faint">
            A finished clip from their own footage (optional). Upload it to YouTube as unlisted, or to Loom
            <input name="url" type="url" defaultValue={p.clipUrl ?? ""} placeholder="https://www.youtube.com/shorts/…" className="mt-1 block h-11 w-full rounded-md border border-line-strong bg-elevated px-3 text-[15px] text-ink" />
          </label>
          <SubmitButton variant="outline" size="lg">Save</SubmitButton>
        </ActionForm>
      ) : null}
      {canManage && p.ready ? (
        <div className="flex flex-wrap items-end gap-3 border-t border-line-soft pt-3">
          <ActionForm action={setVideoAction} onSuccess={() => router.refresh()} className="flex min-w-[240px] flex-1 items-end gap-2">
            <input type="hidden" name="id" value={person.id} />
            <label className="min-w-0 flex-1 text-[13px] text-faint">
              Your video, a Loom or YouTube link
              <input name="url" type="url" defaultValue={p.videoUrl ?? ""} placeholder="https://www.loom.com/share/…" className="mt-1 block h-11 w-full rounded-md border border-line-strong bg-elevated px-3 text-[15px] text-ink" />
            </label>
            <SubmitButton variant="outline" size="lg">Save</SubmitButton>
          </ActionForm>
          <ActionForm action={publishPageAction} onSuccess={() => router.refresh()}>
            <input type="hidden" name="id" value={person.id} />
            <input type="hidden" name="live" value={p.live ? "no" : "yes"} />
            <SubmitButton size="lg" variant={p.live ? "outline" : "accent"}>{p.live ? "Take it down" : "Put it live"}</SubmitButton>
          </ActionForm>
        </div>
      ) : null}
    </section>
  );
}

export function ImportDream100Button() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" icon={Upload} onClick={() => setOpen(true)}>Add people from a file</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title="Add Dream 100 people" description="The weekly file with each person, what we noticed, and their package. People already here are updated, never added twice. Nothing is sent." />
          <ActionForm action={importDream100Action} onSuccess={() => {
            setOpen(false);
            router.refresh();
          }}>
            <DialogBody>
              <input type="file" name="file" accept=".json,application/json" required aria-label="Dream 100 file" className="block w-full text-[13px] text-muted file:mr-3 file:rounded-md file:border file:border-line-strong file:bg-raised file:px-3 file:py-1.5 file:text-[12.5px] file:text-ink" />
            </DialogBody>
            <DialogFooter>
              <SubmitButton variant="accent" pendingLabel="Adding…">Add them</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </>
  );
}
