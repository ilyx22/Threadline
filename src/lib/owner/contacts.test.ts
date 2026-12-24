import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { prisma } from "@/lib/db/client";
import { addContacts, linkedInUrl, parseContacts, stateCode } from "./contacts";
import { importPeople } from "@/lib/dream100/pages";
import { linkProspect } from "@/lib/inbox";
import { importIgRows } from "./ig-import";
import { currentStep } from "./outreach";
import { logLinkedIn, tickOff, undoEvent, snapshot } from "./outreach-log";
import { samePerson } from "./stop-list";

const stamp = Date.now();
const digits = String(stamp).slice(-4);
const co = (n: string) => `Contact ${stamp} ${n}`;
const now = new Date("2032-04-14T17:00:00Z");
const userId = `u-${stamp}`;
const get = (n: string) => prisma.prospect.findFirstOrThrow({ where: { company: co(n) } });
const base = { name: "Pat Lee", state: "TX" };

after(async () => void (await prisma.prospect.deleteMany({ where: { company: { startsWith: `Contact ${stamp}` } } })));

describe("adding people for LinkedIn and calls", () => {
  it("reads a list, joins split names and says which rows it left out", () => {
    const r = parseContacts('﻿First Name,Last Name,Company,Mobile Phone,State\nPat,Lee,"Lee, Inc",(312) 555-0100,Illinois\nSam,Roe,Roe Co,020 7946 0958,TX\nKim,Day,Day Co,312-555-0101,\n\n', "calls");
    assert.deepEqual(r.rows.map((x) => [x.name, x.company, x.phone]), [["Pat Lee", "Lee, Inc", "(312) 555-0100"]]);
    assert.deepEqual(r.skipped.map((s) => s.line), [3, 4]);
    assert.throws(() => parseContacts("Name,Company\nA,B", "calls"), /Phone/);
    assert.throws(() => parseContacts("Foo\nA", "linkedin"), /Name and Company/);
  });

  it("knows a LinkedIn address and a state", () => {
    assert.equal(linkedInUrl("linkedin.com/in/Pat-Lee?utm=1"), "https://www.linkedin.com/in/pat-lee/");
    assert.equal(linkedInUrl("https://evil.example/linkedin.com/in/x"), null);
    assert.deepEqual([stateCode("texas"), stateCode("tx"), stateCode("ZZ")], ["TX", "TX", null]);
  });

  it("adds once, fills blanks, and never brings back someone who said stop", async () => {
    const row = { ...base, company: co("a"), phone: `312 555 ${digits}` };
    assert.deepEqual(await addContacts(prisma, [row, row], "calls", "test"), { created: 1, existing: 1, closed: 0 });
    await addContacts(prisma, [{ ...row, name: "P. Lee", company: "Other name", email: "pat@example.com" }], "calls", "test"); // same number, same person
    const p = await get("a");
    assert.equal(p.email, "pat@example.com");
    const t = await tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "never", userId, now, note: "Please stop" });
    const stopped = await get("a");
    assert.ok(stopped.noContactAt);
    assert.equal(stopped.state, "lost");
    assert.deepEqual(await addContacts(prisma, [row], "linkedin", "test"), { created: 0, existing: 0, closed: 1 });
    await assert.rejects(tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "no_answer", userId, now }), /already ticked off/);
    await undoEvent(t.eventId, now);
    assert.equal((await get("a")).noContactAt, null);
  });

  it("keeps the time they asked for, drops a wrong number, and undo puts it back", async () => {
    await addContacts(prisma, [{ ...base, company: co("b"), phone: `214 555 ${digits}` }], "calls", "test");
    const p = await get("b");
    const tick = (count: number, outcome: string, extra = {}) => tickOff({ prospectId: p.id, step: "call", count, outcome, userId, now, ...extra });
    await assert.rejects(tick(0, "callback"), /day and time/);
    await assert.rejects(tick(0, "callback", { when: new Date("2032-04-14T16:00:00Z") }), /day and time/);
    await tick(0, "callback", { when: new Date("2032-04-16T12:00:00Z"), angle: "time", seconds: 95, note: "Ring Friday" });
    assert.equal((await get("b")).nextActionDueAt!.toISOString(), "2032-04-16T12:00:01.000Z");
    const e = await prisma.outreachEvent.findFirstOrThrow({ where: { prospectId: p.id } });
    assert.deepEqual([e.angle, e.seconds, e.note], ["time", 95, "Ring Friday"]);
    const w = await tick(1, "wrong_number");
    assert.equal((await get("b")).phone, null);
    await undoEvent(w.eventId, now);
    assert.ok((await get("b")).phone);
  });

  it("records a LinkedIn request without moving someone off their real next step", async () => {
    const p = await prisma.prospect.create({ data: { company: co("d100"), contactName: "Pat Lee", channel: "dream100", state: "qualified_a", linkedinUrl: "https://www.linkedin.com/in/pat/" } });
    const r = await logLinkedIn({ prospectId: p.id, move: "requested", userId, now });
    const sent = await get("d100");
    assert.deepEqual([sent.state, sent.outreachStep, sent.firstTouchAt], ["qualified_a", null, null]);
    assert.ok(sent.liRequestedAt);
    await assert.rejects(logLinkedIn({ prospectId: p.id, move: "requested", userId, now }), /already/);
    await undoEvent(r.eventId, now);
    assert.equal(snapshot(await get("d100")), snapshot(p));
    await assert.rejects(logLinkedIn({ prospectId: p.id, move: "accepted", userId, now }), /already/);
  });

  it("can still undo a tick saved before the new fields existed", async () => {
    await addContacts(prisma, [{ ...base, company: co("old"), phone: `512 555 ${digits}` }], "calls", "test");
    const p = await get("old");
    const t = await tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "no_answer", userId, now });
    const e = await prisma.outreachEvent.findUniqueOrThrow({ where: { id: t.eventId } });
    const strip = (j: string) => { const o = JSON.parse(j) as Record<string, unknown>; for (const k of ["phone", "noContactAt", "liRequestedAt", "liAcceptedAt", "liWithdrawnAt"]) delete o[k]; return JSON.stringify(o); };
    await prisma.outreachEvent.update({ where: { id: e.id }, data: { before: strip(e.before), after: strip(e.after) } });
    await undoEvent(e.id, now);
    const back = await get("old");
    assert.ok(back.phone, "undo must not wipe a field the old record never knew about");
    assert.equal(back.outreachCount, 0);
  });
});

describe("people who asked to be left alone", () => {
  const who = { name: "Jo Stone", company: `${co("stop")} LLC`, phone: `303 555 ${digits}`, state: "CO", email: `jo${stamp}@example.com`, website: `https://stop${stamp}.example.com` };
  const active = () => prisma.prospect.count({ where: { contactName: { equals: "Jo Stone", mode: "insensitive" }, company: { contains: `${stamp} stop` }, noContactAt: null } });

  it("stop on every channel and can't come back through any import, until undone", async () => {
    await addContacts(prisma, [who], "calls", "test");
    // The same person, already on the Instagram list under a shorter firm name.
    await prisma.prospect.create({ data: { company: co("stop"), contactName: "jo stone", channel: "instagram", igHandle: `jo${stamp}`, igStage: "to_dm" } });
    const p = await prisma.prospect.findFirstOrThrow({ where: { email: who.email } });
    const org = await prisma.organization.findFirst({ where: { kind: "internal" }, select: { id: true } });
    if (org) await prisma.task.create({ data: { orgId: org.id, title: "Ring Jo", kind: "ops", entityType: "prospect", entityId: p.id } });
    const t = await tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "never", userId, now });
    assert.equal(await active(), 0);
    assert.equal(await prisma.task.count({ where: { entityId: p.id, status: "open" } }), 0);
    const ig = await importIgRows(prisma, [{ handle: `other${stamp}`, name: "Jo Stone", firm: co("stop"), site: "", detail: "", url: "", score: "", followers: "", tag: "" } as never]);
    assert.deepEqual([ig.created, ig.stopped], [0, 1]);
    const d = await importPeople(prisma, [{ name: "Jo Stone", company: `The ${co("stop")}, Inc.`, noticed: "x", links: [], tier: "a" }]);
    assert.deepEqual([d.created, d.stopped], [0, 1]);
    assert.equal((await addContacts(prisma, [{ ...who, name: "J Stone", company: co("stop other") }], "calls", "test")).closed, 1); // same phone and email
    await undoEvent(t.eventId, now);
    assert.equal(await active(), 2);
    await prisma.task.deleteMany({ where: { entityId: p.id } });
  });

  it("an email asking to stop takes them off the call list, and a real reply joins up with their number", async () => {
    const row = (n: string, d: string) => ({ ...base, name: `Reply ${n}`, company: co(n), phone: `720 555 ${d}`, email: `${n}${stamp}@example.com` });
    await addContacts(prisma, [row("unsub", String(Number(digits) + 1).padStart(4, "0").slice(-4)), row("keen", String(Number(digits) + 2).padStart(4, "0").slice(-4))], "calls", "test");
    const org = (await prisma.organization.findFirst({ where: { kind: "internal" }, select: { id: true } })) ?? (await prisma.organization.create({ data: { slug: `int-${stamp}`, name: "Internal", kind: "internal", synthetic: true }, select: { id: true } }));
    const inq = (n: string) => prisma.inquiry.create({ data: { orgId: org.id, name: `Reply ${n}`, email: `${n}${stamp}@EXAMPLE.com`, channel: "email", source: "outbound", occurredAt: now, evidenceBasis: "measured", evidenceSource: "test" } });
    const [a, b] = [await inq("unsub"), await inq("keen")];
    await linkProspect(a.id, "unsubscribe", now);
    await linkProspect(b.id, "interested", now);
    assert.ok((await get("unsub")).noContactAt);
    const keen = await get("keen");
    assert.equal(keen.state, "replied");
    assert.equal((await prisma.inquiry.findUniqueOrThrow({ where: { id: b.id } })).prospectId, keen.id);
    await prisma.inquiry.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  });

  it("knows the same firm however it's written, but not two people at one firm", () => {
    assert.ok(samePerson({ name: "Jo Stone", company: "Smith & Co, LLC" }, { name: "jo stone", company: "Smith and Co" }));
    assert.ok(!samePerson({ name: "Jo Stone", company: "Smith LLC" }, { name: "Al Stone", company: "Smith LLC" }));
    assert.ok(!samePerson({ name: "Jo Stone", company: "LLC" }, { name: "Jo Stone", company: "Inc" }));
    assert.ok(!samePerson({ name: "Jo Stone", website: "https://linkedin.com/in/a" }, { name: "Jo Stone", website: "https://linkedin.com/in/b" }));
  });

  it("a wrong number waits for a new one, and a Friday retry lands on Monday", async () => {
    await addContacts(prisma, [{ ...base, company: co("wrong"), phone: `469 555 ${digits}` }], "calls", "test");
    const p = await get("wrong");
    await tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "wrong_number", userId, now });
    await assert.rejects(tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "no_answer", userId, now }), /no number/);
    await addContacts(prisma, [{ ...base, company: co("wrong"), phone: `972 555 ${digits}` }], "calls", "test");
    const back = await get("wrong");
    assert.deepEqual([currentStep(back), back.phone], ["call", `+1972555${digits}`]);
    const friday = new Date("2032-04-16T17:00:00Z");
    await tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "no_answer", userId, now: friday });
    assert.equal((await get("wrong")).nextActionDueAt!.toISOString().slice(0, 10), "2032-04-19");
  });
});
