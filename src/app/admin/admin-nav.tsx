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

/**
 * Admin navigation, grouped (Daily, Sales, Clients, Reference). Receives
 * permitted keys only — icon components cannot cross the server/client
 * boundary, so the definition is rebuilt here.
 *
 * Desktop: a fixed left sidebar. Phone and tablet: a menu button that opens
 * the same list in a sheet.
 */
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
  queueCount,
  onNavigate,
}: {
  navKeys: string[];
  queueCount: number;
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
                      "relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] font-medium transition-colors",
                      isActive ? "bg-raised text-ink" : "text-muted hover:bg-raised/60 hover:text-ink",
                    )}
                  >
                    {isActive ? (
                      <span
                        className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-accent"
                        aria-hidden
                      />
                    ) : null}
                    <Icon
                      className={cn("size-4 shrink-0", isActive ? "text-accent" : "text-faint")}
                      aria-hidden
                    />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.key === "queue" && queueCount > 0 ? (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[10.5px] tabular",
                          isActive ? "bg-accent-soft text-accent" : "bg-elevated text-faint",
                        )}
                      >
                        {queueCount}
                      </span>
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
              <p className="mb-1 px-2.5 text-[11px] font-medium uppercase tracking-wider text-ghost">
                {group.name}
              </p>
              {list}
            </div>
          );
        }
        // Weekly-or-less pages: collapsed unless one of them is open.
        const holdsActive = group.items.some((i) => i.key === active);
        return (
          <details key={group.name} open={holdsActive} className="group/more">
            <summary className="mb-1 flex cursor-pointer list-none items-center gap-1.5 rounded px-2.5 text-[11px] font-medium uppercase tracking-wider text-ghost hover:text-faint [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-3 transition-transform group-open/more:rotate-90" aria-hidden />
              More · {group.items.length}
            </summary>
            {list}
          </details>
        );
      })}
    </nav>
  );
}

/** Left sidebar list for wide screens. */
export function AdminSidebarNav({ navKeys, queueCount }: { navKeys: string[]; queueCount: number }) {
  return <NavList navKeys={navKeys} queueCount={queueCount} />;
}

/** Menu button + sheet for narrow screens; shows the current section's name. */
export function AdminMobileNav({ navKeys, queueCount }: { navKeys: string[]; queueCount: number }) {
  const [open, setOpen] = React.useState(false);
  const { activeItem } = useNavGroups(navKeys);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-2 rounded-md border border-line-strong bg-raised px-3 text-[13px] font-medium text-ink"
          aria-label="Open menu"
        >
          <Menu className="size-4" aria-hidden />
          <span className="max-w-[40vw] truncate">{activeItem?.label ?? "Menu"}</span>
        </button>
      </SheetTrigger>
      <SheetContent side="left" width="max-w-[300px]">
        <SheetHeader title="Admin" />
        <SheetBody>
          <NavList navKeys={navKeys} queueCount={queueCount} onNavigate={() => setOpen(false)} />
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
