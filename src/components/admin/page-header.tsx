import * as React from "react";
import { cn } from "@/lib/utils/cn";

/**
 * The one admin page header: small section label, serif title, one line of
 * context, and the page's actions on the right (primary action last).
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow ? <p className="text-eyebrow text-faint">{eyebrow}</p> : null}
        <h1 className={cn("text-section", eyebrow && "mt-1")}>{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
