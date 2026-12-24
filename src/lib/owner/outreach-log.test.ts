import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { prisma } from "@/lib/db/client";
import { kpiValuesBetween } from "@/lib/data/owner-kpis";
import { countedKpis, setIgStage, snapshot, tickOff, undoEvent } from "./outreach-log";
import { ukToday, ymdToDate } from "./kpis";

const stamp = Date.now();
const userId = `u-${stamp}`;
// A day nothing else uses, so counts are exact on a shared database.
const now = new Date("2032-03-10T09:00:00Z");
const day = ukToday(now);
let n = 0;
const make = (data: Record<string, unknown> = {}) =>
  prisma.prospect.create({ data: { company: `Tick ${stamp}-${++n}`, channel: "instagram", igHandle: `tick${stamp}${n}`, igStage: "to_dm", state: "new", nextAction: "Send Instagram opener", nextActionDueAt: new Date("2032-03-10T12:00:00Z"), ...data } });
const counted = async () => (await countedKpis(day, day))[day] ?? {};

before(async () => {
  await prisma.outreachEvent.deleteMany({ where: { day: ymdToDate(day) } });
  await prisma.ownerKpiEntry.deleteMany({ where: { date: ymdToDate(day) } });
});
after(async () => {
  await prisma.prospect.deleteMany({ where: { company: { startsWith: `Tick ${stamp}` } } });
  await prisma.ownerKpiEntry.deleteMany({ where: { date: ymdToDate(day) } });
});

describe("ticking people off", () => {
  it("counts once, records the touch and sets the next step", async () => {
    const p = await make();
    const base = (await counted()).ig_dms ?? 0;
    const r = await tickOff({ prospectId: p.id, step: "ig_opener", count: 0, outcome: "sent", variant: "B", userId, now });
    assert.equal((await counted()).ig_dms, base + 1);
    const a = await prisma.prospect.findUniqueOrThrow({ where: { id: p.id }, include: { touches: true } });
    assert.equal(a.igStage, "opener_sent");
    assert.equal(a.outreachStep, "ig_nudge_1");
    assert.equal(a.state, "contacted");
    assert.equal(a.nextActionDueAt!.toISOString().slice(0, 10), "2032-03-11");
    assert.equal(a.touches.length, 1);
    assert.equal(a.touches[0].messageVersion, "IG-B");
    assert.match(r.next, /1 of 2/);
  });

  it("refuses a second click and a stale page, and counts only one of two at once", async () => {
    const p = await make();
    const base = (await counted()).ig_dms ?? 0;
    const tick = () => tickOff({ prospectId: p.id, step: "ig_opener", count: 0, outcome: "sent", userId, now });
    const both = await Promise.allSettled([tick(), tick()]);
    assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
    await assert.rejects(tick(), /already ticked off/);
    assert.equal((await counted()).ig_dms, base + 1);
    assert.equal(await prisma.prospectTouch.count({ where: { prospectId: p.id } }), 1);
  });

  it("undo puts everything back exactly, and a redo counts once", async () => {
    const p = await make();
    const base = (await counted()).ig_dms ?? 0;
    const r = await tickOff({ prospectId: p.id, step: "ig_opener", count: 0, outcome: "sent", userId, now });
    await undoEvent(r.eventId);
    const back = await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(snapshot(back), snapshot(p));
    assert.equal(await prisma.prospectTouch.count({ where: { prospectId: p.id } }), 0);
    assert.equal((await counted()).ig_dms ?? 0, base);
    await assert.rejects(undoEvent(r.eventId), /already undone/);
    await tickOff({ prospectId: p.id, step: "ig_opener", count: 0, outcome: "sent", userId, now });
    assert.equal((await counted()).ig_dms, base + 1);
  });

  it("won't undo an older tick once something newer has happened", async () => {
    const p = await make();
    const one = await tickOff({ prospectId: p.id, step: "ig_opener", count: 0, outcome: "sent", userId, now });
    await tickOff({ prospectId: p.id, step: "ig_nudge_1", count: 0, outcome: "sent", userId, now: new Date(now.getTime() + 1000) });
    await assert.rejects(undoEvent(one.eventId), /Something else has happened/);
    assert.equal((await prisma.outreachEvent.findUniqueOrThrow({ where: { id: one.eventId } })).undoneAt, null);
  });

  it("goes nudge 1, nudge 2 three days later, then LinkedIn, without counting more DMs", async () => {
    const p = await make();
    await tickOff({ prospectId: p.id, step: "ig_opener", count: 0, outcome: "sent", userId, now });
    const base = (await counted()).ig_dms;
    await tickOff({ prospectId: p.id, step: "ig_nudge_1", count: 0, outcome: "sent", userId, now });
    let a = await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(a.outreachStep, "ig_nudge_2");
    assert.equal(a.nextActionDueAt!.toISOString().slice(0, 10), "2032-03-13");
    await tickOff({ prospectId: p.id, step: "ig_nudge_2", count: 0, outcome: "sent", userId, now });
    a = await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(a.outreachStep, "li_connect");
    assert.equal((await counted()).ig_dms, base);
  });

  it("counts every dial but each pick-up outcome correctly", async () => {
    const p = await make({ channel: "cold call", phone: "+13125550199", igHandle: null, igStage: null, state: "qualified_b" });
    const b = await counted();
    await tickOff({ prospectId: p.id, step: "call", count: 0, outcome: "no_answer", userId, now });
    await tickOff({ prospectId: p.id, step: "call", count: 1, outcome: "booked", userId, now });
    const c = await counted();
    assert.equal(c.dials - (b.dials ?? 0), 2);
    assert.equal(c.pickups - (b.pickups ?? 0), 1);
    assert.equal(c.call_bookings - (b.call_bookings ?? 0), 1);
    assert.equal((await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } })).state, "booked");
  });

  it("the stage picker counts too, but never the same person twice", async () => {
    const p = await make();
    const b = await counted();
    await setIgStage({ prospectId: p.id, stage: "opener_sent", userId, now });
    await setIgStage({ prospectId: p.id, stage: "to_dm", userId, now });
    await setIgStage({ prospectId: p.id, stage: "opener_sent", userId, now });
    await setIgStage({ prospectId: p.id, stage: "replied", userId, now });
    await setIgStage({ prospectId: p.id, stage: "positive", userId, now });
    const c = await counted();
    assert.equal(c.ig_dms - (b.ig_dms ?? 0), 1);
    assert.equal(c.ig_replies - (b.ig_replies ?? 0), 1);
    assert.equal(c.ig_positive - (b.ig_positive ?? 0), 1);
  });

  it("a typed number wins over the count, and removing it brings the count back", async () => {
    const c = (await counted()).ig_dms;
    await prisma.ownerKpiEntry.create({ data: { date: ymdToDate(day), key: "ig_dms", value: 99 } });
    assert.equal((await kpiValuesBetween(day, day))[day].ig_dms, 99);
    await prisma.ownerKpiEntry.deleteMany({ where: { date: ymdToDate(day), key: "ig_dms" } });
    assert.equal((await kpiValuesBetween(day, day))[day].ig_dms, c);
  });
});
