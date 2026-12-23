"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { ThemeToggle } from "@/app/admin/theme-root";
import { LogoLink } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/data";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/menu";
import { clientMenu, clientNav } from "@/lib/navigation";
import { cn } from "@/lib/utils/cn";

/**
 * The frame around every client page: four big tabs, at the bottom on a phone
 * and at the top on a computer. Everything used less often is under their name.
 */
export function ClientShell({ slug, navKeys, menuKeys, counts, user, orgs, onLogout, children }: { slug: string; navKeys: string[]; menuKeys: string[]; counts: Record<string, number>; user: { name: string; email: string; avatarHue: number }; orgs: { slug: string; name: string }[]; onLogout: () => Promise<void>; children: React.ReactNode }) {
  const pathname = usePathname();
  const items = clientNav(slug).filter((i) => navKeys.includes(i.key));
  const menu = clientMenu(slug).filter((i) => menuKeys.includes(i.key));
  const home = `/app/${slug}`;
  // Older pages have no tab, so none is lit there.
  const on = (href: string) => pathname === href || (href !== home && pathname.startsWith(`${href}/`));
  return (
    <>
      <header className="sticky top-0 z-30 bg-base/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-[1080px] items-center gap-4 px-4 sm:px-6">
          <LogoLink href={home} size="sm" />
          <nav aria-label="Main" className="mx-auto hidden gap-1 sm:flex">
            {items.map((i) => (
              <Link key={i.key} href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn("inline-flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-medium transition-colors", on(i.href) ? "bg-ink text-on-ink" : "text-ink hover:bg-elevated")}>
                {i.label}
                {counts[i.key] ? <span className={cn("rounded-full px-2 py-0.5 text-[12.5px] tabular", on(i.href) ? "bg-elevated text-ink" : "bg-accent text-on-accent")}>{counts[i.key]}</span> : null}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2.5 sm:ml-0">
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="Your account" className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  <Avatar name={user.name} hue={user.avatarHue} size="md" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <div className="px-2.5 pb-2 pt-1.5">
                  <p className="truncate text-[14px] font-medium text-ink">{user.name}</p>
                  <p className="truncate text-[12.5px] text-faint">{user.email}</p>
                </div>
                <DropdownMenuSeparator />
                {menu.map((m) => (
                  <DropdownMenuItem key={m.key} asChild>
                    <Link href={m.href}>{m.label}</Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem asChild>
                  <Link href="/account">Password and security</Link>
                </DropdownMenuItem>
                {orgs.length > 1 ? (
                  <>
                    <DropdownMenuSeparator />
                    {orgs.filter((o) => o.slug !== slug).map((o) => (
                      <DropdownMenuItem key={o.slug} asChild>
                        <Link href={`/app/${o.slug}`}>Switch to {o.name}</Link>
                      </DropdownMenuItem>
                    ))}
                  </>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem icon={LogOut} onSelect={() => void onLogout()}>
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      <main data-app-main className="mx-auto w-full max-w-[1080px] px-4 pb-32 pt-4 sm:px-6 sm:pb-16 sm:pt-8">
        {children}
      </main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-elevated pb-[env(safe-area-inset-bottom)] sm:hidden">
        <ul className="mx-auto flex max-w-[480px]">
          {items.map((i) => {
            const Icon = i.icon;
            return (
              <li key={i.key} className="flex-1">
                <Link href={i.href} aria-current={on(i.href) ? "page" : undefined} className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[13px] font-medium", on(i.href) ? "text-accent" : "text-faint")}>
                  <Icon className="size-5" aria-hidden />
                  {i.label}
                  {counts[i.key] ? <span className="absolute left-1/2 top-1.5 ml-2 rounded-full bg-accent px-1.5 text-[11.5px] tabular text-on-accent">{counts[i.key]}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
