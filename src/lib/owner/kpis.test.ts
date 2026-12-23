import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUTO_KPIS,
  IG_FUNNEL,
  KPIS,
  MANUAL_KPIS,
  belowTwoWeeksRunning,
  dailyFloor,
  igDmFloor,
  kpiDef,
  mondayOf,
  ukToday,
  weekResult,
  type KpiDef,
  type Values,
} from "./kpis";
import { routineFor } from "./routine";

const def = (k: string) => kpiDef(k) as KpiDef;

describe("owner KPI floors", () => {
  it("ramps the Instagram DM floor from 10 to a cap of 15 from 4 Jan 2027", () => {
    assert.equal(igDmFloor("2027-01-03"), null);
    assert.equal(igDmFloor("2027-01-04"), 10);
    assert.equal(igDmFloor("2027-01-10"), 10);
    assert.equal(igDmFloor("2027-01-11"), 15);
    assert.equal(igDmFloor("2027-01-17"), 15);
    assert.equal(igDmFloor("2027-01-18"), 15);
    assert.equal(igDmFloor("2027-06-01"), 15);
  });

  it("applies outreach floors on weekdays only, from 4 Jan", () => {
    assert.equal(dailyFloor(def("dials"), "2026-12-22"), null);
    assert.equal(dailyFloor(def("dials"), "2027-01-04"), 150); // Monday
    assert.equal(dailyFloor(def("dials"), "2027-01-09"), null); // Saturday
    assert.equal(dailyFloor(def("posts"), "2027-01-09"), 2); // posts every day
    assert.equal(dailyFloor(def("emails"), "2027-02-01"), null); // email floors wait for sending to start
  });

  it("sums the weekly floor across the ramp", () => {
    // Week of Mon 4 Jan: 5 weekdays x 10.
    const r = weekResult(def("ig_dms"), "2027-01-10", {});
    assert.equal(r.floorWeek, 50);
  });

  it("does not count today until a number is entered", () => {
    const values: Values = { "2027-01-04": { dials: 150 } };
    const tue = weekResult(def("dials"), "2027-01-05", values);
    assert.equal(tue.floorToDate, 150);
    assert.equal(tue.status, "on_floor");
    const entered = weekResult(def("dials"), "2027-01-05", { ...values, "2027-01-05": { dials: 40 } });
    assert.equal(entered.floorToDate, 300);
    assert.equal(entered.status, "below");
  });

  it("judges reply KPIs as a share of their base", () => {
    const values: Values = { "2027-01-04": { li_dms: 100, li_replies: 5 } };
    assert.equal(weekResult(def("li_replies"), "2027-01-04", values).status, "on_floor");
    values["2027-01-04"].li_replies = 4; // 4% against a 5% floor: within 20%
    assert.equal(weekResult(def("li_replies"), "2027-01-04", values).status, "close");
    values["2027-01-04"].li_replies = 3;
    assert.equal(weekResult(def("li_replies"), "2027-01-04", values).status, "below");
    assert.equal(weekResult(def("li_replies"), "2027-01-05", {}).status, "no_data");
  });

  it("flags a KPI below floor two weeks running", () => {
    const values: Values = {};
    for (const d of ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]) values[d] = { looms: 1 };
    values["2027-01-11"] = { looms: 1 };
    assert.equal(belowTwoWeeksRunning(def("looms"), "2027-01-11", values), true);
    values["2027-01-11"] = { looms: 3 };
    assert.equal(belowTwoWeeksRunning(def("looms"), "2027-01-11", values), false);
  });

  it("weeks start on Monday and today is a UK date", () => {
    assert.equal(mondayOf("2027-01-10"), "2027-01-04");
    assert.equal(ukToday(new Date("2026-12-22T23:30:00Z")), "2026-12-22");
    assert.equal(ukToday(new Date("2027-07-01T23:30:00Z")), "2027-07-02"); // BST
  });
});

describe("KPI sources and the Instagram funnel", () => {
  it("splits manual and automatic KPIs, and every automatic one names its system", () => {
    assert.ok(MANUAL_KPIS.some((k) => k.key === "ig_dms"));
    assert.ok(AUTO_KPIS.some((k) => k.key === "emails"));
    for (const k of AUTO_KPIS) assert.equal(k.source.kind, "auto");
    assert.equal(MANUAL_KPIS.length + AUTO_KPIS.length, KPIS.length);
  });

  it("judges positive and booked against openers (4%/1% minimums)", () => {
    const values: Values = { "2027-01-04": { ig_dms: 100, ig_positive: 4, ig_booked: 0 } };
    assert.equal(weekResult(def("ig_positive"), "2027-01-04", values).status, "on_floor");
    assert.equal(weekResult(def("ig_booked"), "2027-01-04", values).status, "below");
    assert.deepEqual(IG_FUNNEL.map((s) => s.key), ["ig_dms", "ig_replies", "ig_positive", "ig_scripts", "ig_links", "ig_booked"]);
  });

  it("leaves email replies unjudged until sending starts", () => {
    const values: Values = { "2027-01-04": { emails: 1000, email_replies: 0 } };
    assert.equal(weekResult(def("email_replies"), "2027-01-04", values).status, "no_floor");
  });
});

describe("owner routine", () => {
  it("builds weekday, Friday, Saturday and Sunday routines", () => {
    const tue = routineFor("2026-12-22");
    assert.equal(tue.kind, "weekday");
    assert.ok(tue.upcoming.some((i) => i.key === "dials"));
    assert.ok(!tue.items.some((i) => i.key === "dials"));
    const fri = routineFor("2027-01-08");
    assert.match(fri.items[0].label, /Friday review/);
    assert.ok(fri.items.some((i) => i.key === "dials"));
    assert.equal(routineFor("2027-01-09").kind, "saturday");
    assert.equal(routineFor("2027-01-10").items.length, 2);
  });
});
