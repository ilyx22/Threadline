import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * SOPs kept as Markdown in content/sops/ (versioned with the code, edited in
 * the repo). They are listed first on /admin/sops and open at
 * /admin/sops/<key>. Editable database SOPs work as before.
 */
export type FileSop = {
  key: string;
  title: string;
  summary: string;
  file: string;
  updated: string;
  tags: string[];
  /** A worked example that plays at the top of the guide. Loom only (next.config.ts). */
  video?: { title: string; embed: string };
};

export const FILE_SOPS: FileSop[] = [
  {
    key: "instagram-dms-email-replies",
    title: "Instagram DMs + email replies",
    summary: "Daily DM routine, openers, the reply decision tree, what to log, and how to answer interested email leads.",
    file: "instagram-dms-email-replies.md",
    updated: "23 Dec 2026",
    tags: ["Instagram", "Email", "Outreach"],
  },
  {
    key: "dream-100-process",
    title: "Dream 100: the daily process",
    summary: "Every step from research to closing, with the lesson each one comes from.",
    file: "dream-100-process.md",
    updated: "24 Dec 2026",
    tags: ["Dream 100", "Outreach"],
  },
  {
    key: "dream-100-finding-people",
    title: "Dream 100: finding people",
    summary: "Who to look for, where to find them, and the weekly routine.",
    file: "dream-100-finding-people.md",
    updated: "24 Dec 2026",
    tags: ["Dream 100", "Outreach"],
  },
  {
    key: "dream-100-page-and-messages",
    title: "Dream 100: page and messages",
    summary: "What goes on their page, the first message, follow-ups and replies.",
    file: "dream-100-page-and-messages.md",
    updated: "24 Dec 2026",
    tags: ["Dream 100", "Outreach"],
  },
  {
    key: "dream-100-filming",
    title: "Dream 100: how to film the video",
    summary: "Examples to watch, what to film once, what to film each time, and the script.",
    file: "dream-100-filming.md",
    updated: "24 Dec 2026",
    tags: ["Dream 100", "Filming"],
    video: { title: "Dan's finished example, 1 min 30", embed: "https://www.loom.com/embed/67f8470e5d5a477d93e2d0cc13ede89c" },
  },
  {
    key: "dream-100-podcasts",
    title: "Dream 100: podcasts to find people",
    summary: "The shows to check every Friday, five for each industry.",
    file: "dream-100-podcasts.md",
    updated: "24 Dec 2026",
    tags: ["Dream 100", "Outreach"],
  },
  {
    key: "linkedin",
    title: "LinkedIn: requests, messages and replies",
    summary: "Your profile, how many requests are safe, who to pick, what to say and how to answer.",
    file: "linkedin.md",
    updated: "24 Dec 2026",
    tags: ["LinkedIn", "Outreach"],
  },
  {
    key: "cold-calls",
    title: "Cold calls: script, dialling and numbers",
    summary: "What to check first, when to call each state, the script, and what each number tells you.",
    file: "cold-calls.md",
    updated: "24 Dec 2026",
    tags: ["Cold calls", "Outreach"],
  },
  {
    key: "cold-email",
    title: "Cold email: sending, answering and numbers",
    summary: "What to finish first, the four emails, and how to answer people fast.",
    file: "cold-email.md",
    updated: "24 Dec 2026",
    tags: ["Email", "Outreach"],
  },
];

/** The guides that belong to one sales method, shown on that method's page. */
export const METHOD_SOPS: Record<string, string[]> = {
  dream100: ["dream-100-process", "dream-100-finding-people", "dream-100-podcasts", "dream-100-page-and-messages", "dream-100-filming"],
  instagram: ["instagram-dms-email-replies"],
  linkedin: ["linkedin"],
  calls: ["cold-calls"],
  email: ["cold-email", "instagram-dms-email-replies"],
};

export function fileSop(key: string): FileSop | undefined {
  return FILE_SOPS.find((s) => s.key === key);
}

export async function readFileSop(sop: FileSop): Promise<string> {
  return readFile(path.join(process.cwd(), "content", "sops", sop.file), "utf8");
}
