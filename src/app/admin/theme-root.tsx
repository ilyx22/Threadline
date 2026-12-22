"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";
import {
  ADMIN_ROOT_ID,
  ADMIN_THEME_COOKIE,
  ADMIN_THEME_STORAGE,
  type AdminTheme,
} from "@/lib/owner/admin-theme";

/**
 * Puts the admin theme class (and the day/night choice) on <html> while an
 * admin page is open, so dialogs, sheets and toasts rendered in portals match.
 * Removed again on leaving the admin.
 */
export function AdminThemeRoot() {
  React.useEffect(() => {
    const html = document.documentElement;
    const root = document.getElementById(ADMIN_ROOT_ID);
    html.classList.add("admin-theme");
    html.setAttribute("data-theme", root?.getAttribute("data-theme") ?? "light");
    return () => {
      html.classList.remove("admin-theme");
      html.removeAttribute("data-theme");
    };
  }, []);
  return null;
}

export function currentAdminTheme(): AdminTheme {
  return document.getElementById(ADMIN_ROOT_ID)?.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

/** Apply and remember a theme: both roots, localStorage, and a year-long cookie. */
export function setAdminTheme(theme: AdminTheme) {
  document.getElementById(ADMIN_ROOT_ID)?.setAttribute("data-theme", theme);
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem(ADMIN_THEME_STORAGE, theme);
  } catch {
    /* private mode: the cookie still carries it */
  }
  document.cookie = `${ADMIN_THEME_COOKIE}=${theme};path=/;max-age=31536000;samesite=lax`;
  window.dispatchEvent(new CustomEvent("admin-theme", { detail: theme }));
}

export function useAdminTheme(): [AdminTheme, () => void] {
  const [theme, setTheme] = React.useState<AdminTheme>("light");
  React.useEffect(() => {
    setTheme(currentAdminTheme());
    const on = (e: Event) => setTheme((e as CustomEvent<AdminTheme>).detail);
    window.addEventListener("admin-theme", on);
    return () => window.removeEventListener("admin-theme", on);
  }, []);
  const toggle = React.useCallback(() => setAdminTheme(currentAdminTheme() === "dark" ? "light" : "dark"), []);
  return [theme, toggle];
}

/** Sun/moon toggle for the header. */
export function ThemeToggle() {
  const [theme, toggle] = useAdminTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Switch to day mode" : "Switch to night mode"}
      title={dark ? "Day mode" : "Night mode"}
      className="grid size-10 place-items-center rounded-full border border-line bg-elevated text-muted shadow-sm transition-colors hover:text-ink"
    >
      {dark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
    </button>
  );
}
