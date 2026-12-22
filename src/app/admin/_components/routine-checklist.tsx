"use client";

import { ActionForm } from "@/components/forms/action-form";
import { Checkbox, Progress } from "@/components/ui/controls";
import { toggleRoutineTickAction } from "@/lib/actions/owner-kpis";
import { cn } from "@/lib/utils/cn";

export type RoutineRowView = { key: string; time: string; label: string; done: boolean };

/**
 * Today's routine, generated from config. A tick saves itself; it posts a
 * toggle instruction rather than a value (see SopChecklist for why).
 */
export function RoutineChecklist({
  date,
  rows,
  upcoming,
  current,
}: {
  date: string;
  rows: RoutineRowView[];
  upcoming?: { key: string; time: string; label: string; from?: string }[];
  /** Key of the block happening now, highlighted. */
  current?: string | null;
}) {
  const done = rows.filter((r) => r.done).length;
  const pct = rows.length ? Math.round((done / rows.length) * 100) : 0;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Progress value={pct} tone={pct === 100 ? "positive" : "accent"} className="flex-1" />
        <span className="shrink-0 text-[12px] tabular text-faint">
          {done}/{rows.length}
        </span>
      </div>
      <ul className="space-y-1">
        {rows.map((row) => {
          const id = `routine-${row.key}`;
          return (
            <li key={row.key}>
              <ActionForm action={toggleRoutineTickAction}>
                <input type="hidden" name="date" value={date} />
                <input type="hidden" name="key" value={row.key} />
                <div
                  className={cn(
                    "flex items-start gap-3 rounded-md px-2.5 py-2 transition-colors",
                    row.key === current && !row.done ? "bg-accent-soft" : "hover:bg-raised/50",
                  )}
                >
                  <Checkbox
                    id={id}
                    defaultChecked={row.done}
                    className="mt-0.5"
                    onCheckedChange={() =>
                      document.getElementById(id)?.closest("form")?.requestSubmit()
                    }
                  />
                  <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer select-none">
                    <span className="block text-[11.5px] tabular text-faint">{row.time}</span>
                    <span
                      className={cn(
                        "block text-[13.5px] leading-snug",
                        row.done ? "text-faint line-through" : "text-ink",
                      )}
                    >
                      {row.label}
                    </span>
                  </label>
                </div>
              </ActionForm>
            </li>
          );
        })}
      </ul>
      {upcoming && upcoming.length > 0 ? (
        <p className="px-2.5 text-[12px] leading-relaxed text-faint">
          Starts 4 Jan: {upcoming.map((u) => u.label).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
