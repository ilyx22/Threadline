"use client";

import * as React from "react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Input } from "@/components/ui/input";
import { saveKpiEntryAction } from "@/lib/actions/owner-kpis";

/** One number for one KPI on one day. Enter saves. */
export function KpiInput({
  date,
  kpiKey,
  label,
  value,
}: {
  date: string;
  kpiKey: string;
  label: string;
  value: number | null;
}) {
  const id = `kpi-${kpiKey}`;
  // Arriving from "Log …" in the command menu (/admin/kpis#key): focus this box.
  React.useEffect(() => {
    const focus = () => {
      if (window.location.hash === `#${kpiKey}`) document.getElementById(id)?.focus();
    };
    focus();
    window.addEventListener("hashchange", focus);
    return () => window.removeEventListener("hashchange", focus);
  }, [id, kpiKey]);
  return (
    <ActionForm action={saveKpiEntryAction} className="flex items-center gap-2">
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="key" value={kpiKey} />
      <label htmlFor={id} className="sr-only">
        {label} on {date}
      </label>
      <Input
        id={id}
        name="value"
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        defaultValue={value ?? ""}
        placeholder="0"
        className="w-24 text-right tabular text-[15px]"
      />
      <SubmitButton size="sm" variant={value === null ? "primary" : "secondary"}>
        {value === null ? "Save" : "Update"}
      </SubmitButton>
    </ActionForm>
  );
}
