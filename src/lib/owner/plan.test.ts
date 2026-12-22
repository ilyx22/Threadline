import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PLAN_CHANNELS, WEEKDAYS_PER_MONTH, actualRates, channelShares, planNeeds } from "./plan";
import { kpiDef } from "./kpis";
import { kpiNeed, needTone } from "./plan";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

describe("numbers you need", () => {
  it("works back from 2 clients a month at floor rates", () => {
    const p = planNeeds(2, "floor");
    near(p.heldPerMonth, 10); // 2 ÷ 20% close
    near(p.bookedPerMonth, 10 / 0.7); // ÷ 70% show-up
    near(p.bookedPerWeekday, 10 / 0.7 / WEEKDAYS_PER_MONTH);
  });

  it("reproduces the locked floors", () => {
    const calls = planNeeds(2, "floor").channels.find((c) => c.key === "calls")!;
    near(calls.sendsPerBooking, 200); // 1 booking per 200 dials
    const looms = PLAN_CHANNELS.find((c) => c.key === "dream100")!;
    near(looms.replyRate.floor, 1 / 5); // Loom reply 1 in 5
    const lr = kpiDef("loom_replies")!;
    assert.ok(lr.kind === "rate");
    near(lr.floorRate, looms.replyRate.floor);
    const pickups = kpiDef("pickups")!;
    assert.ok(pickups.kind === "rate");
    near(pickups.floorRate, PLAN_CHANNELS.find((c) => c.key === "calls")!.replyRate.floor);
    const ig = planNeeds(2, "floor").channels.find((c) => c.key === "instagram")!;
    near(ig.sendsPerBooking, 100); // 1% booked
  });

  it("at floor volumes the channels together book what the floors imply", () => {
    // If the goal needed exactly the floor-volume capacity, each channel's
    // sends would equal its floor volume.
    const live = PLAN_CHANNELS.filter((c) => c.started);
    const capacity = live.reduce((t, c) => t + c.volume * c.book.floor, 0);
    const clients = capacity * WEEKDAYS_PER_MONTH * 0.7 * 0.2;
    for (const c of planNeeds(clients, "floor").channels) near(c.perWeekday, live.find((l) => l.key === c.key)!.volume, 1e-6);
    near([...channelShares().values()].reduce((a, b) => a + b, 0), 1);
  });

  it("needs fewer sends at target rates", () => {
    const f = planNeeds(2, "floor");
    const t = planNeeds(2, "target");
    assert.ok(t.bookedPerMonth < f.bookedPerMonth);
    assert.ok(t.channels.find((c) => c.key === "instagram")!.perWeekday < f.channels.find((c) => c.key === "instagram")!.perWeekday);
  });

  it("uses actual rates only where there is enough data", () => {
    const a = actualRates({ "2027-01-04": { dials: 400, call_bookings: 4, ig_dms: 50, ig_booked: 5 } });
    near(a.book.calls!, 0.01);
    assert.equal(a.book.instagram, undefined); // under 100 sends
    const p = planNeeds(2, "actual", a);
    assert.equal(p.channels.find((c) => c.key === "calls")!.measured, true);
    near(p.channels.find((c) => c.key === "calls")!.sendsPerBooking, 100);
    assert.equal(p.channels.find((c) => c.key === "instagram")!.measured, false);
  });
});

describe("needed today", () => {
  it("is the higher of the floor and the goal, and says when a channel starts", () => {
    const dials = kpiDef("dials")!;
    assert.deepEqual(kpiNeed(dials, "2026-12-22", {}, 2), { kind: "starts", label: "Starts 4 Jan" });
    const n = kpiNeed(dials, "2027-01-04", { "2027-01-04": { dials: 40 } }, 2);
    assert.equal(n.kind, "count");
    if (n.kind === "count") {
      assert.equal(n.today, 150); // the floor beats a 2-client goal
      assert.equal(n.entered, 40);
    }
    const big = kpiNeed(dials, "2027-01-04", {}, 20);
    assert.ok(big.kind === "count" && big.today > 150); // a bigger goal needs more than the floor
    assert.equal(kpiNeed(dials, "2027-01-09", {}, 2).kind, "rest"); // Saturday
    assert.deepEqual(kpiNeed(kpiDef("emails")!, "2027-01-04", {}, 2), { kind: "starts", label: "Starts when sending starts" });
  });

  it("colours progress", () => {
    assert.equal(needTone(10, 10), "positive");
    assert.equal(needTone(8, 10), "warning");
    assert.equal(needTone(2, 10), "negative");
    assert.equal(needTone(null, 10), "neutral");
  });
});
