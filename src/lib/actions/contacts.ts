"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { addContacts, contactProblem, parseContacts, type Contact } from "@/lib/owner/contacts";
import { ukToday } from "@/lib/owner/kpis";
import { SETUP_KEYS } from "@/lib/owner/setup";
import { cleanText } from "@/lib/text/clean";
import { guarded, ok, okVoid, parseForm, type ActionResult } from "./shared";

/** Adding people for LinkedIn and calls, and the setup ticks. Nothing here contacts anyone. */
const refresh = () => revalidatePath("/admin", "layout");
const method = z.enum(["linkedin", "calls"]);
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

type Added = { created: number; existing: number; closed: number; skipped: { line: number; reason: string }[] };

export async function importContactsAction(_prev: ActionResult<Added> | null, formData: FormData): Promise<ActionResult<Added>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const m = method.parse(formData.get("method"));
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new WorkflowError("Choose the file first.");
    if (file.size > 2_000_000) throw new WorkflowError("That file is over 2 MB. Split it.");
    if (m === "calls" && formData.get("screened") !== "on") throw new WorkflowError("Confirm the numbers were checked first.");
    let parsed;
    try {
      parsed = parseContacts(await file.text(), m);
    } catch (e) {
      throw new WorkflowError(e instanceof Error ? e.message : "That file couldn't be read.");
    }
    if (!parsed.rows.length) throw new WorkflowError(parsed.skipped.length ? `Nobody was added. Line ${parsed.skipped[0].line}: ${parsed.skipped[0].reason}.` : "That file has nobody in it.");
    if (parsed.rows.length > 2000) throw new WorkflowError("That's over 2,000 people. Split it.");
    const r = await addContacts(prisma, parsed.rows, m, `${m === "calls" ? "Call list, checked against Do Not Call lists" : "LinkedIn list"}, ${ukToday()}: ${file.name}`);
    await auditInternal(admin.user.id, { action: "contacts.import", entityType: "Prospect", summary: `${m}: ${r.created} added, ${r.existing} already here, ${r.closed} left closed, ${parsed.skipped.length} skipped` });
    refresh();
    return ok({ ...r, skipped: parsed.skipped.slice(0, 20) }, [`${people(r.created)} added`, r.existing ? `${r.existing} already here` : "", r.closed ? `${r.closed} closed before, left alone` : "", parsed.skipped.length ? `${parsed.skipped.length} skipped` : ""].filter(Boolean).join(", ") + ".");
  });
}

const one = z.object({ method, name: z.string().trim().min(1, "Add their name.").max(120), company: z.string().trim().min(1, "Add their company.").max(200), phone: z.string().trim().max(40).optional(), state: z.string().trim().max(30).optional(), linkedin: z.string().trim().max(300).optional(), detail: z.string().trim().max(300).optional(), engagedWith: z.string().trim().max(160).optional() });

export async function addContactAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const { method: m, ...c } = parseForm(one, formData);
    const problem = contactProblem(c as Contact, m);
    if (problem) throw new WorkflowError(`Not added: ${problem}.`);
    const r = await addContacts(prisma, [c as Contact], m, `Added by hand, ${ukToday()}`);
    if (r.closed) throw new WorkflowError("They're already closed, or asked not to be contacted. They were left alone.");
    await auditInternal(admin.user.id, { action: "contacts.add", entityType: "Prospect", summary: `${m}: ${c.company}` });
    refresh();
    return okVoid(r.created ? `${c.name} added.` : `${c.name} was already here. Their details are filled in.`);
  });
}

/** What you noticed about them. It goes straight into their message. */
export async function saveDetailAction(prospectId: string, detail: string): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("acquisition.manage");
    await prisma.prospect.update({ where: { id: z.string().min(1).max(64).parse(prospectId) }, data: { igDetail: cleanText(z.string().max(300).parse(detail), 300) || null } });
    refresh();
    return okVoid("Saved.");
  });
}

export async function setupTickAction(key: string, done: boolean): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("acquisition.manage");
    if (!SETUP_KEYS.has(key)) throw new WorkflowError("That job isn't on the list.");
    if (done) await prisma.setupTick.upsert({ where: { key }, create: { key }, update: {} });
    else await prisma.setupTick.deleteMany({ where: { key } });
    refresh();
    return okVoid();
  });
}
