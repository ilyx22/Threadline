"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { zonedTime } from "@/lib/inbox/availability";
import { InvitationError, createInvitation } from "@/lib/team/invitations";
import { cleanText } from "@/lib/text/clean";
import { PAYMENTS, TIME_ZONES, type Payment } from "@/lib/won/plan";
import { NOTE_FIELDS, markWon, moveWeek, saveNote, tickStep, type NoteKey } from "@/lib/won/won";
import { guarded, ok, okVoid, parseForm, type ActionResult } from "./shared";

/** "2027-01-05T13:00" typed in the client's time zone. */
function localTime(v: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
  if (!m) throw new WorkflowError("Pick a day and time.");
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return zonedTime(y, mo, d, h, mi, timeZone);
}

const zones = TIME_ZONES.map(([z]) => z) as [string, ...string[]];
const when = z.string().min(1, "Pick a day and time.");
const short = z.string().max(500).optional();
const wonSchema = z.object({
  applicationId: z.string().max(64).optional(),
  prospectId: z.string().max(64).optional(),
  name: z.string().trim().min(2, "Enter their name.").max(120),
  company: z.string().trim().min(2, "Enter the business name.").max(200),
  email: z.string().trim().email("Enter a real email address.").max(200),
  timeZone: z.enum(zones),
  setupCall: when,
  session: when,
  payment: z.enum(Object.keys(PAYMENTS) as [Payment, ...Payment[]], { message: "Choose how they paid." }),
  phoneModel: short,
  kitAddress: short,
  accounts: short,
  slackPeople: short,
  firstWin: z.string().max(1000).optional(),
});

export async function markWonAction(_prev: ActionResult<{ orgId: string }> | null, formData: FormData): Promise<ActionResult<{ orgId: string }>> {
  return guarded(async () => {
    const admin = await requireInternalStrict("admin.clients.manage");
    const v = parseForm(wonSchema, formData);
    const t = (x: string | undefined, n = 500) => (x?.trim() ? cleanText(x, n) : null);
    const r = await markWon(
      { userId: admin.user.id, name: admin.user.name, role: admin.role },
      {
        applicationId: v.applicationId || null, prospectId: v.prospectId || null, name: cleanText(v.name, 120), company: cleanText(v.company, 200), email: v.email.toLowerCase(),
        timeZone: v.timeZone, setupCallAt: localTime(v.setupCall, v.timeZone), sessionAt: localTime(v.session, v.timeZone), payment: v.payment,
        phoneModel: t(v.phoneModel), kitAddress: t(v.kitAddress), accounts: t(v.accounts), slackPeople: t(v.slackPeople), firstWin: t(v.firstWin, 1000),
      },
    );
    if (!r.already) await auditInternal(admin.user.id, { orgId: r.orgId, action: "client.won", entityType: "organization", entityId: r.orgId, summary: `${v.company} is a client. First week laid out, nothing sent.` });
    revalidatePath("/admin", "layout");
    return ok({ orgId: r.orgId }, r.already ? "Already done. Here is their first week." : "Their first week is ready. Nothing has been sent.");
  });
}

const orgIdSchema = z.string().min(1).max(64);

export async function tickWeekOneAction(orgId: string, key: string, done: boolean): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("admin.clients.manage");
    await tickStep(orgIdSchema.parse(orgId), z.string().max(40).parse(key), z.boolean().parse(done));
    revalidatePath("/admin", "layout");
    return okVoid();
  });
}

export async function moveWeekOneAction(orgId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("admin.clients.manage");
    const id = orgIdSchema.parse(orgId);
    const v = parseForm(z.object({ setupCall: when, session: when }), formData);
    const org = await prisma.organization.findUniqueOrThrow({ where: { id }, select: { timezone: true } });
    await moveWeek(id, { setupCallAt: localTime(v.setupCall, org.timezone), sessionAt: localTime(v.session, org.timezone) });
    await auditInternal(admin.user.id, { orgId: id, action: "client.week_moved", entityType: "organization", entityId: id, summary: "First week dates changed" });
    revalidatePath("/admin", "layout");
    return okVoid("Dates moved. Tell the client their new dates in writing today.");
  });
}

/** The next filming date the client sees. */
export async function setNextFilmingAction(orgId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("admin.clients.manage");
    const id = orgIdSchema.parse(orgId);
    const v = parseForm(z.object({ next: when }), formData);
    const org = await prisma.organization.findFirst({ where: { id, kind: "client" }, select: { timezone: true } });
    if (!org) throw new WorkflowError("That client no longer exists.");
    const at = localTime(v.next, org.timezone);
    if (at < new Date()) throw new WorkflowError("Pick a time that hasn't passed.");
    await prisma.organization.update({ where: { id }, data: { nextFilmingAt: at } });
    await auditInternal(admin.user.id, { orgId: id, action: "client.next_filming", entityType: "organization", entityId: id, summary: "Next filming date set" });
    revalidatePath("/admin", "layout");
    revalidatePath("/app", "layout");
    return okVoid("Saved. The client sees this date now.");
  });
}

export async function saveWonNoteAction(orgId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    await requireInternalStrict("admin.clients.manage");
    const note: Partial<Record<NoteKey, string>> = {};
    for (const [key] of NOTE_FIELDS) {
      const v = formData.get(key);
      if (typeof v === "string" && v.trim()) note[key] = cleanText(v, 3000);
    }
    await saveNote(orgIdSchema.parse(orgId), note);
    revalidatePath("/admin", "layout");
    return okVoid("Note saved.");
  });
}

/** The one button here that emails the client: their login link. */
export async function sendLoginAction(orgId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("admin.clients.manage");
    const v = parseForm(z.object({ name: z.string().trim().min(2, "Enter their name.").max(120), email: z.string().trim().email("Enter a real email address.").max(200) }), formData);
    const org = await prisma.organization.findFirst({ where: { id: orgIdSchema.parse(orgId), kind: "client", weekOne: { isNot: null } }, select: { id: true, name: true, kind: true } });
    if (!org) throw new WorkflowError("That client no longer exists.");
    try {
      await createInvitation({ userId: admin.user.id, name: admin.user.name, role: admin.role }, org, { name: cleanText(v.name, 120), email: v.email, title: "Founder", role: "client_admin", profiles: ["admin", "approver", "commercial"], isExpert: true });
    } catch (e) {
      if (e instanceof InvitationError) throw new WorkflowError(e.message);
      throw e;
    }
    await tickStep(org.id, "login", true);
    await auditInternal(admin.user.id, { orgId: org.id, action: "client.invite", entityType: "organization", entityId: org.id, summary: `Login sent to ${v.email}` });
    revalidatePath("/admin", "layout");
    return okVoid(`Login link on its way to ${v.email}.`);
  });
}
