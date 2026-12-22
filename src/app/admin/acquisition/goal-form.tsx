"use client";

import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Input } from "@/components/ui/input";
import { saveClientTargetAction } from "@/lib/actions/owner-kpis";

/** The monthly new-client goal the numbers are worked back from. */
export function GoalForm({ clients }: { clients: number }) {
  return (
    <ActionForm action={saveClientTargetAction} className="flex items-center gap-2">
      <label htmlFor="goal-clients" className="text-[13px] text-muted">
        New clients a month
      </label>
      <Input id="goal-clients" name="clients" type="number" min={1} max={50} step={1} defaultValue={clients} className="w-20 text-right tabular" />
      <SubmitButton size="sm" variant="primary">
        Save
      </SubmitButton>
    </ActionForm>
  );
}
