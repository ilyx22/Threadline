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
];

export function fileSop(key: string): FileSop | undefined {
  return FILE_SOPS.find((s) => s.key === key);
}

export async function readFileSop(sop: FileSop): Promise<string> {
  return readFile(path.join(process.cwd(), "content", "sops", sop.file), "utf8");
}
