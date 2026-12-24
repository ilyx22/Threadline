import { z } from "zod";

/**
 * What goes on a Dream 100 person's page, in the order the course teaches
 * (content/sops/dream-100-page-and-messages.md). Pure: safe on client and server.
 * Text may use **bold** and [label](https://link); nothing else is interpreted.
 */
const line = (max: number) => z.string().trim().min(1).max(max);
const block = z.object({ title: line(160), text: line(1200) }).strict();
const table = z.object({ head: z.array(line(80)).min(2).max(6), rows: z.array(z.array(z.string().max(300)).max(6)).max(12) }).strict();

export const PACKAGE = z
  .object({
    /** Fills the gap line in the first message. */
    gap: line(240),
    title: line(160),
    why: z.array(line(800)).min(1).max(5),
    proof: z.array(line(800)).min(1).max(5),
    problem: z.array(block).min(1).max(5),
    others: z.array(block).max(5),
    edge: line(600).optional(),
    idea: line(400),
    themes: z.array(block).min(3).max(5),
    path: line(800),
    planIntro: line(400),
    plan: z.array(z.object({ week: line(20), stage: z.enum(["new", "comparing", "ready"]), title: line(160), note: line(300) }).strict()).length(12),
    scriptIntro: line(300),
    script: z.array(line(600)).min(4).max(20),
    blanks: z.array(line(300)).max(5).default([]),
    filming: line(600),
    reasons: z.array(block).min(1).max(10),
    magnetIntro: line(400),
    magnet: z.object({ title: line(120), text: line(400), steps: z.array(z.object({ title: line(160), text: z.string().max(800).optional(), list: z.array(line(300)).max(12).optional(), table: table.optional(), note: z.string().max(300).optional() }).strict()).min(1).max(12) }).strict(),
    emailsIntro: line(600),
    emails: z.array(z.object({ day: line(12), text: line(300) }).strict()).length(3),
    email: z.object({ subject: line(160), body: z.array(line(800)).min(3).max(20) }).strict(),
    emailNote: z.string().max(400).optional(),
  })
  .strict();
export type Package = z.infer<typeof PACKAGE>;

const httpsUrl = z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), "Use a full link");

/** A batch to load: the person, what we noticed, and their package if it is written. */
export const PEOPLE = z
  .array(
    z
      .object({
        name: line(120),
        company: line(200),
        role: z.string().trim().max(160).optional(),
        website: httpsUrl.optional(),
        links: z.array(z.object({ label: line(40), url: httpsUrl }).strict()).max(8).default([]),
        tier: z.enum(["a", "b"]).default("b"),
        noticed: line(600),
        notes: z.string().trim().max(2000).optional(),
        content: PACKAGE.optional(),
      })
      .strict(),
  )
  .min(1)
  .max(60);
export type PersonRow = z.infer<typeof PEOPLE>[number];

export const STAGE_LABEL = { new: "For people new to you", comparing: "For people comparing options", ready: "For people ready to buy" } as const;

/** Words that must never reach a prospect in writing. Returns what it found. */
export function notAllowed(content: Package): string[] {
  const text = JSON.stringify(content);
  const found = new Set<string>();
  for (const m of text.matchAll(/\b(viral|10x|guaranteed|AI-powered|unlock|leverage|revolutioni[sz]e|synergy|cutting-edge|game-changing|supercharge)\b/gi)) found.add(m[1].toLowerCase());
  return [...found];
}

/** The privacy-friendly player address for a Loom or YouTube link, or null. */
export function embedUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^(www|m)\./, "");
  if (host === "loom.com") {
    const id = /^\/(?:share|embed)\/([a-f0-9]{32})$/.exec(u.pathname)?.[1];
    return id ? `https://www.loom.com/embed/${id}?autoplay=1&hide_owner=true&hide_title=true&hideEmbedTopBar=true` : null;
  }
  const id = host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" ? (u.searchParams.get("v") ?? /^\/(?:shorts|embed)\/([\w-]+)/.exec(u.pathname)?.[1] ?? "") : "";
  return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0` : null;
}
