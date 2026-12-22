import Link from "next/link";
import { TooltipProvider } from "@/components/ui/menu";
import { requireInternal } from "@/lib/auth/guard";
import { can } from "@/lib/auth/roles";
import { ADMIN_NAV } from "@/lib/navigation";
import { LogoLink } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { ROLE_META, metaOf } from "@/lib/domain/enums";
import { operatorQueue } from "@/lib/data/admin";
import { logoutAction } from "@/lib/actions/auth";
import { AdminMobileNav, AdminSidebarNav, AdminUserMenu } from "./admin-nav";
import { AdminCommandMenu } from "./command-menu";

/**
 * Admin portal shell.
 *
 * Guarded by `requireInternal()` — a client role cannot reach any route beneath
 * this layout, and none of the admin repositories are imported by client routes.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireInternal("admin.view");
  const queue = await operatorQueue();

  const navKeys = ADMIN_NAV.filter((item) => can(admin.role, item.capability)).map((i) => i.key);
  const roleLabel = metaOf(ROLE_META, admin.role).label;

  async function logout() {
    "use server";
    await logoutAction();
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div className="min-h-dvh lg:pl-60">
        {/* Sidebar on wide screens: grouped, labelled, always visible. */}
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-line bg-surface lg:flex">
          <div className="flex h-14 shrink-0 items-center px-5">
            <LogoLink href="/admin" size="sm" suffix="Admin" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-2">
            <AdminSidebarNav navKeys={navKeys} queueCount={queue.total} />
          </div>
          <div className="border-t border-line px-5 py-3">
            <Link href="/app" className="text-[12.5px] text-faint transition-colors hover:text-muted">
              Client portal →
            </Link>
          </div>
        </aside>

        <header className="sticky top-0 z-30 border-b border-line bg-base/90 backdrop-blur-md">
          <div className="flex h-14 items-center gap-3 px-4 lg:px-8">
            <div className="flex items-center gap-3 lg:hidden">
              <LogoLink href="/admin" size="sm" suffix="Admin" />
            </div>
            <div className="hidden lg:block">
              <AdminCommandMenu navKeys={navKeys} canSearch={can(admin.role, "acquisition.view")} />
            </div>
            <div className="ml-auto flex items-center gap-3">
              <div className="lg:hidden">
                <AdminCommandMenu navKeys={navKeys} canSearch={can(admin.role, "acquisition.view")} />
              </div>
              <div className="lg:hidden">
                <AdminMobileNav navKeys={navKeys} queueCount={queue.total} />
              </div>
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
