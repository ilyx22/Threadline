import type { Prisma, PrismaClient, Prospect } from "@prisma/client";

/**
 * People who asked to be left alone. One check behind every way a person can
 * be added or emailed back in, so "never call again" holds on every channel
 * and not just on the record it was pressed on.
 */
export type Identity = { name?: string | null; company?: string | null; phone?: string | null; email?: string | null; linkedinUrl?: string | null; igHandle?: string | null; website?: string | null };
type Db = PrismaClient | Prisma.TransactionClient;

const plain = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** "Smith & Co, LLC" and "Smith and Co" are the same firm. */
export const firmKey = (s: string | null | undefined) => plain((s ?? "").replace(/&/g, " and ")).replace(/\b(llc|llp|inc|incorporated|ltd|limited|corp|corporation|co|company|pllc|pc|plc|the)\b/g, " ").replace(/\s+/g, " ").trim();
const SHARED_SITES = /(^|\.)(linkedin|instagram|facebook|youtube|linktr|x|twitter|tiktok|google|calendly|squarespace|wixsite|wordpress)\./;
export function siteKey(url: string | null | undefined): string | null {
  try {
    const host = new URL(/^https?:/i.test(url ?? "") ? url! : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase();
    return host.includes(".") && !SHARED_SITES.test(`.${host}`) ? host : null;
  } catch {
    return null;
  }
}

export function samePerson(a: Identity, b: Identity): boolean {
  for (const k of ["phone", "linkedinUrl"] as const) if (a[k] && a[k] === b[k] && !(k === "linkedinUrl" && a[k]!.includes("/company/"))) return true;
  for (const k of ["email", "igHandle"] as const) if (a[k] && a[k]!.toLowerCase() === b[k]?.toLowerCase()) return true;
  if (!plain(a.name) || plain(a.name) !== plain(b.name)) return false;
  return (firmKey(a.company) !== "" && firmKey(a.company) === firmKey(b.company)) || (siteKey(a.website) !== null && siteKey(a.website) === siteKey(b.website));
}

const FIELDS = { id: true, contactName: true, company: true, phone: true, email: true, linkedinUrl: true, igHandle: true, website: true } as const;
const asIdentity = (p: Pick<Prospect, keyof typeof FIELDS>): Identity => ({ name: p.contactName, company: p.company, phone: p.phone, email: p.email, linkedinUrl: p.linkedinUrl, igHandle: p.igHandle, website: p.website });

/** Load once, then ask about each row. */
export async function stopList(db: Db): Promise<(who: Identity) => boolean> {
  const stopped = (await db.prospect.findMany({ where: { noContactAt: { not: null } }, select: FIELDS })).map(asIdentity);
  return (who) => stopped.some((s) => samePerson(s, who));
}

/** Every other record of the same person stops too, stamped with the same moment so undo can find them. */
export async function stopTwins(db: Db, who: Identity, at: Date, exceptId?: string): Promise<number> {
  const or: Prisma.ProspectWhereInput[] = [];
  if (who.phone) or.push({ phone: who.phone });
  if (who.email) or.push({ email: { equals: who.email, mode: "insensitive" } });
  if (who.linkedinUrl) or.push({ linkedinUrl: who.linkedinUrl });
  if (who.igHandle) or.push({ igHandle: who.igHandle.toLowerCase() });
  if (who.name?.trim()) or.push({ contactName: { equals: who.name.trim(), mode: "insensitive" } });
  if (!or.length) return 0;
  const found = await db.prospect.findMany({ where: { noContactAt: null, OR: or, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, select: FIELDS });
  const ids = found.filter((p) => samePerson(asIdentity(p), who)).map((p) => p.id);
  if (ids.length) await db.prospect.updateMany({ where: { id: { in: ids } }, data: { noContactAt: at } });
  return ids.length;
}

/** Undo of the above: only the records stopped at that exact moment. */
export async function releaseTwins(db: Db, at: Date) {
  await db.prospect.updateMany({ where: { noContactAt: at }, data: { noContactAt: null } });
}

export const identityOf = (p: Prospect): Identity => asIdentity(p);
