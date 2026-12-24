"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { UserPlus, Upload } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { addContactAction, importContactsAction, saveDetailAction, setupTickAction } from "@/lib/actions/contacts";
import { linkedInAction, undoTickAction } from "@/lib/actions/outreach";

const failed = () => toast.error("That did not reach the server. Nothing was saved, so try again.");

/** One-off jobs before this method starts. Gone once they're all done. */
export function SetupCard({ items, canManage }: { items: { key: string; label: string; why?: string; done: boolean }[]; canManage: boolean }) {
  const router = useRouter();
  const [state, setState] = React.useState(() => new Set(items.filter((i) => i.done).map((i) => i.key)));
  const left = items.filter((i) => !state.has(i.key)).length;
  const flip = async (key: string, on: boolean) => {
    const next = new Set(state);
    if (on) next.add(key);
    else next.delete(key);
    setState(next);
    try {
      const r = await setupTickAction(key, on);
      if (!r.ok) throw new Error(r.error);
      router.refresh();
    } catch {
      setState(state);
      failed();
    }
  };
  return (
    <details className="rounded-lg border border-line bg-elevated p-5" open={left > 0}>
      <summary className="cursor-pointer text-[16px] font-semibold text-ink">{left ? `Before you start: ${left} to do` : "Before you start: all done"}</summary>
      <ul className="mt-2 divide-y divide-line-soft">
        {items.map((i) => (
          <li key={i.key}>
            <label className="flex min-h-[48px] cursor-pointer items-start gap-3 py-2.5">
              <input type="checkbox" checked={state.has(i.key)} disabled={!canManage} onChange={(e) => void flip(i.key, e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-(--color-accent)" />
              <span>
                <span className={state.has(i.key) ? "block text-[14.5px] text-faint line-through" : "block text-[14.5px] text-ink"}>{i.label}</span>
                {i.why ? <span className="block text-[13px] text-muted">{i.why}</span> : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Requests sent to people who are being worked somewhere else. */
export function OpenRequests({ rows, canManage }: { rows: { id: string; name: string; firm: string; days: number }[]; canManage: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  if (!rows.length) return null;
  const go = async (id: string, move: "accepted" | "withdrawn") => {
    setBusy(id);
    try {
      const r = await linkedInAction(id, move);
      if (!r.ok) toast.error(r.error);
      else
        toast({ title: r.message ?? "Saved", variant: "info", duration: 8000, action: { label: "Undo", onClick: () => void undoTickAction(r.data.eventId).then((u) => (u.ok ? undefined : toast.error(u.error))).then(() => router.refresh()) } });
      router.refresh();
    } catch {
      failed();
    }
    setBusy(null);
  };
  return (
    <section className="rounded-lg border border-line bg-elevated p-5">
      <h2 className="text-[16px] font-semibold text-ink">Dream 100 requests not accepted yet</h2>
      <p className="text-[13.5px] text-muted">After 14 days, take the request back on LinkedIn. Their package still goes out as planned.</p>
      <ul className="mt-2 divide-y divide-line-soft">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <span className="min-w-0 text-[14.5px] text-ink">
              {r.name}
              <span className={r.days >= 14 ? "block text-[13px] font-medium text-negative" : "block text-[13px] text-faint"}>{r.days === 0 ? "sent today" : `${r.days} ${r.days === 1 ? "day" : "days"} ago${r.days >= 14 ? ", take it back" : ""}`}</span>
            </span>
            {canManage ? (
              <span className="flex gap-2">
                <Button size="lg" variant="outline" disabled={busy === r.id} onClick={() => void go(r.id, "accepted")}>Accepted</Button>
                {r.days >= 14 ? <Button size="lg" variant="outline" disabled={busy === r.id} onClick={() => void go(r.id, "withdrawn")}>Withdrawn</Button> : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What you noticed, saved straight into their message. */
export function DetailField({ id, value, label, hint }: { id: string; value: string; label: string; hint: string }) {
  const router = useRouter();
  const [v, setV] = React.useState(value);
  const [saving, setSaving] = React.useState(false);
  const save = async () => {
    if (v.trim() === value.trim()) return;
    setSaving(true);
    try {
      const r = await saveDetailAction(id, v);
      if (!r.ok) toast.error(r.error);
      router.refresh();
    } catch {
      failed();
    }
    setSaving(false);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <label className="min-w-[220px] flex-1 text-[13.5px] font-medium text-ink">
        {label}
        <Input value={v} onChange={(e) => setV(e.target.value)} maxLength={300} placeholder={hint} className="mt-1" />
      </label>
      <Button type="submit" size="lg" variant="outline" loading={saving} disabled={v.trim() === value.trim()}>
        Put it in the message
      </Button>
    </form>
  );
}

const box = "mt-1 block h-11 w-full rounded-md border border-line-strong bg-elevated px-3 text-[15px] text-ink";

export function AddPeople({ method }: { method: "linkedin" | "calls" }) {
  const router = useRouter();
  const [open, setOpen] = React.useState<"one" | "file" | null>(null);
  const calls = method === "calls";
  const done = () => {
    setOpen(null);
    router.refresh();
  };
  return (
    <>
      <Button variant="secondary" icon={UserPlus} onClick={() => setOpen("one")}>Add someone</Button>
      <Button variant="secondary" icon={Upload} onClick={() => setOpen("file")}>Add a list</Button>
      <Dialog open={open === "one"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader title="Add someone" description={calls ? "They go on your call list." : "They go on your LinkedIn list. People who liked your posts go first."} />
          <ActionForm action={addContactAction} onSuccess={done}>
            <DialogBody className="space-y-3">
              <input type="hidden" name="method" value={method} />
              <label className="block text-[13.5px] text-ink">Name<input name="name" required maxLength={120} className={box} /></label>
              <label className="block text-[13.5px] text-ink">Company<input name="company" required maxLength={200} className={box} /></label>
              {calls ? (
                <>
                  <label className="block text-[13.5px] text-ink">Phone<input name="phone" type="tel" required className={box} /></label>
                  <label className="block text-[13.5px] text-ink">US state<input name="state" required placeholder="TX" className={box} /></label>
                </>
              ) : (
                <>
                  <label className="block text-[13.5px] text-ink">LinkedIn address<input name="linkedin" required placeholder="linkedin.com/in/their-name" className={box} /></label>
                  <label className="block text-[13.5px] text-ink">Which post did they like or comment on? (optional)<input name="engagedWith" maxLength={160} placeholder="why referrals dry up" className={box} /></label>
                </>
              )}
            </DialogBody>
            <DialogFooter>
              <SubmitButton variant="accent">Add them</SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
      <Dialog open={open === "file"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader title="Add a list" description={calls ? "A CSV file with Name, Company, Phone and State. Rows without a US number or state are left out, so nobody is rung at the wrong time." : "A CSV file with Name, Company and LinkedIn. People already here are never added twice."} />
          <ActionForm action={importContactsAction} onSuccess={done}>
            <DialogBody className="space-y-3">
              <input type="hidden" name="method" value={method} />
              <input type="file" name="file" accept=".csv,text/csv" required aria-label="CSV file" className="block w-full text-[13px] text-muted file:mr-3 file:rounded-md file:border file:border-line-strong file:bg-raised file:px-3 file:py-1.5 file:text-[12.5px] file:text-ink" />
              {calls ? (
                <label className="flex items-start gap-3 text-[14px] text-ink">
                  <input type="checkbox" name="screened" required className="mt-0.5 size-5 shrink-0" />
                  These numbers were checked against Do Not Call lists
                </label>
              ) : null}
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
