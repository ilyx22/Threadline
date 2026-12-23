"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, FileText, Loader2, Moon, PenLine, Plus, Search, Send, Sun } from "lucide-react";
import { useAdminTheme } from "./theme-root";
import { cn } from "@/lib/utils/cn";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/data";
import { ADMIN_NAV } from "@/lib/navigation";
import { KPIS } from "@/lib/owner/kpis";
import { adminSearchAction } from "@/lib/actions/owner-kpis";

type Row = {
  key: string;
  label: string;
  group: string;
  href: string;
  /** An action that runs instead of navigating (e.g. switching day/night). */
  run?: () => void;
  icon?: React.ElementType;
  subtitle?: string;
  keywords?: string;
};

/**
 * Admin command menu (Ctrl/Cmd+K): jump to any page, log a KPI, add a
 * prospect, open an SOP, or find a prospect or client by name.
 */
export function AdminCommandMenu({ navKeys, canSearch }: { navKeys: string[]; canSearch: boolean }) {
  const router = useRouter();
  const [theme, toggleTheme] = useAdminTheme();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<Row[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [index, setIndex] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);

  const targets = React.useMemo<Row[]>(() => {
    const has = (k: string) => navKeys.includes(k);
    const actions: Row[] = [];
    if (has("prospects")) actions.push({ key: "a-prospect", label: "Add prospect", group: "Actions", href: "/admin/prospects?new=1", icon: Plus, keywords: "new create lead" });
    if (has("prospects")) actions.push({ key: "a-ig", label: "Instagram: message today's people", group: "Actions", href: "/admin/sales/instagram", icon: Send, keywords: "dm batch opener import csv sweep" });
    if (has("inbox")) actions.push({ key: "a-log", label: "Log a reply", group: "Actions", href: "/admin/inbox?log=1", icon: PenLine, keywords: "someone replied linkedin answer" });
    if (has("kpis")) {
      actions.push({ key: "a-kpis", label: "Enter today's numbers", group: "Actions", href: "/admin/kpis", icon: PenLine, keywords: "log kpi numbers" });
      for (const k of KPIS)
        actions.push({ key: `k-${k.key}`, label: `Log ${k.label}`, group: "Log a KPI", href: `/admin/kpis#${k.key}`, icon: PenLine, keywords: `kpi ${k.group}` });
    }
    if (has("sops"))
      actions.push({ key: "s-ig", label: "SOP: Instagram DMs + email replies", group: "Actions", href: "/admin/sops/instagram-dms-email-replies", icon: FileText, keywords: "sop dm opener reply template email" });
    const pages: Row[] = ADMIN_NAV.filter((i) => has(i.key)).map((i) => ({
      key: `p-${i.key}`,
      label: i.label,
      group: "Go to",
      href: i.href,
      icon: i.icon,
    }));
    actions.push({
      key: "a-theme",
      label: theme === "dark" ? "Switch to day mode" : "Switch to night mode",
      group: "Actions",
      href: "#",
      run: toggleTheme,
      icon: theme === "dark" ? Sun : Moon,
      keywords: "theme dark light night day mode",
    });
    return [...actions, ...pages];
  }, [navKeys, theme, toggleTheme]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  React.useEffect(() => {
    if (!open || !canSearch) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const found = await adminSearchAction(q);
        setResults(found.map((r) => ({ key: `r-${r.id}`, label: r.title, group: r.group, href: r.href, subtitle: r.subtitle })));
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [query, open, canSearch]);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setIndex(0);
    }
  }, [open]);

  const rows = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    // With no query, show actions and pages but not the long "Log a KPI" list.
    const base = q
      ? targets.filter((t) => `${t.label} ${t.keywords ?? ""} ${t.group}`.toLowerCase().includes(q))
      : targets.filter((t) => t.group !== "Log a KPI");
    return [...base, ...results];
  }, [query, targets, results]);

  React.useEffect(() => setIndex(0), [rows.length]);

  const go = (row: Row) => {
    setOpen(false);
    if (row.run) row.run();
    else router.push(row.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = rows[index];
      if (row) go(row);
    }
  };

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-row="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  let lastGroup = "";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-elevated px-4 shadow-sm text-[12.5px] text-faint transition-colors hover:border-line-strong hover:text-muted sm:min-w-[260px]"
        aria-label="Search and quick actions"
      >
        <Search className="size-4" aria-hidden />
        <span className="hidden sm:inline">Search, jump or log…</span>
        <Kbd className="ml-auto hidden sm:inline-flex">Ctrl K</Kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg" hideClose className="top-[15%] translate-y-0 p-0">
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="size-4 shrink-0 text-faint" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Type a page, a KPI, or a prospect's name"
              aria-label="Search"
              className="h-12 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ghost"
            />
            {searching ? <Loader2 className="size-4 animate-spin text-faint" aria-hidden /> : null}
          </div>
          <div ref={listRef} className="max-h-[min(26rem,60dvh)] overflow-y-auto p-2">
            {rows.length === 0 ? (
              <p className="px-3 py-8 text-center text-[13px] text-faint">Nothing matched. Try a company name or a page.</p>
            ) : (
              rows.map((row, i) => {
                const showGroup = row.group !== lastGroup;
                lastGroup = row.group;
                const Icon = row.icon;
                return (
                  <React.Fragment key={row.key}>
                    {showGroup ? <p className="text-eyebrow px-3 pb-1 pt-3 text-ghost first:pt-1">{row.group}</p> : null}
                    <button
                      type="button"
                      data-row={i}
                      onMouseEnter={() => setIndex(i)}
                      onClick={() => go(row)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-[13px] transition-colors",
                        i === index ? "bg-raised text-ink" : "text-muted",
                      )}
                    >
                      {Icon ? <Icon className="size-3.5 shrink-0 text-faint" aria-hidden /> : null}
                      <span className="flex-1 truncate">{row.label}</span>
                      {row.subtitle ? <span className="shrink-0 text-[11px] text-ghost">{row.subtitle}</span> : null}
                      {i === index ? <CornerDownLeft className="size-3 shrink-0 text-ghost" aria-hidden /> : null}
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>
          <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-ghost">
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> move
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>↵</Kbd> open
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>esc</Kbd> close
            </span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
