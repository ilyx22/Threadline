"use client";

import * as React from "react";
import { Upload } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { importIgBatchAction } from "@/lib/actions/ig-batch";

/** "Import Instagram batch": the weekly sweep CSV into Prospects, deduped by handle. */
export function ImportIgBatchButton() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" icon={Upload} onClick={() => setOpen(true)}>
        Import Instagram batch
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader
            title="Import Instagram batch"
            description="The weekly sweep CSV (handle, url, name, firm, score, detail, site, followers, tag). Handles already in Prospects are skipped."
          />
          <ActionForm action={importIgBatchAction} onSuccess={() => setOpen(false)}>
            <DialogBody className="space-y-3">
              <input
                type="file"
                name="file"
                accept=".csv,text/csv"
                required
                className="block w-full text-[13px] text-muted file:mr-3 file:rounded-md file:border file:border-line-strong file:bg-raised file:px-3 file:py-1.5 file:text-[12.5px] file:text-ink"
              />
              <p className="text-[12px] leading-relaxed text-faint">
                Each row becomes a prospect at &ldquo;To DM&rdquo;, highest score first, dated across weekdays at
                the day&rsquo;s ramp (10, 20, then 30). The detail column fills {"{detail}"} for the opener.
              </p>
            </DialogBody>
            <DialogFooter>
              <SubmitButton variant="accent" pendingLabel="Importing…">
                Import
              </SubmitButton>
            </DialogFooter>
          </ActionForm>
        </DialogContent>
      </Dialog>
    </>
  );
}
