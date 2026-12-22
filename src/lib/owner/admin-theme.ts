/** Admin day/night theme: shared names so the server layout and client agree. */
export type AdminTheme = "light" | "dark";
export const ADMIN_THEME_COOKIE = "tl_admin_theme";
export const ADMIN_THEME_STORAGE = "tl-admin-theme";
export const ADMIN_ROOT_ID = "admin-root";

export function parseAdminTheme(value: string | undefined | null): AdminTheme | null {
  return value === "light" || value === "dark" ? value : null;
}

/**
 * Runs before first paint when no cookie is set: uses a saved localStorage
 * choice, else the system preference, and writes the cookie so the next load
 * renders the right theme on the server.
 */
export const ADMIN_THEME_BOOT = `(function(){try{var s=localStorage.getItem("${ADMIN_THEME_STORAGE}");var t=s==="dark"||s==="light"?s:(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");var r=document.getElementById("${ADMIN_ROOT_ID}");if(r)r.setAttribute("data-theme",t);document.documentElement.setAttribute("data-theme",t);if(s)document.cookie="${ADMIN_THEME_COOKIE}="+t+";path=/;max-age=31536000;samesite=lax";}catch(e){}})();`;
