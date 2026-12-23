"use client";

import { Check } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { toggleRoutineTickAction } from "@/lib/actions/owner-kpis";
import { cn } from "@/lib/utils/cn";

/** Tick or untick one routine block. */
export function RoutineTick({ date, tickKey, label, done }: { date: string; tickKey: string; label: string; done: boolean }) {
  return (
    <ActionForm action={toggleRoutineTickAction}>
      <input type="hidden" name="date" value={date} />
      <input type="hidden" name="key" value={tickKey} />
      <button
        type="submit"
        aria-pressed={done}
        aria-label={done ? `Mark ${label} as not done` : `Mark ${label} as done`}
        className={cn("inline-flex size-9 items-center justify-center rounded-full border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", done ? "border-positive bg-positive text-on-ink" : "border-line-strong text-transparent hover:border-positive hover:text-positive")}
      >
        <Check className="size-4" aria-hidden />
      </button>
    </ActionForm>
  );
}
