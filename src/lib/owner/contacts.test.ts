import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { prisma } from "@/lib/db/client";
import { addContacts, linkedInUrl, parseContacts, stateCode } from "./contacts";
import { logLinkedIn, tickOff, undoEvent, snapshot } from "./outreach-log";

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
