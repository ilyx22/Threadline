import {
  AtSign,
  Phone,
  Clock,
  BarChart3,
  Boxes,
  Brain,
  Building2,
  Calendar,
  ClipboardList,
  FileText,
  Flag,
  FolderOpen,
  Gauge,
  Activity,
  Grid2X2,
  BadgeCheck,
  Home,
  Inbox,
  Mic,
  LifeBuoy,
  Library,
  Lightbulb,
  Users,
  Radar,
  Route,
  ScrollText,
  Send,
  Settings,
  Signal,
  Sparkles,
  Stethoscope,
  Telescope,
  Video,
  Workflow, Timer, ListChecks, BookOpen } from "lucide-react";
import type { Capability } from "@/lib/auth/roles";

/**
 * Navigation definitions.
 *
 * One system, two experiences. Both are the same application, the same database
 * and the same tenancy — what differs is how much of the kitchen is on show.
 *
 * - `operatorNav` is the full loop: research, signals, cycles, the board, the
 *   pipeline. Threadline staff work here.
 * - `clientNav` is deliberately smaller. A client should open Threadline, see
 *   what needs them, do it, and close it again. Everything else is status.
 *
 * Each entry declares the capability required to see it, and the same capability
 * is enforced server-side on the route. Hiding an item is never the control —
 * `src/lib/auth/visibility.test.ts` asserts that the routes deny as well.
 */

export type Surface = "client" | "operator";

export type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: React.ElementType;
  capability: Capability;
  /** Sub-navigation rendered as tabs inside the section. */
  children?: { key: string; label: string; href: string; capability: Capability }[];
};

export function operatorNav(slug: string): NavItem[] {
  const base = `/app/${slug}`;
  return [
    {
      key: "home",
      label: "Home",
      href: base,
      icon: Home,
      capability: "workspace.view",
    },
    {
      key: "intelligence",
      label: "Intelligence",
      href: `${base}/intelligence`,
      icon: Brain,
      capability: "brain.view",
      children: [
        { key: "brain", label: "Brand Brain", href: `${base}/intelligence`, capability: "brain.view" },
        {
          key: "runs",
          label: "Intelligence",
          href: `${base}/intelligence/runs`,
          capability: "research.view",
        },
        {
          key: "diagnosis",
          label: "Diagnosis",
          href: `${base}/intelligence/diagnosis`,
          capability: "diagnosis.view",
        },
        { key: "radar", label: "Market Radar", href: `${base}/intelligence/radar`, capability: "research.view" },
        { key: "signals", label: "Signals", href: `${base}/intelligence/signals`, capability: "signals.view" },
      ],
    },
    {
      key: "create",
      label: "Create",
      href: `${base}/create`,
      icon: Lightbulb,
      capability: "ideas.view",
      children: [
        { key: "ideas", label: "Ideas", href: `${base}/create`, capability: "ideas.view" },
        { key: "scripts", label: "Scripts", href: `${base}/create/scripts`, capability: "scripts.view" },
      ],
    },
    {
      key: "production",
      label: "Production",
      href: `${base}/production`,
      icon: Video,
      capability: "production.view",
      children: [
        { key: "board", label: "Board", href: `${base}/production`, capability: "production.view" },
        {
          key: "recording",
          label: "Recording Room",
          href: `${base}/production/recording`,
          capability: "recording.view",
        },
        {
          key: "packaging",
          label: "Packaging",
          href: `${base}/production/packaging`,
          capability: "distribution.view",
        },
      ],
    },
    {
      key: "distribution",
      label: "Distribution",
      href: `${base}/distribution`,
      icon: Send,
      capability: "distribution.view",
    },
    {
      key: "performance",
      label: "Performance",
      href: `${base}/performance`,
      icon: BarChart3,
      capability: "performance.view",
      children: [
        { key: "overview", label: "Overview", href: `${base}/performance`, capability: "performance.view" },
        {
          key: "attribution",
          label: "Attribution",
          href: `${base}/performance/attribution`,
          capability: "attribution.manage",
        },
        { key: "proof", label: "Proof", href: `${base}/performance/proof`, capability: "proof.view" },
        { key: "learning", label: "Learning", href: `${base}/learning`, capability: "learning.view" },
        { key: "reports", label: "Reports", href: `${base}/reports`, capability: "reports.view" },
      ],
    },
    {
      key: "pipeline",
      label: "Pipeline",
      href: `${base}/pipeline`,
      icon: Workflow,
      capability: "pipeline.view",
    },
    {
      key: "library",
      label: "Library",
      href: `${base}/library`,
      icon: FolderOpen,
      capability: "library.view",
    },
    {
      key: "effort",
      label: "Time",
      href: `${base}/effort`,
      icon: Clock,
      capability: "workspace.view",
    },
    {
      key: "settings",
      label: "Settings",
      href: `${base}/settings`,
      icon: Settings,
      capability: "workspace.view",
      children: [
        { key: "workspace", label: "Workspace", href: `${base}/settings`, capability: "workspace.view" },
        { key: "members", label: "Members", href: `${base}/settings/members`, capability: "workspace.view" },
        {
          key: "integrations",
          label: "Integrations",
          href: `${base}/settings/integrations`,
          capability: "workspace.view",
        },
        { key: "billing", label: "Billing", href: `${base}/settings/billing`, capability: "billing.view" },
      ],
    },
  ];
}

/** The client's four pages. Everything else they can open sits in the account menu. */
export function clientNav(slug: string): NavItem[] {
  const base = `/app/${slug}`;
  return [
    { key: "home", label: "Home", href: base, icon: Home, capability: "workspace.view" },
    { key: "watch", label: "Watch", href: `${base}/watch`, icon: Video, capability: "production.view" },
    { key: "film", label: "Film", href: `${base}/film`, icon: Mic, capability: "recording.view" },
    { key: "results", label: "Results", href: `${base}/results`, icon: BarChart3, capability: "performance.view" },
  ];
}

/** The client's account menu. */
export function clientMenu(slug: string): { key: string; label: string; href: string; capability: Capability }[] {
  const base = `/app/${slug}`;
  return [
    { key: "reports", label: "Monthly reports", href: `${base}/reports`, capability: "reports.view" },
    { key: "billing", label: "Payments", href: `${base}/settings/billing`, capability: "billing.view" },
    { key: "members", label: "People on your team", href: `${base}/settings/members`, capability: "workspace.view" },
    { key: "settings", label: "Settings", href: `${base}/settings`, capability: "workspace.view" },
    { key: "help", label: "Get help", href: `${base}/help`, capability: "workspace.view" },
  ];
}

/**
 * What an editor sees: the working menu clients used before December 2026.
 * Clients keep every one of these pages by URL, with the same permissions.
 */
export function teamNav(slug: string): NavItem[] {
  const base = `/app/${slug}`;
  return [
    {
      key: "home",
      label: "This week",
      href: base,
      icon: Home,
      capability: "workspace.view",
    },
    {
      // Installation was reachable only from This week and Recording → Your
      // setup; clients looking for "what's left to set up" had no direct way in.
      key: "install",
      label: "Getting set up",
      href: `${base}/install`,
      icon: ListChecks,
      capability: "workspace.view",
    },
    {
      key: "recording",
      label: "Recording",
      href: `${base}/production/recording`,
      icon: Mic,
      capability: "recording.view",
      children: [
        {
          key: "room",
          label: "Recording Room",
          href: `${base}/production/recording`,
          capability: "recording.view",
        },
        {
          key: "setup",
          label: "Your setup",
          href: `${base}/install/recording`,
          capability: "recording.view",
        },
      ],
    },
    {
      key: "approvals",
      label: "Approvals",
      href: `${base}/approvals`,
      icon: BadgeCheck,
      capability: "workspace.view",
    },
    {
      key: "effort",
      label: "Your time",
      href: `${base}/effort`,
      icon: Clock,
      capability: "workspace.view",
    },
    {
      key: "help",
      label: "Help",
      href: `${base}/help`,
      icon: LifeBuoy,
      capability: "workspace.view",
    },
    {
      key: "content",
      label: "Content",
      href: `${base}/production`,
      icon: Video,
      capability: "production.view",
      children: [
        { key: "board", label: "In production", href: `${base}/production`, capability: "production.view" },
        {
          key: "distribution",
          label: "Scheduled",
          href: `${base}/distribution`,
          capability: "distribution.view",
        },
        { key: "library", label: "Library", href: `${base}/library`, capability: "library.view" },
      ],
    },
    {
      key: "intelligence",
      label: "Intelligence",
      href: `${base}/intelligence/runs`,
      icon: Telescope,
      capability: "workspace.view",
      children: [
        {
          key: "briefs",
          label: "Briefs",
          href: `${base}/intelligence/runs`,
          capability: "workspace.view",
        },
        {
          key: "diagnosis",
          label: "Diagnosis",
          href: `${base}/intelligence/diagnosis`,
          capability: "diagnosis.view",
        },
        { key: "brain", label: "Brand Brain", href: `${base}/intelligence`, capability: "brain.view" },
      ],
    },
    {
      key: "results",
      label: "Results",
      href: `${base}/performance`,
      icon: BarChart3,
      capability: "performance.view",
      children: [
        {
          key: "learning",
          label: "What we are learning",
          href: `${base}/learning`,
          capability: "learning.view",
        },
        { key: "overview", label: "Overview", href: `${base}/performance`, capability: "performance.view" },
        { key: "proof", label: "Proof", href: `${base}/performance/proof`, capability: "proof.view" },
        { key: "pipeline", label: "Pipeline", href: `${base}/pipeline`, capability: "pipeline.view" },
      ],
    },
    {
      key: "reports",
      label: "Reports",
      href: `${base}/reports`,
      icon: FileText,
      capability: "reports.view",
    },
    {
      key: "settings",
      label: "Settings",
      href: `${base}/settings`,
      icon: Settings,
      capability: "workspace.view",
      children: [
        { key: "workspace", label: "Workspace", href: `${base}/settings`, capability: "workspace.view" },
        { key: "members", label: "People", href: `${base}/settings/members`, capability: "workspace.view" },
        {
          key: "access",
          label: "Access",
          href: `${base}/settings/integrations`,
          capability: "workspace.view",
        },
        { key: "billing", label: "Billing", href: `${base}/settings/billing`, capability: "billing.view" },
      ],
    },
  ];
}

/** The nav for a surface. The one place the two experiences diverge. */
export function workspaceNav(slug: string, surface: Surface): NavItem[] {
  return surface === "operator" ? operatorNav(slug) : teamNav(slug);
}

/** Secondary destinations reachable from the top bar rather than the sidebar. */
export function clientQuickNav(slug: string) {
  return [
    { key: "tasks", label: "Tasks", href: `/app/${slug}/tasks`, icon: ClipboardList },
    { key: "reports", label: "Reports", href: `/app/${slug}/reports`, icon: FileText },
  ];
}

/**
 * The admin portal: Threadline running Threadline.
 *
 * Ordered by the operating day rather than by module. Today first, because the
 * question the founder opens the app with is "what matters now"; then the three
 * lanes that answer it — the market hypothesis being sold against, the
 * prospects moving through it, and the arithmetic that says how much activity
 * the target actually requires. Client delivery follows, because it is work
 * that already exists rather than work that has to be created.
 */
/**
 * Admin sections, in sidebar order. "More" holds pages used weekly or less; it
 * is collapsed unless one of its pages is open. Nothing was removed: every
 * route is still here and in the command menu (Ctrl+K).
 */
export const ADMIN_NAV_GROUPS = ["Now", "Sales, every day", "Everything else", "More"] as const;
export type AdminNavGroup = (typeof ADMIN_NAV_GROUPS)[number];

/** Only what is used every day sits outside More. Every other page is still one click away. */
export const ADMIN_NAV: (NavItem & { group: AdminNavGroup })[] = [
  { key: "today", label: "Today", href: "/admin", icon: Gauge, capability: "admin.view", group: "Now" },
  { key: "inbox", label: "Inbox", href: "/admin/inbox", icon: Inbox, capability: "acquisition.view", group: "Now" },

  { key: "dream100", label: "Dream 100", href: "/admin/sales/dream-100", icon: Video, capability: "acquisition.view", group: "Sales, every day" },
  { key: "instagram", label: "Instagram", href: "/admin/sales/instagram", icon: AtSign, capability: "acquisition.view", group: "Sales, every day" },
  { key: "linkedin", label: "LinkedIn", href: "/admin/sales/linkedin", icon: Users, capability: "acquisition.view", group: "Sales, every day" },
  { key: "calls", label: "Cold calls", href: "/admin/sales/cold-calls", icon: Phone, capability: "acquisition.view", group: "Sales, every day" },
  { key: "email", label: "Cold email", href: "/admin/sales/cold-email", icon: Send, capability: "acquisition.view", group: "Sales, every day" },

  { key: "leads", label: "Leads", href: "/admin/leads", icon: Flag, capability: "admin.applications", group: "Everything else" },
  { key: "content", label: "Content", href: "/admin/content", icon: Mic, capability: "acquisition.view", group: "Everything else" },
  { key: "clients", label: "Clients", href: "/admin/clients", icon: Building2, capability: "admin.clients.manage", group: "Everything else" },
  { key: "kpis", label: "Numbers", href: "/admin/kpis", icon: ListChecks, capability: "acquisition.view", group: "Everything else" },

  { key: "copy-check", label: "Check my words", href: "/admin/copy-check", icon: BadgeCheck, capability: "acquisition.view", group: "More" },
  { key: "due", label: "Everything due", href: "/admin/due", icon: Clock, capability: "acquisition.view", group: "More" },
  { key: "prospects", label: "All prospects", href: "/admin/prospects", icon: Route, capability: "acquisition.view", group: "More" },
  { key: "applications", label: "All applications", href: "/admin/applications", icon: FileText, capability: "admin.applications", group: "More" },
  { key: "calendar", label: "Calendar", href: "/admin/calendar", icon: Calendar, capability: "acquisition.view", group: "More" },
  { key: "sops", label: "Guides", href: "/admin/sops", icon: ClipboardList, capability: "admin.sops", group: "More" },
  { key: "scripts", label: "Call scripts", href: "/admin/scripts", icon: ScrollText, capability: "admin.sops", group: "More" },
  { key: "acquisition", label: "Plan and rates", href: "/admin/acquisition", icon: Signal, capability: "acquisition.view", group: "More" },
  { key: "queue", label: "Client work due", href: "/admin/queue", icon: Workflow, capability: "admin.view", group: "More" },
  { key: "delivery", label: "Delivery load", href: "/admin/delivery", icon: Timer, capability: "admin.view", group: "More" },
  { key: "support", label: "Support", href: "/admin/support", icon: LifeBuoy, capability: "admin.support", group: "More" },
  { key: "metrics", label: "Business metrics", href: "/admin/metrics", icon: BarChart3, capability: "admin.metrics", group: "More" },
  { key: "market", label: "Markets", href: "/admin/market", icon: Telescope, capability: "acquisition.view", group: "More" },
  { key: "research", label: "Research", href: "/admin/research", icon: Library, capability: "corpus.manage", group: "More" },
  { key: "knowledge", label: "Knowledge", href: "/admin/knowledge", icon: BookOpen, capability: "admin.sops", group: "More" },
  { key: "system", label: "System", href: "/admin/system", icon: Activity, capability: "admin.view", group: "More" },
];

/**
 * Determine the active nav key from a pathname. Longest-prefix wins so
 * `/production/recording` highlights Production, not Home.
 */
export function activeNavKey(pathname: string, items: NavItem[]): string {
  let best = items[0]?.key ?? "";
  let bestLength = -1;

  for (const item of items) {
    const candidates = [item.href, ...(item.children?.map((c) => c.href) ?? [])];
    for (const href of candidates) {
      if (pathname === href || pathname.startsWith(href + "/")) {
        if (href.length > bestLength) {
          bestLength = href.length;
          best = item.key;
        }
      }
    }
  }
  return best;
}

export function activeChildHref(pathname: string, item: NavItem): string {
  if (!item.children) return item.href;
  let best = item.children[0]?.href ?? item.href;
  let bestLength = -1;
  for (const child of item.children) {
    if (pathname === child.href || pathname.startsWith(child.href + "/")) {
      if (child.href.length > bestLength) {
        bestLength = child.href.length;
        best = child.href;
      }
    }
  }
  return best;
}

/**
 * Command menu entries, built from the same definitions so nothing drifts.
 *
 * Takes the surface, so a client's command menu cannot navigate to an operator
 * route — which would put them on a page the server then denies, and make the
 * product feel broken rather than curated.
 */
export function commandTargets(slug: string, surface: Surface = "operator") {
  const base = `/app/${slug}`;
  if (surface === "client") {
    return [
      { label: "Home", href: base, icon: Home, group: "Navigate" },
      { label: "Watch", href: `${base}/watch`, icon: Video, group: "Navigate" },
      { label: "Film", href: `${base}/film`, icon: Mic, group: "Navigate" },
      { label: "Results", href: `${base}/results`, icon: BarChart3, group: "Navigate" },
      { label: "Recording Room", href: `${base}/production/recording`, icon: Video, group: "Navigate" },
      { label: "Approvals", href: `${base}/approvals`, icon: BadgeCheck, group: "Navigate" },
      { label: "Content", href: `${base}/production`, icon: Grid2X2, group: "Navigate" },
      { label: "Scheduled", href: `${base}/distribution`, icon: Calendar, group: "Navigate" },
      { label: "Library", href: `${base}/library`, icon: FolderOpen, group: "Navigate" },
      { label: "Intelligence briefs", href: `${base}/intelligence/runs`, icon: Telescope, group: "Navigate" },
      { label: "Diagnosis", href: `${base}/intelligence/diagnosis`, icon: Stethoscope, group: "Navigate" },
      { label: "Brand Brain", href: `${base}/intelligence`, icon: Brain, group: "Navigate" },
      { label: "Results", href: `${base}/performance`, icon: BarChart3, group: "Navigate" },
      { label: "Proof", href: `${base}/performance/proof`, icon: Gauge, group: "Navigate" },
      { label: "Pipeline", href: `${base}/pipeline`, icon: Workflow, group: "Navigate" },
      { label: "Reports", href: `${base}/reports`, icon: FileText, group: "Navigate" },
      { label: "Tasks", href: `${base}/tasks`, icon: ClipboardList, group: "Navigate" },
      { label: "Recording setup", href: `${base}/install/recording`, icon: Mic, group: "Navigate" },
      { label: "Installation", href: `${base}/install`, icon: Flag, group: "Navigate" },
      { label: "Settings", href: `${base}/settings`, icon: Settings, group: "Navigate" },
    ];
  }
  return [
    { label: "Home", href: base, icon: Home, group: "Navigate" },
    { label: "Brand Brain", href: `${base}/intelligence`, icon: Brain, group: "Navigate" },
    { label: "Market Radar", href: `${base}/intelligence/radar`, icon: Radar, group: "Navigate" },
    { label: "Intelligence briefs", href: `${base}/intelligence/runs`, icon: Telescope, group: "Navigate" },
    { label: "Constraint diagnosis", href: `${base}/intelligence/diagnosis`, icon: Stethoscope, group: "Navigate" },
    { label: "Signals", href: `${base}/intelligence/signals`, icon: Signal, group: "Navigate" },
    { label: "Ideas", href: `${base}/create`, icon: Lightbulb, group: "Navigate" },
    { label: "Scripts", href: `${base}/create/scripts`, icon: FileText, group: "Navigate" },
    { label: "Production board", href: `${base}/production`, icon: Grid2X2, group: "Navigate" },
    { label: "Recording Room", href: `${base}/production/recording`, icon: Video, group: "Navigate" },
    { label: "Packaging", href: `${base}/production/packaging`, icon: Boxes, group: "Navigate" },
    { label: "Distribution", href: `${base}/distribution`, icon: Calendar, group: "Navigate" },
    { label: "Performance", href: `${base}/performance`, icon: BarChart3, group: "Navigate" },
    { label: "Proof", href: `${base}/performance/proof`, icon: Gauge, group: "Navigate" },
    { label: "Installation", href: `${base}/install`, icon: Flag, group: "Navigate" },
    { label: "Recording setup", href: `${base}/install/recording`, icon: Mic, group: "Navigate" },
    { label: "Pipeline", href: `${base}/pipeline`, icon: Workflow, group: "Navigate" },
    { label: "Library", href: `${base}/library`, icon: FolderOpen, group: "Navigate" },
    { label: "Tasks", href: `${base}/tasks`, icon: ClipboardList, group: "Navigate" },
    { label: "Reports", href: `${base}/reports`, icon: FileText, group: "Navigate" },
    { label: "Settings", href: `${base}/settings`, icon: Settings, group: "Navigate" },
    {
      label: "Generate ideas",
      href: `${base}/create?generate=1`,
      icon: Sparkles,
      group: "Actions",
    },
    {
      label: "Capture research",
      href: `${base}/intelligence/radar?new=1`,
      icon: Radar,
      group: "Actions",
    },
    {
      label: "Start an intelligence run",
      href: `${base}/intelligence/runs?new=1`,
      icon: Telescope,
      group: "Actions",
    },
    {
      label: "Log a pipeline record",
      href: `${base}/pipeline?new=1`,
      icon: Workflow,
      group: "Actions",
    },
  ];
}
