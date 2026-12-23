import "server-only";
import { prisma } from "@/lib/db/client";
import { log } from "@/lib/log";
import { isFreeEmailDomain, emailDomain } from "@/lib/inbox/scoring";
import { domainOf } from "./attio";
import { kickCrm, queueCrm, type CrmOperation } from "./outbox";

/**
 * Leads copied to Attio in the background, through the same outbox clients use.
 *
 * Off until ATTIO_LEAD_SYNC=on. The form is already connected to Attio directly,
 * and Attio cannot match a deal it did not get from us, so running both would
 * make every deal twice. Turn that connection off first, then this on.
 *
 * Attio never drives anything here, and a failure never blocks the owner: rows
 * wait in the outbox and retry.
 */
export function leadSyncOn(env: Record<string, string | undefined> = process.env) {
  return env.ATTIO_LEAD_SYNC?.trim().toLowerCase() === "on";
}

type DealStage = "lead" | "in_progress" | "won" | "lost";

async function queue(ops: [CrmOperation, string][]) {
  const ids: string[] = [];
  for (const [op, key] of ops) ids.push((await queueCrm(prisma, op, key)).id);
  await kickCrm(ids);
  return ids;
}

/** Someone who filled in the form. A bad fit is kept as a person, never as a deal. */
export async function syncApplication(id: string, env: Record<string, string | undefined> = process.env): Promise<string[]> {
  if (!leadSyncOn(env)) return [];
  try {
    const a = await prisma.application.findUnique({ where: { id } });
    if (!a || a.orgId) return [];
    const domain = domainOf(a.website) ?? (isFreeEmailDomain(a.email) ? null : emailDomain(a.email));
    // Each Attio record has its own link, so the three need three ids.
    const company = domain ? { type: "application", id: `${id}:company` } : null;
    const stage: DealStage | null = a.outcome === "lost" ? "lost" : a.status === "call_booked" ? "in_progress" : a.fit === "good" ? "lead" : null;
    // A "lost" that was never a deal in Attio has nothing to update.
    const hasDeal = stage !== "lost" || (await prisma.crmOutbox.count({ where: { entityType: "application", entityId: id, operation: "upsert_deal" } })) > 0;
    const ops: [CrmOperation, string][] = [];
    if (domain) ops.push([{ op: "upsert_company", entityType: "application", entityId: `${id}:company`, name: a.company, domain }, `lead:${id}:company:${domain}`]);
    ops.push([{ op: "upsert_person", entityType: "application", entityId: `${id}:person`, email: a.email, name: a.name, companyEntity: company }, `lead:${id}:person:${a.email}`]);
    if (stage && hasDeal) ops.push([{ op: "upsert_deal", entityType: "application", entityId: id, name: a.company, stage, valueMinor: null, currency: "USD", companyEntity: company, personEntity: { type: "application", id: `${id}:person` } }, `lead:${id}:deal:${stage}`]);
    return await queue(ops);
  } catch (e) {
    log("warn", "crm.lead_sync_failed", { entity: "application", id, error: e instanceof Error ? e.message : String(e) });
    return [];
  }
}

/** Someone from outreach, once they have replied. Attio matches companies on their website. */
export async function syncProspect(id: string, env: Record<string, string | undefined> = process.env): Promise<string[]> {
  if (!leadSyncOn(env)) return [];
  try {
    const p = await prisma.prospect.findUnique({ where: { id } });
    if (!p || p.orgId || !p.repliedAt) return [];
    const domain = domainOf(p.website);
    if (!domain) return [];
    const stage: DealStage = p.state === "lost" || p.state === "not_fit" ? "lost" : ["booked", "call_ready", "showed", "proposal"].includes(p.state) ? "in_progress" : "lead";
    if (stage === "lost" && !(await prisma.crmOutbox.count({ where: { entityType: "prospect", entityId: id, operation: "upsert_deal" } }))) return [];
    const company = { type: "prospect", id: `${id}:company` };
    return await queue([
      [{ op: "upsert_company", entityType: "prospect", entityId: `${id}:company`, name: p.company, domain }, `prospect:${id}:company:${domain}`],
      [{ op: "upsert_deal", entityType: "prospect", entityId: id, name: p.company, stage, valueMinor: null, currency: "USD", companyEntity: company, personEntity: null }, `prospect:${id}:deal:${stage}`],
    ]);
  } catch (e) {
    log("warn", "crm.lead_sync_failed", { entity: "prospect", id, error: e instanceof Error ? e.message : String(e) });
    return [];
  }
}
