import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixFirst, type AcquisitionOverview, type ChannelRow } from "@/lib/data/acquisition-overview";
import { checkCopy } from "./copy-check";
import { OPENERS } from "./ig-batch";
import { IG_NUDGES, IG_REPLIES, IG_SCRIPT_SENT, fillCopy } from "./outreach-copy";

const rules = (t: string, k: Parameters<typeof checkCopy>[1] = "first") => checkCopy(t, k).map((p) => p.rule);

describe("the copy checker", () => {
  it("passes the words already approved", () => {
    const fill = (t: string) => fillCopy(t, { name: "Dan", firm: "Reed" }).replace(/\{[^}]+\}/g, "CFOs");
    for (const t of Object.values(OPENERS)) assert.deepEqual(rules(fill(t)), [], t);
    for (const t of [...Object.values(IG_NUDGES), ...Object.values(IG_REPLIES), IG_SCRIPT_SENT]) assert.deepEqual(rules(fill(t), "reply"), [], t);
  });

  it("catches each rule", () => {
    assert.deepEqual(rules("We'll unlock growth."), ["A word we don't use"]);
    assert.deepEqual(rules("It's $3,750 to start."), ["It sounds like a price"]);
    assert.deepEqual(rules("We've helped 12 firms like yours grow."), ["It sounds like a client result"]);
    assert.deepEqual(rules("Our clients love it."), ["It sounds like a client result"]);
    assert.deepEqual(rules("Have a look: threadlinehq.com/watch"), ["There's a link in it"]);
    assert.deepEqual(rules("Have a look: threadlinehq.com/watch", "reply"), []);
    assert.deepEqual(rules("Quick one \u2014 do you film?"), ["There's a long dash in it"]);
    assert.deepEqual(rules("Hey {name}, do you film?"), ["There's a blank to fill in"]);
    assert.deepEqual(rules("word ".repeat(61)), ["It's too long"]);
    assert.deepEqual(rules("  "), []);
  });

  it("leaves ordinary sentences alone", () => {
    for (const t of ["Who are your best clients, and how do they find you?", "I made you a script about hiring a CFO.", "Do your clients ask you this a lot?", "I got your message, thanks."]) assert.deepEqual(rules(t).filter((r) => !/client result/.test(r)), []);
    assert.deepEqual(rules("Who are your best clients, and how do they find you?"), []);
    assert.deepEqual(rules("Do your clients ask you this a lot?"), []);
  });
});

describe("fix this first", () => {
  const nums = (sent = 0, replies = 0) => ({ sent, replies, positive: null, booked: null, won: 0 });
  const row = (key: ChannelRow["key"], sent: number, replies: number, floor: number | null, replyFloor: number | null): ChannelRow => ({ key, label: key, sentLabel: "messages", replyLabel: "replies", thisWeek: nums(sent, replies), lastWeek: nums(), sendFloorToDate: floor, replyFloor });
  const make = (today: string, rows: ChannelRow[], calls = { booked: 0, held: 0, won: 0 }) => ({ today, clientsPerMonth: 2, rows, igQueued: 0, calls: { ...calls, bookedFloorToDate: null }, actual: {}, values: {} }) as unknown as AcquisitionOverview;

  it("says so when there isn't enough to go on", () => {
    assert.equal(fixFirst(make("2026-12-23", [row("instagram", 0, 0, null, 0.05)])).title, "Not enough data yet");
    const early = fixFirst(make("2027-01-05", [row("instagram", 15, 0, 15, 0.05)]));
    assert.deepEqual([early.state, early.href], ["not_enough", null], "15 sent and no replies proves nothing");
  });

  it("picks the furthest below its floor, and links to it", () => {
    const f = fixFirst(make("2027-01-07", [row("instagram", 40, 3, 45, 0.05), row("linkedin", 5, 0, 50, 0.05)]));
    assert.deepEqual([f.state, f.href], ["fix", "/admin/sales/linkedin"]);
    const g = fixFirst(make("2027-01-07", [row("instagram", 60, 1, 45, 0.05)]));
    assert.match(g.detail, /message is the gap/);
  });

  it("leaves well alone when every floor is met", () => {
    assert.equal(fixFirst(make("2027-01-07", [row("instagram", 60, 6, 45, 0.05)])).state, "ok");
  });
});
