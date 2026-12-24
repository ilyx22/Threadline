import type { Prisma, PrismaClient } from "@prisma/client";
import { cleanText, cleanUrl } from "@/lib/text/clean";
import { parseCsv } from "./ig-batch";
import { stopList } from "./stop-list";
import { isUsState, usPhone } from "./us-time";

/**
 * People for LinkedIn and cold calls, one at a time or from a spreadsheet.
 * Adding never contacts anyone. Somebody already on the books keeps their
 * place: only blanks are filled in, and anyone closed or who asked to be left
 * alone is never brought back.
 */
export type ContactMethod = "linkedin" | "calls";
export type Contact = { name: string; company: string; role?: string; phone?: string; email?: string; website?: string; linkedin?: string; state?: string; detail?: string; engagedWith?: string };

const HEADERS: Record<string, keyof Contact> = {
  name: "name", "full name": "name", contact: "name", company: "company", "company name": "company", firm: "company",
  title: "role", role: "role", "job title": "role", phone: "phone", mobile: "phone", "mobile phone": "phone", "phone number": "phone",
  email: "email", "work email": "email", website: "website", site: "website", "company website": "website",
  linkedin: "linkedin", "linkedin url": "linkedin", "linkedin profile": "linkedin", state: "state", detail: "detail", note: "detail", notes: "detail",
  "first name": "name", // joined with the last name below
};

const linkedInUrl = (raw: string | undefined) => {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(in|company)\/([^/?#\s]+)/i.exec(v);
  return m ? `https://www.linkedin.com/${m[1].toLowerCase()}/${m[2].toLowerCase()}/` : null;
};
export { linkedInUrl };

const STATE_NAMES: Record<string, string> = { alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY" };
export function stateCode(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  const code = v.length === 2 ? v.toUpperCase() : (STATE_NAMES[v.toLowerCase()] ?? "");
  return isUsState(code) ? code : null;
}

export type Skipped = { line: number; reason: string };

/** Reads a spreadsheet saved as CSV. Rows that can't be used are listed, never guessed at. */
export function parseContacts(text: string, method: ContactMethod): { rows: Contact[]; skipped: Skipped[] } {
  const table = parseCsv(text.replace(/^﻿/, ""));
  const head = (table[0] ?? []).map((h) => h.trim().toLowerCase().replace(/_/g, " "));
  const cols = head.map((h) => HEADERS[h] ?? null);
  const last = head.indexOf("last name");
  if (!cols.includes("name") || !cols.includes("company")) throw new Error("The first row needs column names, with at least Name and Company.");
  if (method === "calls" && !cols.includes("phone")) throw new Error("A call list needs a Phone column.");
  if (method === "linkedin" && !cols.includes("linkedin")) throw new Error("A LinkedIn list needs a LinkedIn column.");
  const rows: Contact[] = [];
  const skipped: Skipped[] = [];
  table.slice(1).forEach((r, i) => {
    if (r.every((c) => !c.trim())) return;
    const c: Record<string, string> = {};
    cols.forEach((k, j) => {
      if (k && r[j]?.trim() && !c[k]) c[k] = r[j].trim();
    });
    if (head.includes("first name") && last >= 0 && r[last]?.trim()) c.name = `${r[head.indexOf("first name")]?.trim() ?? ""} ${r[last].trim()}`.trim();
    const problem = contactProblem(c as Contact, method);
    if (problem) skipped.push({ line: i + 2, reason: problem });
    else rows.push(c as Contact);
  });
  return { rows, skipped };
}

export function contactProblem(c: Contact, method: ContactMethod): string | null {
  if (!c.name || !c.company) return "no name or company";
  if (method === "calls") {
    if (!usPhone(c.phone)) return "not a US phone number";
    if (!stateCode(c.state)) return "no US state, so there's no safe time to call";
  }
  if (method === "linkedin" && !linkedInUrl(c.linkedin)) return "no LinkedIn address";
  return null;
}

export async function addContacts(db: PrismaClient, rows: Contact[], method: ContactMethod, source: string): Promise<{ created: number; existing: number; closed: number }> {
  let created = 0, existing = 0, closed = 0;
  const isStopped = await stopList(db);
  for (const r of rows) {
    const phone = usPhone(r.phone);
    const email = /^\S+@\S+\.\S+$/.test(r.email ?? "") ? r.email!.toLowerCase().slice(0, 200) : null;
    const linkedinUrl = linkedInUrl(r.linkedin);
    const company = cleanText(r.company, 200);
    const name = cleanText(r.name, 120);
    const fields = { phone, email, linkedinUrl, usState: stateCode(r.state), contactRole: r.role ? cleanText(r.role, 160) : null, website: cleanUrl(r.website && !/^https?:/i.test(r.website) ? `https://${r.website}` : r.website), igDetail: r.detail ? cleanText(r.detail, 300) : null, engagedWith: r.engagedWith ? cleanText(r.engagedWith, 160) : null };
    if (isStopped({ name, company, phone, email, linkedinUrl, website: fields.website })) {
      closed++;
      continue;
    }
    const same: Prisma.ProspectWhereInput[] = [{ company: { equals: company, mode: "insensitive" }, contactName: { equals: name, mode: "insensitive" } }];
    if (phone) same.push({ phone });
    if (email) same.push({ email });
    if (linkedinUrl?.includes("/in/")) same.push({ linkedinUrl });
    const found = await db.prospect.findFirst({ where: { OR: same }, orderBy: [{ noContactAt: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }] });
    if (found) {
      if (found.noContactAt || ["won", "lost", "not_fit"].includes(found.state)) {
        closed++;
        continue;
      }
      const blanks = Object.fromEntries(Object.entries(fields).filter(([k, v]) => v && !found[k as keyof typeof found]));
      if (Object.keys(blanks).length) await db.prospect.update({ where: { id: found.id }, data: blanks });
      existing++;
      continue;
    }
    await db.prospect.create({ data: { company, contactName: name, ...fields, channel: method === "calls" ? "cold call" : "linkedin", state: "qualified_b", sourceNote: cleanText(source, 300), nextAction: method === "calls" ? "Call them" : "Connect on LinkedIn" } });
    created++;
  }
  return { created, existing, closed };
}
