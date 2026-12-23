import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { AdminThemeRoot } from "@/app/admin/theme-root";
import { ADMIN_ROOT_ID, ADMIN_THEME_BOOT, ADMIN_THEME_COOKIE, parseAdminTheme } from "@/lib/owner/admin-theme";
import "@/app/admin/admin-theme.css";

/** The same look as the client's own pages. */
export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const saved = parseAdminTheme((await cookies()).get(ADMIN_THEME_COOKIE)?.value);
  return (
    <div id={ADMIN_ROOT_ID} data-theme={saved ?? "light"} className="admin-theme min-h-dvh bg-base text-ink">
      {saved ? null : <script dangerouslySetInnerHTML={{ __html: ADMIN_THEME_BOOT }} />}
      <AdminThemeRoot />
      {children}
    </div>
  );
}
