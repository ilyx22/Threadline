import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { prisma } from "@/lib/db/client";
import { dateProblem, keyDays, messagesFor, weekOneSteps, type WeekOneInput } from "./plan";
import { markWon, moveWeek, tickStep, weekOneDue, weekOneView, type WonInput } from "./won";

const stamp = Date.now();
const ET = "America/New_York";
const now = new Date("2027-01-05T20:00:00Z"); // Tuesday 3pm Eastern
const setup = new Date("2027-01-07T18:00:00Z"); // Thursday 1pm
const session = new Date("2027-01-11T19:00:00Z"); // Monday 2pm
const plan: WeekOneInput = { wonAt: now, setupCallAt: setup, sessionAt: session, payment: "start", timeZone: ET };

describe("the first week plan", () => {
  it("puts every step in order, inside the right window", () => {
    const steps = weekOneSteps(plan);
    const by = Object.fromEntries(steps.map((s) => [s.key, s]));
    assert.equal(new Set(steps.map((s) => s.key)).size, steps.length, "no repeated step");
    assert.deepEqual(keyDays(plan), { won: "2027-01-05", setup: "2027-01-07", session: "2027-01-11", refund: "2027-01-14" });
    for (const s of steps) assert.ok(s.due > now, `${s.key} is due after they said yes`);
    for (const k of ["note", "slack", "email", "kit", "login", "check12", "profiles", "remind", "c_slack", "c_form", "c_accounts"]) assert.ok(by[k].due <= setup, `${k} before the setup call`);
    for (const k of ["strategy", "scripts", "testreply", "c_test", "c_scripts"]) assert.ok(by[k].due > setup && by[k].due < session, `${k} between the calls`);
    assert.ok(by.scripts.due < by.c_scripts.due);
    assert.ok(by.firstvideo.due > session && by.firstvideo.due < by.c_video.due);
    assert.ok(by.charge5 && !by.half27);
  });

  it("works for every sensible pair of dates, payment and time zone", () => {
    for (const timeZone of [ET, "America/Los_Angeles", "Pacific/Honolulu"])
      for (let a = 0; a <= 3; a++)
        for (let b = 1; b <= 6; b++) {
          const i: WeekOneInput = { wonAt: now, setupCallAt: new Date(now.getTime() + a * 86_400_000 + 3_600_000), sessionAt: new Date(now.getTime() + (a + b) * 86_400_000 + 3_600_000), payment: "half", timeZone };
          if (dateProblem(i)) assert.fail(`${timeZone} ${a} ${b}: ${dateProblem(i)}`);
          for (const s of weekOneSteps(i)) assert.ok(s.due >= now, `${timeZone} ${a} ${b} ${s.key}`);
        }
  });

  it("refuses dates that break the promise", () => {
    assert.match(dateProblem({ ...plan, setupCallAt: new Date("2027-01-04T18:00:00Z") })!, /before/);
    assert.match(dateProblem({ ...plan, sessionAt: setup })!, /one day after/);
    assert.match(dateProblem({ ...plan, sessionAt: new Date("2027-01-15T18:00:00Z") })!, /within 6 days/);
  });

  it("writes messages with the real dates, in their time, and nothing we don't say", () => {
    const c = { ...plan, firstName: "Dan", kitAddress: "12 Main St" };
    const all = weekOneSteps(plan).flatMap((s) => messagesFor(s.key, c).map((m) => m.text)).join("\n");
    assert.match(all, /Thursday, January 7 at 1:00 PM EST/);
    assert.match(all, /by Thursday, January 14, you get your money back, minus the filming kit/);
    assert.doesNotMatch(all, /—|viral|guarantee|cycle|\$/i);
  });
});

describe("Won", () => {
  let actor: { userId: string; name: string; role: "super_admin" };
  const apps: string[] = [];
  const prospects: string[] = [];
  before(async () => {
    const u = await prisma.user.create({ data: { email: `won.${stamp}@threadline.example`, name: "Won QA", passwordHash: "x" } });
    actor = { userId: u.id, name: u.name, role: "super_admin" };
  });
  after(async () => {
    const orgs = [...(await prisma.application.findMany({ where: { id: { in: apps } }, select: { orgId: true } })), ...(await prisma.prospect.findMany({ where: { id: { in: prospects } }, select: { orgId: true } }))].flatMap((r) => (r.orgId ? [r.orgId] : []));
    const eng = await prisma.engagement.findMany({ where: { orgId: { in: orgs } }, select: { id: true } });
    await prisma.crmOutbox.deleteMany({ where: { entityId: { in: [...orgs, ...apps, ...eng.map((e) => e.id)] } } });
    await prisma.crmLink.deleteMany({ where: { entityId: { in: [...orgs, ...apps, ...eng.map((e) => e.id)] } } });
    await prisma.application.deleteMany({ where: { id: { in: apps } } });
    await prisma.prospect.deleteMany({ where: { id: { in: prospects } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.delete({ where: { id: actor.userId } });
  });
  const input = (over: Partial<WonInput>): WonInput => ({ name: "Dan Reed", company: `Reed ${stamp}`, email: `dan.${stamp}@reed.example`, timeZone: ET, setupCallAt: setup, sessionAt: session, payment: "start", ...over });
  const applicant = async (tag: string) => {
    const a = await prisma.application.create({ data: { name: "Dan Reed", email: `${tag}.${stamp}@reed.example`, company: `Reed ${stamp}`, website: `https://${tag}${stamp}.example`, source: "tally", fit: "good", status: "call_booked", whatYouSell: "x", revenueRange: "$50K+", contentProcess: "x", peopleInvolved: "x", publishCadence: "x", biggestBottleneck: "x", founderHours: "x", successLooksLike: "x", urgency: "x" } });
    apps.push(a.id);
    return a.id;
  };

  it("makes the workspace and the week, sends nothing, and pressing twice changes nothing", async () => {
    const applicationId = await applicant("one");
    const jobs = () => prisma.job.count({ where: { type: "email.send", payload: { contains: `${stamp}@reed.example` } } });
    const emailsBefore = await jobs();
    const [a, b] = await Promise.all([markWon(actor, input({ applicationId }), now), markWon(actor, input({ applicationId }), now)]);
    const c = await markWon(actor, input({ applicationId, setupCallAt: new Date("2027-01-08T18:00:00Z") }), now);
    assert.equal(a.orgId, b.orgId);
    assert.equal(c.orgId, a.orgId);
    assert.deepEqual([a.already, b.already].sort(), [false, true]);
    assert.equal(c.already, true);
    const v = (await weekOneView(a.orgId))!;
    assert.equal(v.tasks.length, weekOneSteps(plan).length);
    assert.equal(v.week.setupCallAt.toISOString(), setup.toISOString(), "the first press wins");
    assert.equal(await prisma.task.count({ where: { orgId: a.orgId } }), v.tasks.length, "no other starter tasks");
    assert.equal(await prisma.invitation.count({ where: { orgId: a.orgId } }), 0);
    assert.equal(await jobs(), emailsBefore, "no email queued");
    const e = await prisma.engagement.findFirstOrThrow({ where: { orgId: a.orgId } });
    assert.deepEqual([e.status, e.currency, e.periodFeeMinor, e.initialPeriods], ["draft", "USD", 375_000, 6]);
    assert.equal(v.org.timezone, ET);
  });

  it("works from an outreach person too, twice at once, with one client at the end", async () => {
    const p = await prisma.prospect.create({ data: { company: `Prospect ${stamp}`, contactName: "Ana", state: "proposal", channel: "linkedin" } });
    prospects.push(p.id);
    const go = () => markWon(actor, input({ prospectId: p.id, company: `Prospect ${stamp}`, email: `ana.${stamp}@p.example` }), now);
    const [a, b] = await Promise.all([go(), go()]);
    assert.equal(a.orgId, b.orgId);
    assert.equal(await prisma.organization.count({ where: { name: `Prospect ${stamp}` } }), 1);
    assert.equal((await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } })).state, "won");
  });

  it("finishes a press that stopped halfway", async () => {
    const applicationId = await applicant("half");
    const { orgId } = await markWon(actor, input({ applicationId }), now);
    await prisma.weekOne.delete({ where: { orgId } });
    await prisma.task.deleteMany({ where: { orgId, entityId: { in: ["kit", "setup"] } } });
    const again = await markWon(actor, input({ applicationId }), now);
    assert.equal(again.orgId, orgId);
    assert.equal((await weekOneView(orgId))!.tasks.length, weekOneSteps(plan).length);
  });

  it("moving a date moves open steps and leaves finished ones", async () => {
    const applicationId = await applicant("move");
    const { orgId } = await markWon(actor, input({ applicationId }), now);
    await tickStep(orgId, "kit", true);
    const due = async (key: string) => (await prisma.task.findFirstOrThrow({ where: { orgId, entityId: key } })).dueDate!.toISOString();
    const [kit, refund] = [await due("kit"), await due("refund")];
    await moveWeek(orgId, { setupCallAt: new Date(setup.getTime() + 86_400_000), sessionAt: new Date(session.getTime() + 86_400_000) });
    assert.equal(await due("kit"), kit);
    assert.equal(new Date(await due("refund")).getTime() - new Date(refund).getTime(), 86_400_000);
    await assert.rejects(moveWeek(orgId, { setupCallAt: setup, sessionAt: setup }), /one day after/);
    await assert.rejects(tickStep(orgId, "nope", true), /no longer exists/);
    const rows = await weekOneDue(new Date("2027-01-06T00:00:00Z"));
    assert.ok((rows.find((r) => r.orgId === orgId)?.count ?? 0) >= 3);
  });

  it("the deal already in Attio becomes the client's deal", async () => {
    const applicationId = await applicant("deal");
    await prisma.crmLink.create({ data: { provider: "attio", entityType: "application", entityId: applicationId, remoteObject: "deals", remoteId: `deal-${stamp}` } });
    const { orgId } = await markWon(actor, input({ applicationId }), now);
    const e = await prisma.engagement.findFirstOrThrow({ where: { orgId } });
    const link = await prisma.crmLink.findFirstOrThrow({ where: { remoteId: `deal-${stamp}` } });
    assert.deepEqual([link.entityType, link.entityId], ["engagement", e.id]);
  });
});
