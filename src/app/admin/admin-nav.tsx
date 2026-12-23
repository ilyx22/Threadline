"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, KeyRound, LogOut, Menu } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Avatar } from "@/components/ui/data";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTrigger } from "@/components/ui/dialog";
import { ADMIN_NAV, ADMIN_NAV_GROUPS, activeNavKey } from "@/lib/navigation";
import type { NavBadges } from "@/lib/data/workday";
import { ThemeToggle } from "./theme-root";

/**
 * Admin navigation: now, the daily sales methods, everything else, and More.
 * Receives
 * permitted keys only — icon components cannot cross the server/client
 * boundary, so the definition is rebuilt here.
 *
 * Desktop: a fixed left sidebar. Phone and tablet: a menu button that opens
 * the same list in a sheet.
 */
const BADGE = {
  urgent: "bg-negative text-on-ink",
  new: "bg-accent text-on-accent",
  left: "bg-raised text-ink",
  done: "bg-positive-soft text-positive",
} as const;

function useNavGroups(navKeys: string[]) {
  const pathname = usePathname();
  const items = React.useMemo(() => ADMIN_NAV.filter((i) => navKeys.includes(i.key)), [navKeys]);
  const active = activeNavKey(pathname, items);
  const groups = ADMIN_NAV_GROUPS.map((g) => ({ name: g, items: items.filter((i) => i.group === g) })).filter(
    (g) => g.items.length > 0,
  );
  return { groups, active, activeItem: items.find((i) => i.key === active) };
}

function NavList({
  navKeys,
  badges,
  onNavigate,
}: {
  navKeys: string[];
  badges: NavBadges;
  onNavigate?: () => void;
}) {
  const { groups, active } = useNavGroups(navKeys);
  return (
    <nav aria-label="Admin" className="space-y-5">
      {groups.map((group) => {
        const list = (
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const isActive = item.key === active;
              const Icon = item.icon;
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "relative flex items-center gap-2.5 rounded-full px-3.5 py-2 text-[14px] font-medium transition-colors",
                      isActive ? "bg-elevated text-ink shadow-sm" : "text-muted hover:bg-elevated/60 hover:text-ink",
                    )}
                  >
                    <Icon
                      className={cn("size-4 shrink-0", isActive ? "text-accent" : "text-faint")}
                      aria-hidden
                    />
                    <span className="flex-1 truncate">{item.label}</span>
                    {badges[item.key] ? (
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular", BADGE[badges[item.key]!.tone])}>{badges[item.key]!.text}</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        );
        if (group.name !== "More") {
          return (
            <div key={group.name}>
              {group.name === "Now" ? null : <p className="mb-1.5 px-3.5 text-[12.5px] text-faint">{group.name}</p>}
              {list}
            </div>
          );
        }
        // Weekly-or-less pages: collapsed unless one of them is open.
        const holdsActive = group.items.some((i) => i.key === active);
        return (
          <details key={group.name} open={holdsActive} className="group/more">
            <summary className="mb-1.5 flex cursor-pointer list-none items-center gap-1.5 rounded px-3.5 text-[12.5px] text-faint hover:text-ink [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-3 transition-transform group-open/more:rotate-90" aria-hidden />
              More
            </summary>
            {list}
          </details>
        );
      })}
    </nav>
  );
}

/** Left sidebar list for wide screens. */
export function AdminSidebarNav({ navKeys, badges }: { navKeys: string[]; badges: NavBadges }) {
  return <NavList navKeys={navKeys} badges={badges} />;
}

/** Menu button + sheet for narrow screens; shows the current section's name. */
export function AdminMobileNav({ navKeys, badges }: { navKeys: string[]; badges: NavBadges }) {
  const [open, setOpen] = React.useState(false);
  const { activeItem } = useNavGroups(navKeys);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink shadow-sm"
          aria-label="Open menu"
        >
          <Menu className="size-4" aria-hidden />
          <span className="hidden max-w-[30vw] truncate sm:inline">{activeItem?.label ?? "Menu"}</span>
        </button>
      </SheetTrigger>
      <SheetContent side="left" width="max-w-[300px]">
        <SheetHeader title="Admin" />
        <SheetBody>
          <NavList navKeys={navKeys} badges={badges} onNavigate={() => setOpen(false)} />
          <div className="mt-6 flex items-center gap-3 px-3.5">
            <ThemeToggle />
            <span className="text-[13px] text-muted">Day / night</span>
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

export function AdminUserMenu({
  name,
  email,
  avatarHue,
  onLogout,
}: {
  name: string;
  email: string;
  avatarHue: number;
  onLogout: () => Promise<void>;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="rounded-full transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          aria-label="Account menu"
        >
          <Avatar name={name} hue={avatarHue} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <div className="px-2.5 pb-2 pt-1.5">
          <p className="truncate text-[13px] font-medium text-ink">{name}</p>
          <p className="truncate text-[11px] text-faint">{email}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild icon={KeyRound}>
          <Link href="/account">Account security</Link>
        </DropdownMenuItem>
        <DropdownMenuItem icon={LogOut} destructive onSelect={() => void onLogout()}>
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
