import Link from "next/link";
import { TooltipProvider } from "@/components/ui/menu";
import { requireInternal } from "@/lib/auth/guard";
import { can } from "@/lib/auth/roles";
import { ADMIN_NAV } from "@/lib/navigation";
import { LogoLink } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { ROLE_META, metaOf } from "@/lib/domain/enums";
import { operatorQueue } from "@/lib/data/admin";
import { navBadges } from "@/lib/data/workday";
import { InboxWatch } from "./_components/inbox-watch";
import { logoutAction } from "@/lib/actions/auth";
import { AdminMobileNav, AdminSidebarNav, AdminUserMenu } from "./admin-nav";
import { AdminCommandMenu } from "./command-menu";
import { cookies } from "next/headers";
import { AdminThemeRoot, ThemeToggle } from "./theme-root";
import { ADMIN_ROOT_ID, ADMIN_THEME_BOOT, ADMIN_THEME_COOKIE, parseAdminTheme } from "@/lib/owner/admin-theme";
import "./admin-theme.css";

/**
 * Admin portal shell.
 *
 * Guarded by `requireInternal()` — a client role cannot reach any route beneath
 * this layout, and none of the admin repositories are imported by client routes.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireInternal("admin.view");
  const sales = can(admin.role, "acquisition.view");
  const [queue, counts] = await Promise.all([operatorQueue(), sales ? navBadges() : Promise.resolve({})]);
  const badges = { ...counts, ...(queue.total ? { queue: { text: String(queue.total), tone: "left" as const } } : {}) } as Awaited<ReturnType<typeof navBadges>>;

  const navKeys = ADMIN_NAV.filter((item) => can(admin.role, item.capability)).map((i) => i.key);
  const roleLabel = metaOf(ROLE_META, admin.role).label;
  // Day (default) or night. The cookie lets the server render the saved
  // choice, so there is no flash; with no cookie, a tiny script picks the
  // saved localStorage value or the system preference before first paint.
  const savedTheme = parseAdminTheme((await cookies()).get(ADMIN_THEME_COOKIE)?.value);

  async function logout() {
    "use server";
    await logoutAction();
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div id={ADMIN_ROOT_ID} data-theme={savedTheme ?? "light"} className="admin-theme min-h-dvh bg-base text-ink lg:pl-64">
        {savedTheme ? null : <script dangerouslySetInnerHTML={{ __html: ADMIN_THEME_BOOT }} />}
        <AdminThemeRoot />
        {sales ? <InboxWatch waiting={parseInt(badges.inbox?.text ?? "0", 10)} /> : null}
        {/* Sidebar on wide screens: grouped, labelled, always visible. */}
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-base lg:flex">
          <div className="flex h-16 shrink-0 items-center px-6">
            <LogoLink href="/admin" size="sm" suffix="Admin" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-2">
            <AdminSidebarNav navKeys={navKeys} badges={badges} />
          </div>
          <div className="px-6 py-4">
            <Link href="/app" className="text-[12.5px] text-faint transition-colors hover:text-muted">
              Client portal →
            </Link>
          </div>
        </aside>

        <header className="sticky top-0 z-30 bg-base/85 backdrop-blur-md">
          <div className="flex h-16 items-center gap-2 px-4 sm:gap-3 lg:px-8">
            <div className="flex min-w-0 shrink items-center gap-3 overflow-hidden lg:hidden">
              <LogoLink href="/admin" size="sm" suffix="Admin" />
            </div>
            <div className="hidden lg:block">
              <AdminCommandMenu navKeys={navKeys} canSearch={can(admin.role, "acquisition.view")} />
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
              <div className="lg:hidden">
                <AdminCommandMenu navKeys={navKeys} canSearch={can(admin.role, "acquisition.view")} />
              </div>
              <div className="lg:hidden">
                <AdminMobileNav navKeys={navKeys} badges={badges} />
              </div>
              <span className="hidden sm:inline-flex">
                <ThemeToggle />
              </span>
              <span className="hidden sm:inline-flex">
                <Badge tone="accent">{roleLabel}</Badge>
              </span>
              <AdminUserMenu
                name={admin.user.name}
                email={admin.user.email}
                avatarHue={admin.user.avatarHue}
                onLogout={logout}
              />
            </div>
          </div>
        </header>

        <main data-app-main className="px-4 py-6 sm:py-8 lg:px-8">
          <div className="mx-auto w-full max-w-[1280px]">{children}</div>
        </main>
      </div>
    </TooltipProvider>
  );
}
