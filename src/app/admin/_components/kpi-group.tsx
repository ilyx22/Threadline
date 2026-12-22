"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils/cn";

const STORE = "tl-kpi-groups";

function readStore(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

/**
 * A collapsible channel group on the KPIs page. Open/closed is remembered per
 * group in localStorage; with nothing saved, groups with something due today
 * start open. "Expand all / Collapse all" broadcasts an event.
 */
export function KpiGroup({
  id,
  title,
  summary,
  summaryTone,
  defaultOpen,
  style,
  children,
}: {
  id: string;
  title: string;
  summary: string;
  summaryTone: "positive" | "warning" | "negative" | "neutral";
  defaultOpen: boolean;
  style: React.CSSProperties;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(defaultOpen);

  const set = React.useCallback(
    (next: boolean) => {
      setOpen(next);
      try {
        localStorage.setItem(STORE, JSON.stringify({ ...readStore(), [id]: next }));
      } catch {
        /* ignore */
      }
    },
    [id],
  );

  React.useEffect(() => {
    const saved = readStore()[id];
    if (saved !== undefined) setOpen(saved);
    const onAll = (e: Event) => set((e as CustomEvent<boolean>).detail);
    window.addEventListener("kpi-groups", onAll);
    return () => window.removeEventListener("kpi-groups", onAll);
  }, [id, set]);

  const dot = {
    positive: "bg-positive",
    warning: "bg-warning",
    negative: "bg-negative",
    neutral: "bg-current opacity-40",
  }[summaryTone];

  return (
    <section className="rounded-[24px] p-2 sm:p-3" style={style} aria-labelledby={`grp-${id}`}>
      <button
        type="button"
        onClick={() => set(!open)}
        aria-expanded={open}
        aria-controls={`grp-body-${id}`}
        className="flex w-full items-center gap-3 rounded-[18px] px-3 py-2.5 text-left"
      >
        <span id={`grp-${id}`} className="font-serif text-[28px] leading-none">
          {title}
        </span>
        <span className="ml-1 hidden items-center gap-1.5 text-[13.5px] font-medium sm:inline-flex">
          <span className={cn("size-2 rounded-full", dot)} aria-hidden />
          {summary}
        </span>
        <ChevronDown className={cn("ml-auto size-5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <p className="px-3 pb-1 text-[13px] font-medium sm:hidden">{summary}</p>
      <div id={`grp-body-${id}`} hidden={!open} className="mt-2 grid gap-3 px-1 pb-1 xl:grid-cols-2">
        {children}
      </div>
    </section>
  );
}

export function ExpandAll() {
  const all = (v: boolean) => window.dispatchEvent(new CustomEvent("kpi-groups", { detail: v }));
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <button type="button" onClick={() => all(true)} className="rounded-full border border-line bg-elevated px-3 py-1.5 text-muted shadow-sm hover:text-ink">
        Expand all
      </button>
      <button type="button" onClick={() => all(false)} className="rounded-full border border-line bg-elevated px-3 py-1.5 text-muted shadow-sm hover:text-ink">
        Collapse all
      </button>
    </div>
  );
}
