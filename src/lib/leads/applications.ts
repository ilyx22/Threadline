import "server-only";
import type { Application, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { cleanText, cleanUrl } from "@/lib/text/clean";
import { syncApplication, syncProspect } from "@/lib/crm/lead-sync";
import { dueIn } from "@/lib/owner/outreach-log";
import { formatDate } from "@/lib/utils/dates";
import { RECHECK_DAYS, fitFor, type Fit, type FormAnswers } from "./form";

/**
 * Leads: people who filled in the form, what has happened to each, and what is
 * next. Nothing here emails anyone. "Roadmap given" records what the form
 * already showed them, or what the owner says they sent.
 */
type Tx = Prisma.TransactionClient;

const MISSING = "Not asked";
const event = (tx: Tx, applicationId: string, text: string, at: Date, key?: string) =>
  key ? tx.leadEvent.upsert({ where: { applicationId_key: { applicationId, key } }, create: { applicationId, text, at, key }, update: {} }) : tx.leadEvent.create({ data: { applicationId, text, at } });

/** What a fit decision sets, wherever it comes from. */
function fitFields(fit: Fit | null, now: Date, app?: Pick<Application, "roadmapAt" | "emailState">) {
  if (fit === "not_yet")
    return { fit, recheckAt: dueIn(RECHECK_DAYS, now), nextAction: "Ask about revenue again", nextActionDue: dueIn(RECHECK_DAYS, now), emailState: app?.emailState === "unsubscribed" ? "unsubscribed" : "ok", emailStateAt: now };
  return { fit, recheckAt: null, nextAction: fit === "good" ? "Get their call booked" : "Read their answers and decide", nextActionDue: dueIn(0, now) };
}

/** Take one form delivery. Repeats are ignored; step 2 joins step 1 by email. */
export async function ingestApplicationForm(form: FormAnswers, now = new Date()): Promise<{ id: string; outcome: "created" | "updated" | "duplicate"; fit: Fit | null }> {
  const at = form.at && form.at.getTime() <= now.getTime() + 60_000 ? form.at : now;
  const key = `form:${form.ref}`;
  const result = await prisma.$transaction(async (tx) => {
    // One delivery for one person at a time, so two steps arriving together can't make two leads.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"lead:" + form.email}))`;
    const seen = await tx.leadEvent.findFirst({ where: { key, application: { email: form.email } }, select: { applicationId: true, application: { select: { fit: true } } } });
    if (seen) return { id: seen.applicationId, outcome: "duplicate" as const, fit: seen.application.fit as Fit | null };
    const open = await tx.application.findFirst({ where: { email: form.email, orgId: null, outcome: null }, orderBy: { createdAt: "desc" } });
    const t = (v: string | null, max: number) => (v ? cleanText(v, max) : undefined);
    const answers = {
      name: t(form.name, 120), company: t(form.company, 200), website: form.website ? (cleanUrl(form.website) ?? undefined) : undefined, phone: t(form.phone, 60),
      whatYouSell: t(form.sells, 2000), revenueRange: t(form.revenue, 80), marketingSpend: t(form.spend, 120), startWhen: t(form.start, 120), followers: t(form.followers, 120),
      extra: form.other.length ? form.other.map((o) => `${o.label}: ${o.value}`).join("\n").slice(0, 4000) : undefined,
    };
    const fit = fitFor("tally", form.revenue ?? (open?.source === "tally" ? open.revenueRange : null));
    const decided = fit !== null && fit !== open?.fit;
    const app = open
      ? await tx.application.update({ where: { id: open.id }, data: { ...answers, ...(decided ? { ...fitFields(fit, now, open), status: "new" } : {}) } })
      : await tx.application.create({
          data: {
            source: "tally", email: form.email, name: answers.name ?? form.email.split("@")[0], company: answers.company ?? companyFrom(form.email) ?? answers.name ?? form.email,
            website: answers.website, phone: answers.phone, whatYouSell: answers.whatYouSell ?? MISSING, revenueRange: answers.revenueRange ?? MISSING, marketingSpend: answers.marketingSpend, startWhen: answers.startWhen, followers: answers.followers,
            contentProcess: MISSING, peopleInvolved: MISSING, publishCadence: MISSING, biggestBottleneck: MISSING, founderHours: MISSING, successLooksLike: MISSING, urgency: answers.startWhen ?? MISSING, extra: answers.extra,
            createdAt: at, ...fitFields(fit, now),
          },
        });
    await event(tx, app.id, form.revenue ? `Told us about the business: ${form.revenue} a month` : "Filled in the form", at, key);
    if (decided && fit === "not_yet") {
      if (!app.roadmapAt) await tx.application.update({ where: { id: app.id }, data: { roadmapAt: at, roadmapHow: "form" } });
      await event(tx, app.id, "Shown the free roadmap at the end of the form", at, "roadmap:form");
      await event(tx, app.id, `Email saved for later. We ask again on ${formatDate(app.recheckAt ?? dueIn(RECHECK_DAYS, now))}`, at, `recheck:${form.ref}`);
    }
    return { id: app.id, outcome: open ? ("updated" as const) : ("created" as const), fit: app.fit as Fit | null };
  });
  if (result.outcome !== "duplicate") await syncApplication(result.id);
  return result;
}

const FREE = /^(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|aol|proton|protonmail|gmx|mail)\./i;
/** "acme" from sam@acme.com; null for a personal mailbox. */
function companyFrom(email: string): string | null {
  const domain = email.split("@")[1] ?? "";
  if (!domain || FREE.test(domain)) return null;
  const word = domain.split(".")[0];
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/* ------------------------------ Owner's moves ----------------------------- */

export const LEAD_MOVES = ["seen", "good_fit", "not_a_fit", "still_not", "booked", "lost", "roadmap_emailed", "unsubscribed"] as const;
export type LeadMove = (typeof LEAD_MOVES)[number];

export async function moveLead(id: string, move: LeadMove, now = new Date()): Promise<{ name: string; message: string }> {
  const r = await prisma.$transaction(async (tx) => {
    const a = await tx.application.findUnique({ where: { id } });
    if (!a) throw new WorkflowError("That lead no longer exists.");
    if (a.orgId) throw new WorkflowError("They are already a client.");
    const set = (data: Prisma.ApplicationUncheckedUpdateInput) => tx.application.update({ where: { id }, data });
    switch (move) {
      case "seen":
        if (a.status === "new") await set({ status: "reviewing" });
        return { name: a.name, message: "" };
      case "good_fit":
        await set({ ...fitFields("good", now), status: "reviewing", outcome: null });
        await event(tx, id, "You marked them as a good fit", now);
        return { name: a.name, message: "Good fit. Next: get their call booked." };
      case "not_a_fit":
      case "still_not":
        if (a.fit === "not_yet" && a.recheckAt && a.recheckAt > now) throw new WorkflowError("They are already set aside.");
        await set({ ...fitFields("not_yet", now, a), status: "reviewing" });
        await event(tx, id, `${move === "still_not" ? "Still not a fit" : "Not a fit yet"}. We ask again on ${formatDate(dueIn(RECHECK_DAYS, now))}`, now);
        return { name: a.name, message: "Set aside. They come back in 90 days." };
      case "booked":
        await set({ status: "call_booked", nextAction: "Prepare for the call", nextActionDue: dueIn(0, now), recheckAt: null, fit: "good" });
        await event(tx, id, "Booked a call", now);
        return { name: a.name, message: "Call booked." };
      case "lost":
        await set({ status: "declined", outcome: "lost", nextAction: null, nextActionDue: null, recheckAt: null });
        await event(tx, id, "Closed: said no", now);
        return { name: a.name, message: "Closed." };
      case "roadmap_emailed":
        if (a.emailState === "unsubscribed") throw new WorkflowError("They unsubscribed, so don't email them.");
        await set({ roadmapAt: now, roadmapHow: "email" });
        await event(tx, id, "You emailed them the free roadmap", now);
        return { name: a.name, message: "Recorded." };
      case "unsubscribed":
        await set({ emailState: "unsubscribed", emailStateAt: now });
        await event(tx, id, "Unsubscribed. They must not be emailed again", now, "unsubscribed");
        return { name: a.name, message: "They won't be on any email list." };
    }
  });
  if (move !== "seen") await syncApplication(id);
  return r;
}

/** Everyone who may be emailed later: said nothing against it, and isn't a client. */
export function emailableWhere(): Prisma.ApplicationWhereInput {
  return { emailState: "ok", orgId: null };
}

/* ---------------------------------- Reads --------------------------------- */

export const newLeadsWhere = (now = new Date()): Prisma.ApplicationWhereInput => ({ orgId: null, OR: [{ status: "new", OR: [{ fit: null }, { fit: "good" }] }, { fit: "not_yet", outcome: null, recheckAt: { lte: now } }] });

/** The new pile: anyone unread, and anyone due to be asked again. Newest first, plus unread bad fits so you can see they were handled. */
export async function leadInbox(now = new Date()) {
  const rows = await prisma.application.findMany({ where: { orgId: null, outcome: null, OR: [{ status: { in: ["new", "reviewing"] }, fit: { not: "not_yet" } }, { status: { in: ["new", "reviewing"] }, fit: null }, { status: "new" }, { recheckAt: { lte: now } }] }, orderBy: { createdAt: "desc" }, take: 60 });
  return rows.map((a) => ({ id: a.id, name: a.name, company: a.company, info: [a.whatYouSell === MISSING ? null : a.whatYouSell.slice(0, 80), a.revenueRange === MISSING ? null : `${a.revenueRange}${a.source === "tally" ? " a month" : ""}`].filter(Boolean).join(", "), fit: a.fit as Fit | null, unread: a.status === "new", isNew: (a.status === "new" && a.fit !== "not_yet") || (a.fit === "not_yet" && a.recheckAt !== null && a.recheckAt <= now), askAgain: a.fit === "not_yet" && a.recheckAt !== null && a.recheckAt <= now, createdAt: a.createdAt }));
}

export async function leadRecord(id: string) {
  const a = await prisma.application.findUnique({ where: { id }, include: { events: { orderBy: { at: "asc" } }, prospect: { include: { touches: { orderBy: { at: "asc" }, take: 50 } } } } });
  if (!a) return null;
  const history = [
    ...(a.prospect?.touches ?? []).map((t) => ({ at: t.at, text: t.note ?? t.kind.replace(/_/g, " ") })),
    ...(a.events.some((e) => e.key?.startsWith("form:")) ? [] : [{ at: a.createdAt, text: "Filled in the form on the site" }]),
    ...a.events.map((e) => ({ at: e.at, text: e.text })),
  ].sort((x, y) => x.at.getTime() - y.at.getTime());
  return { app: a, history };
}

export type BoardPerson = { key: string; name: string; from: string; next: string; late: boolean; href: string };
export type Board = { replied: BoardPerson[]; booked: BoardPerson[]; deciding: BoardPerson[]; warm: BoardPerson[]; counts: { replied: number; booked: number; deciding: number; warm: number } };

/** Everyone in conversation, from outreach and from the form, in one place. */
export async function leadBoard(now = new Date()): Promise<Board> {
  const today = dueIn(0, now);
  const [prospects, apps] = await Promise.all([
    prisma.prospect.findMany({ where: { state: { in: ["replied", "booked", "call_ready", "showed", "proposal", "follow_up"] } }, orderBy: { nextActionDueAt: { sort: "asc", nulls: "first" } }, take: 1000, include: { applications: { select: { id: true }, take: 1 } } }),
    prisma.application.findMany({ where: { orgId: null, outcome: null, prospectId: null, OR: [{ status: "call_booked" }, { fit: "not_yet" }] }, orderBy: { nextActionDue: { sort: "asc", nulls: "first" } }, take: 1000 }),
  ]);
  const cols: Record<keyof Board["counts"], BoardPerson[]> = { replied: [], booked: [], deciding: [], warm: [] };
  const line = (action: string | null, due: Date | null) => ({ next: action ? `${action}${due ? `, ${formatDate(due, "short")}` : ""}` : "Needs a next step", late: !action || !due || due < new Date(today.getTime() - 43_200_000) });
  for (const p of prospects) {
    const col = p.state === "replied" ? "replied" : p.state === "booked" || p.state === "call_ready" ? "booked" : p.state === "follow_up" && p.outreachStep === "done" ? "warm" : "deciding";
    cols[col].push({ key: `p${p.id}`, name: p.contactName || p.company, from: p.channel ?? "Outreach", ...line(p.nextAction, p.nextActionDueAt), href: `/admin/prospects/${p.id}` });
  }
  for (const a of apps) cols[a.status === "call_booked" ? "booked" : "warm"].push({ key: `a${a.id}`, name: a.name, from: "The form", ...line(a.nextAction, a.nextActionDue), href: `/admin/leads?lead=${a.id}` });
  const counts = { replied: cols.replied.length, booked: cols.booked.length, deciding: cols.deciding.length, warm: cols.warm.length };
  return { replied: cols.replied.slice(0, 8), booked: cols.booked.slice(0, 8), deciding: cols.deciding.slice(0, 8), warm: cols.warm.slice(0, 8), counts };
}

export { syncProspect };
