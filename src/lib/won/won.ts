import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import type { Role } from "@/lib/domain/enums";
import { ProvisionError, provisionClientWorkspace } from "@/lib/commercial/provision";
import { PAYMENTS, WEEK_ONE, dateProblem, weekOneSteps, type Payment, type WeekOneInput } from "./plan";

/**
 * "Won": makes the client's workspace and lays out the first week. Safe to press
 * twice, and safe to press again if it stopped halfway: the workspace is keyed
 * to the lead, the week to the workspace, and each step to its name.
 *
 * It sends nothing to anyone. The login email is a separate button.
 */
type Actor = { userId: string; name: string; role: Role };
export type WonSource = { applicationId?: string | null; prospectId?: string | null };

/** Who is being won, whichever page the button was pressed on. */
export async function wonLead(s: WonSource) {
  const include = { prospect: true } as const;
  const app = s.applicationId
    ? await prisma.application.findUnique({ where: { id: s.applicationId }, include })
    : s.prospectId
      ? await prisma.application.findFirst({ where: { prospectId: s.prospectId }, orderBy: { createdAt: "desc" }, include })
      : null;
  const prospect = app?.prospect ?? (s.prospectId ? await prisma.prospect.findUnique({ where: { id: s.prospectId } }) : null);
  if (!app && !prospect) return null;
  return {
    applicationId: app?.id ?? null,
    prospectId: prospect?.id ?? null,
    orgId: app?.orgId ?? prospect?.orgId ?? null,
    name: app?.name ?? prospect?.contactName ?? "",
    company: app?.company ?? prospect?.company ?? "",
    email: app?.email ?? "",
    website: app?.website ?? prospect?.website ?? null,
  };
}

export type WonInput = WonSource & {
  name: string;
  company: string;
  email: string;
  timeZone: string;
  setupCallAt: Date;
  sessionAt: Date;
  payment: Payment;
  phoneModel?: string | null;
  kitAddress?: string | null;
  accounts?: string | null;
  slackPeople?: string | null;
  firstWin?: string | null;
};

export async function markWon(actor: Actor, input: WonInput, now = new Date()): Promise<{ orgId: string; already: boolean }> {
  const lead = await wonLead(input);
  if (!lead) throw new WorkflowError("That person no longer exists.");
  let orgId = lead.orgId;
  if (!orgId) {
    const problem = dateProblem({ ...input, wonAt: now });
    if (problem) throw new WorkflowError(problem);
    const base = input.company.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";
    for (let n = 0; !orgId; n++) {
      if (n > 50) throw new WorkflowError("That business name is used too many times. Change it a little and try again.");
      const slug = n ? `${base}-${n + 1}` : base;
      if (await prisma.organization.findUnique({ where: { slug }, select: { id: true } })) continue;
      try {
        const { org } = await provisionClientWorkspace(actor, {
          name: input.company, slug, website: lead.website, currency: "USD", timezone: input.timeZone, geography: "United States",
          founder: { name: input.name, email: input.email }, offerKey: "monthly_usd", feeOverrides: { setupFeeMinor: 0, periodFeeMinor: PAYMENTS[input.payment].periodFeeMinor },
          platforms: ["linkedin", "instagram", "youtube_shorts", "tiktok", "facebook"], cadencePerWeek: 7,
          sourceApplicationId: lead.applicationId, sourceProspectId: lead.prospectId, invite: false, starterTasks: false,
        });
        orgId = org.id;
      } catch (e) {
        if (!(e instanceof ProvisionError)) throw e;
        // Pressed twice at the same moment: use the one that got there first. Name just taken: try the next.
        orgId = (await wonLead(input))?.orgId ?? null;
        if (!orgId && !/slug/.test(e.message)) throw new WorkflowError(e.message);
      }
    }
  }
  return { orgId, already: await layOutWeek(orgId, input, now) };
}

/** Create the week if it isn't there. Returns true when it already was. */
async function layOutWeek(orgId: string, input: WonInput, now: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockWeek(tx, orgId);
    if (await tx.weekOne.findUnique({ where: { orgId }, select: { id: true } })) return true;
    const { timezone } = await tx.organization.findUniqueOrThrow({ where: { id: orgId }, select: { timezone: true } });
    const plan: WeekOneInput = { wonAt: now, setupCallAt: input.setupCallAt, sessionAt: input.sessionAt, payment: input.payment, timeZone: timezone };
    const problem = dateProblem(plan);
    if (problem) throw new WorkflowError(problem);
    await tx.weekOne.create({
      data: { orgId, wonAt: now, setupCallAt: input.setupCallAt, sessionAt: input.sessionAt, clientEmail: input.email, payment: input.payment, phoneModel: input.phoneModel || null, kitAddress: input.kitAddress || null, accounts: input.accounts || null, slackPeople: input.slackPeople || null, firstWin: input.firstWin || null },
    });
    await tx.organization.update({ where: { id: orgId }, data: { nextFilmingAt: input.sessionAt } });
    await syncSteps(tx, orgId, plan);
    return false;
  });
}

const lockWeek = (tx: Prisma.TransactionClient, orgId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"week:" + orgId}))`;

/** Add any missing step and move the dates of the ones still open. */
async function syncSteps(tx: Prisma.TransactionClient, orgId: string, i: WeekOneInput) {
  const have = new Map((await tx.task.findMany({ where: { orgId, entityType: WEEK_ONE }, select: { id: true, entityId: true, status: true } })).map((t) => [t.entityId, t]));
  for (const s of weekOneSteps(i)) {
    const t = have.get(s.key);
    if (!t) await tx.task.create({ data: { orgId, title: s.title, description: s.how, kind: s.kind, audience: s.who === "you" ? "internal" : "client", priority: "high", dueDate: s.due, estimateMin: s.minutes, entityType: WEEK_ONE, entityId: s.key } });
    else if (t.status === "open" || t.status === "in_progress") await tx.task.update({ where: { id: t.id }, data: { dueDate: s.due } });
  }
}

/** Move the setup call or the filming day; every open step moves with it. */
export async function moveWeek(orgId: string, dates: { setupCallAt: Date; sessionAt: Date }) {
  await prisma.$transaction(async (tx) => {
    await lockWeek(tx, orgId);
    const w = await tx.weekOne.findUnique({ where: { orgId }, include: { org: { select: { timezone: true, nextFilmingAt: true } } } });
    if (!w) throw new WorkflowError("There is no first week for this client.");
    const i: WeekOneInput = { wonAt: w.wonAt, ...dates, payment: w.payment as Payment, timeZone: w.org.timezone };
    const problem = dateProblem(i);
    if (problem) throw new WorkflowError(problem);
    await tx.weekOne.update({ where: { orgId }, data: dates });
    // Only while the first session is still the next one.
    if (!w.org.nextFilmingAt || w.org.nextFilmingAt.getTime() === w.sessionAt.getTime()) await tx.organization.update({ where: { id: orgId }, data: { nextFilmingAt: dates.sessionAt } });
    await syncSteps(tx, orgId, i);
  });
}

/** Tick or untick one step. Only a first-week step of that client can be changed here. */
export async function tickStep(orgId: string, key: string, done: boolean, now = new Date()) {
  const r = await prisma.task.updateMany({ where: { orgId, entityType: WEEK_ONE, entityId: key }, data: done ? { status: "done", completedAt: now } : { status: "open", completedAt: null } });
  if (!r.count) throw new WorkflowError("That step no longer exists.");
}

export const NOTE_FIELDS = [
  ["pains", "What's hurting, in their words"],
  ["win", "What a good month 1, 3 and 6 looks like to them"],
  ["worries", "What worried them, and what you said"],
  ["promised", "Anything you promised that isn't in the agreement (or \"none\")"],
  ["value", "What one new client is worth to them"],
  ["personal", "Three personal details"],
  ["links", "Call recording and signed agreement"],
] as const;
export type NoteKey = (typeof NOTE_FIELDS)[number][0];

export async function saveNote(orgId: string, note: Partial<Record<NoteKey, string>>) {
  const r = await prisma.weekOne.updateMany({ where: { orgId }, data: { note: JSON.stringify(note) } });
  if (!r.count) throw new WorkflowError("There is no first week for this client.");
}

const parsed = <T extends object>(json: string | undefined): Partial<T> => {
  try {
    return JSON.parse(json ?? "{}") as Partial<T>;
  } catch {
    return {};
  }
};

export async function weekOneView(orgId: string) {
  const w = await prisma.weekOne.findUnique({
    where: { orgId },
    include: { org: { select: { id: true, name: true, slug: true, timezone: true, nextFilmingAt: true, invitations: { orderBy: { createdAt: "desc" }, take: 1, select: { state: true, email: true } }, brandBrain: { select: { founder: true } } } } },
  });
  if (!w) return null;
  const tasks = await prisma.task.findMany({ where: { orgId, entityType: WEEK_ONE }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] });
  return { week: w, org: w.org, tasks, note: parsed<Record<NoteKey, string>>(w.note), founder: parsed<{ name: string }>(w.org.brandBrain?.founder).name ?? "" };
}

/** Our open first-week steps due before `end`, one row per client. */
export async function weekOneDue(end: Date) {
  const rows = await prisma.task.groupBy({ by: ["orgId"], where: { entityType: WEEK_ONE, audience: "internal", status: { in: ["open", "in_progress"] }, dueDate: { lt: end }, org: { synthetic: false } }, _count: { id: true } });
  if (!rows.length) return [];
  const orgs = await prisma.organization.findMany({ where: { id: { in: rows.map((r) => r.orgId) } }, select: { id: true, name: true } });
  return rows.map((r) => ({ orgId: r.orgId, name: orgs.find((o) => o.id === r.orgId)?.name ?? "Client", count: r._count.id }));
}
