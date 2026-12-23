/**
 * Instagram DM batches: the weekly sweep CSV (scripts/research/ig_sweep.py,
 * columns handle,url,name,firm,score,detail,site,followers,tag) into
 * prospects, and the SOP openers filled in for each one. Pure; tested in
 * ig-batch.test.ts.
 */

import niches from "../../../scripts/research/ig_niches.json";

export const IG_STAGES = [
  "to_dm",
  "opener_sent",
  "replied",
  "positive",
  "script_sent",
  "link_sent",
  "booked",
  "lost",
] as const;
export type IgStage = (typeof IG_STAGES)[number];

export const IG_STAGE_LABEL: Record<IgStage, string> = {
  to_dm: "To DM",
  opener_sent: "Opener sent",
  replied: "Replied",
  positive: "Positive",
  script_sent: "Script sent",
  link_sent: "Link sent",
  booked: "Booked",
  lost: "Lost",
};

/** RFC 4180-ish CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export function normaliseHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();
}

export type IgRow = {
  handle: string;
  url: string;
  name: string;
  firm: string;
  score: string;
  detail: string;
  site: string;
  followers: string;
  tag: string;
};

export type ParsedBatch = { rows: IgRow[]; skipped: { line: number; reason: string }[] };

/** CSV text to sweep rows, deduplicated by handle within the file. */
export function parseIgBatch(text: string): ParsedBatch {
  const [header, ...body] = parseCsv(text);
  if (!header) return { rows: [], skipped: [] };
  const cols = header.map((h) => h.trim().toLowerCase());
  const idx = (name: string) => cols.indexOf(name);
  if (idx("handle") < 0) throw new Error('The CSV needs a "handle" column.');

  const seen = new Set<string>();
  const rows: IgRow[] = [];
  const skipped: ParsedBatch["skipped"] = [];
  body.forEach((cells, i) => {
    const get = (name: string) => (idx(name) >= 0 ? (cells[idx(name)] ?? "").trim() : "");
    const handle = normaliseHandle(get("handle") || get("url"));
    if (!/^[a-z0-9._]{1,30}$/.test(handle)) {
      skipped.push({ line: i + 2, reason: "no valid handle" });
      return;
    }
    if (seen.has(handle)) {
      skipped.push({ line: i + 2, reason: `duplicate @${handle}` });
      return;
    }
    seen.add(handle);
    rows.push({
      handle,
      url: get("url") || `https://www.instagram.com/${handle}/`,
      name: get("name"),
      firm: get("firm"),
      score: get("score"),
      detail: get("detail"),
      site: get("site"),
      followers: get("followers"),
      tag: get("tag"),
    });
  });
  return { rows, skipped };
}

/** First name for "Hey {name}": the first word of a person's name, else "there". */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return /^[A-Za-z][A-Za-z'’-]{1,20}$/.test(first) ? first : "there";
}

/** SOP section B openers. Odd days of the month send B, even days C. */
export const OPENERS = {
  B: "Hey {name}, a lot of {people} I see want more clients from content but have no time to post. Same for {firm}? I can write you a free video script if useful.",
  C: "Hey {name}, quick one. Is {firm} taking on new clients in 2027? I can write you a 30-second video script to help bring them in, free. Want it?",
} as const;

/** Hashtag -> how to name that niche in an opener ("law firm owners"). */
const PEOPLE_BY_TAG = new Map<string, string>();
for (const [key, n] of Object.entries(niches)) {
  if (key.startsWith("_") || typeof n === "string" || Array.isArray(n)) continue;
  for (const tag of n.tags) if (!PEOPLE_BY_TAG.has(tag.toLowerCase())) PEOPLE_BY_TAG.set(tag.toLowerCase(), n.people);
}

/** Reads the sweep's hashtag from the end of a prospect's source note; "founders" when it isn't known. */
export function peopleFor(sourceNote: string | null | undefined): string {
  const tag = /([a-z0-9_]+)\)\s*$/i.exec(sourceNote ?? "")?.[1]?.toLowerCase();
  return (tag && PEOPLE_BY_TAG.get(tag)) || "founders";
}

export function openerOfDay(ymd: string): "B" | "C" {
  return Number(ymd.slice(8, 10)) % 2 === 1 ? "B" : "C";
}

export function fillOpener(template: string, p: { name: string; firm: string; detail?: string | null; people?: string }): string {
  return template
    .replace(/\{name\}/g, firstName(p.name))
    .replace(/\{firm\}/g, p.firm.trim() || "your firm")
    .replace(/\{people\}/g, p.people || "founders")
    .replace(/\{detail\}/g, (p.detail ?? "").trim());
}
