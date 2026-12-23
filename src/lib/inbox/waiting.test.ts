import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { prisma } from "@/lib/db/client";
import { sharedInternalOrg } from "./test-org";
import { countedKpis, snapshot, undoEvent } from "@/lib/owner/outreach-log";
import { ukToday } from "@/lib/owner/kpis";
import { addWorkingMinutes, clockLabel, replyClock } from "./availability";
import { DEFAULT_REPLY_HOURS, parseReplyHours } from "./config";
import { setOwnerNotifier, slackNotifier, slackStatus, slackText } from "./notify";
import { bookFromInbox, logReply, markAnswered, remindWaiting, undoAnswered, waitingPeople, waitingSince } from "./waiting";

const stamp = Date.now();
const userId = `w-${stamp}`;
let orgId = "";
let server: Server;
let url = "";
const posts: string[] = [];
let status = 200;
let n = 0;
// Wednesday 5 March 2031, 10:00 Eastern.
const T = new Date("2031-03-05T15:00:00Z");
const plus = (min: number, from = T) => new Date(from.getTime() + min * 60_000);

const prospect = (data: Record<string, unknown> = {}) => prisma.prospect.create({ data: { company: `Wait ${stamp}-${++n}`, contactName: "Elena Brandt", channel: "linkedin", state: "contacted", outreachStep: "li_followup", firstTouchAt: T, nextAction: "Follow up on LinkedIn", nextActionDueAt: T, ...data } });
async function inbound(name: string, at: Date) {
  const i = await prisma.inquiry.create({ data: { orgId, name: `${name} ${stamp}`, channel: "email", occurredAt: at, category: "interested" } });
  await prisma.leadMessage.create({ data: { orgId, inquiryId: i.id, direction: "in", channel: "email", body: "private words", occurredAt: at } });
  return i;
}
const mine = async (now: Date) => (await waitingPeople(now)).filter((w) => w.name.includes(String(stamp)));

before(async () => {
  const existing = await prisma.organization.findFirst({ where: { kind: "internal" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (existing) orgId = existing.id;
  else {
    orgId = await sharedInternalOrg();
  }
  await prisma.user.create({ data: { id: userId, email: `${userId}@example.com`, name: "Sam Owner", passwordHash: "x" } });
  server = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      posts.push(b);
      res.statusCode = status;
      res.end("ok");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/fake`;
});
after(async () => {
  setOwnerNotifier(null);
  await new Promise((r) => server.close(r));
  const ps = await prisma.prospect.findMany({ where: { company: { startsWith: `Wait ${stamp}` } }, select: { id: true } });
  await prisma.inquiry.deleteMany({ where: { OR: [{ name: { contains: String(stamp) } }, { prospectId: { in: ps.map((p) => p.id) } }] } });
  await prisma.outreachEvent.deleteMany({ where: { byId: userId } });
  await prisma.prospect.deleteMany({ where: { id: { in: ps.map((p) => p.id) } } });
  await prisma.user.deleteMany({ where: { id: userId } });
});

describe("the reply clock", () => {
  it("counts down, goes late, and pauses outside hours", () => {
    assert.equal(clockLabel(replyClock(T, plus(3))), "12:00 left");
    const late = replyClock(T, plus(41));
    assert.equal(late.late, true);
    assert.equal(clockLabel(late), "late by 26 min");
    // 16:50 Eastern Friday: 10 minutes run, then paused until Monday.
    const fri = new Date("2031-03-07T21:50:00Z");
    const sat = replyClock(fri, new Date("2031-03-08T15:00:00Z"));
    assert.deepEqual([sat.late, sat.running], [false, false]);
    assert.equal(clockLabel(sat), "5:00 left, paused");
    assert.equal(addWorkingMinutes(fri, 15).toISOString(), "2031-03-10T13:05:00.000Z");
  });
  it("reads the hours from a setting and ignores nonsense", () => {
    assert.deepEqual(parseReplyHours("Europe/London|12-21|1-6"), { timeZone: "Europe/London", startHour: 12, endHour: 21, days: [1, 2, 3, 4, 5, 6] });
    for (const bad of [undefined, "", "Mars/Base|9-17|1-5", "America/New_York|17-9|1-5", "9 to 5"]) assert.deepEqual(parseReplyHours(bad), DEFAULT_REPLY_HOURS);
  });
  it("starts at the first unanswered message and stops when answered", () => {
    const m = (direction: string, min: number) => ({ direction, occurredAt: plus(min) });
    const base = { answeredAt: null, occurredAt: T, firstResponseAt: null };
    assert.deepEqual(waitingSince({ ...base, messages: [m("in", 0), m("in", 9)] }), T);
    assert.equal(waitingSince({ ...base, messages: [m("in", 0), m("out", 5)] }), null);
    assert.deepEqual(waitingSince({ ...base, messages: [m("in", 0), m("out", 5), m("in", 9)] }), plus(9));
  });
});

describe("the inbox", () => {
  it("puts the most urgent first", async () => {
    const newer = await inbound("Newer", plus(-2));
    const older = await inbound("Older", plus(-20));
    const ids = (await mine(T)).map((w) => w.id);
    assert.ok(ids.indexOf(older.id) < ids.indexOf(newer.id));
  });

  it("Answered stops the clock, comes back in two days, and undoes", async () => {
    const i = await inbound("Answer", plus(-5));
    const r = await markAnswered({ inquiryId: i.id, body: "Hello", userId, now: T });
    assert.ok(!(await mine(plus(1))).some((w) => w.id === i.id));
    const later = (await mine(new Date("2031-03-07T18:00:00Z"))).find((w) => w.id === i.id);
    assert.ok(later && later.since === null, "comes back as a follow-up with no clock");
    await undoAnswered(r.eventId);
    assert.ok((await mine(plus(1))).some((w) => w.id === i.id && w.since));
    assert.equal(await prisma.leadMessage.count({ where: { inquiryId: i.id, direction: "out" } }), 0);
    await assert.rejects(undoAnswered(r.eventId), /already undone/);
  });

  it("logs a LinkedIn yes: counted, moved on, waiting with a reply suggested, and undoable", async () => {
    const p = await prospect();
    const day = ukToday(T);
    const base = (await countedKpis(day, day))[day]?.li_replies ?? 0;
    const r = await logReply({ prospectId: p.id, answer: "yes", text: "Sure, tell me more", userId, now: T });
    assert.equal((await countedKpis(day, day))[day].li_replies, base + 1);
    const a = await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(a.state, "replied");
    assert.ok(a.positiveReplyAt);
    assert.ok((await waitingPeople(plus(1))).some((w) => w.id === r.inquiryId && w.said === "Sure, tell me more"));
    assert.ok(r.suggested);
    await assert.rejects(logReply({ prospectId: p.id, answer: "yes", userId, now: plus(0.2) }), /a moment ago/);
    await undoEvent(r.eventId);
    assert.equal(snapshot(await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } })), snapshot(p));
    assert.equal(await prisma.inquiry.count({ where: { prospectId: p.id } }), 0);
    assert.equal((await countedKpis(day, day))[day]?.li_replies ?? 0, base);
  });

  it("uses the guide's words for an Instagram yes and moves them to the script step", async () => {
    const p = await prospect({ channel: "instagram", igHandle: `wait${stamp}`, igStage: "opener_sent", outreachStep: "ig_nudge_1" });
    const r = await logReply({ prospectId: p.id, answer: "yes", userId, now: T });
    assert.match(r.suggested!, /what does Wait .* mainly sell/);
    assert.equal((await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } })).igStage, "positive");
    await bookFromInbox(r.inquiryId, userId, plus(5));
    const b = await prisma.prospect.findUniqueOrThrow({ where: { id: p.id } });
    assert.deepEqual([b.state, b.igStage], ["booked", "booked"]);
    await assert.rejects(bookFromInbox(r.inquiryId, userId), /already marked/);
  });

  it("Not now comes back later and No closes them; neither starts a clock", async () => {
    const a = await prospect();
    const r = await logReply({ prospectId: a.id, answer: "not_now", userId, now: T });
    assert.ok(!(await waitingPeople(plus(1))).some((w) => w.id === r.inquiryId));
    assert.equal((await prisma.prospect.findUniqueOrThrow({ where: { id: a.id } })).nextActionDueAt!.toISOString().slice(0, 10), "2031-04-04");
    const b = await prospect();
    await logReply({ prospectId: b.id, answer: "no", userId, now: T });
    const lost = await prisma.prospect.findUniqueOrThrow({ where: { id: b.id } });
    assert.deepEqual([lost.state, lost.nextActionDueAt], ["lost", null]);
  });
});

describe("Slack reminders", () => {
  it("are off until a real Slack address is set", () => {
    assert.equal(slackStatus({}), "not_connected");
    assert.equal(slackStatus({ OWNER_SLACK_WEBHOOK_URL: "https://example.com/x" }), "bad_url");
    assert.equal(slackStatus({ OWNER_SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T/B/x" }), "connected");
  });

  it("say who and where, never what they wrote, and can't be turned into a mention", () => {
    const t = slackText({ inquiryId: "abc", name: "<!channel> Bob", channel: "LinkedIn", minutes: 5 }, "https://t.example");
    assert.equal(t, "&lt;!channel&gt; Bob (LinkedIn) has waited 5 minutes. <https://t.example/admin/inbox?lead=abc|Open it>");
  });

  it("go out once each at 0, 5 and 15 minutes, stop when answered, and retry after a failure", async () => {
    const at = new Date("2031-04-02T15:00:00Z");
    const i = await inbound("Ping", at);
    const count = () => posts.filter((p) => p.includes(i.id)).length;
    setOwnerNotifier(null);
    assert.equal(await remindWaiting(at), 0, "nothing is sent when Slack is not connected");
    setOwnerNotifier(slackNotifier(url));
    status = 500;
    await remindWaiting(at);
    status = 200;
    posts.length = 0;
    await remindWaiting(at);
    await remindWaiting(plus(1, at));
    assert.equal(count(), 1);
    await Promise.all([remindWaiting(plus(6, at)), remindWaiting(plus(6, at))]);
    assert.equal(count(), 2, "two callers at once send one");
    await remindWaiting(plus(16, at));
    await remindWaiting(plus(30, at));
    assert.equal(count(), 3);
    assert.ok(posts.every((p) => !p.includes("private words")));
    const j = await inbound("Pong", plus(60, at));
    await markAnswered({ inquiryId: j.id, body: "", userId, now: plus(61, at) });
    await remindWaiting(plus(66, at));
    assert.equal(posts.filter((p) => p.includes(j.id)).length, 0);
  });
});
