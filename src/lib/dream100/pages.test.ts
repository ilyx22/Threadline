import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { prisma } from "@/lib/db/client";
import { slackOpenedText, logNotifier, setOwnerNotifier } from "@/lib/inbox/notify";
import { dream100Message } from "@/lib/owner/outreach-copy";
import { PEOPLE, embedUrl, notAllowed, type Package } from "./content";
import { importPeople, pageByToken, pageInfo, publish, recordSeen, setClip, setVideo } from "./pages";
import { tickOff } from "@/lib/owner/outreach-log";

const stamp = Date.now();
const LOOM = "https://www.loom.com/share/67f8470e5d5a477d93e2d0cc13ede89c";
const b = { title: "A title", text: "Some text" };
const content: Package = {
  gap: "Your best stories are written, not filmed.", title: "A plan", why: ["Because"], proof: ["See [this](https://example.com/a)"], problem: [b], others: [b], idea: "One idea", themes: [b, b, b], path: "To calls", planIntro: "Intro",
  plan: Array.from({ length: 12 }, (_, i) => ({ week: `Jan ${i + 1}`, stage: "new" as const, title: `Video ${i}`, note: "Why" })),
  scriptIntro: "About a minute", script: ["First line.", "Two.", "Three.", "Four."], blanks: [], filming: "On your phone", reasons: [b], magnetIntro: "Free", magnet: { title: "Sheet", text: "Use it", steps: [{ title: "Step 1" }] },
  emailsIntro: "Three a week", emails: [{ day: "Mon", text: "a" }, { day: "Wed", text: "b" }, { day: "Fri", text: "c" }], email: { subject: "Hi", body: ["a", "b", "c"] },
};
const person = (n: string, extra = {}) => ({ name: `Test ${n}`, company: `D100 ${stamp} ${n}`, noticed: "One thing", links: [], tier: "a" as const, ...extra });
const find = (n: string) => prisma.prospect.findFirstOrThrow({ where: { company: `D100 ${stamp} ${n}` }, include: { page: true } });

after(async () => {
  setOwnerNotifier(null);
  await prisma.prospect.deleteMany({ where: { company: { startsWith: `D100 ${stamp}` } } });
});

describe("Dream 100 pages", () => {
  it("adds a person once and updates them after that", async () => {
    assert.deepEqual(await importPeople(prisma, [person("one")]), { created: 1, updated: 0, stopped: 0 });
    const first = await find("one");
    assert.equal(first.channel, "dream100");
    assert.equal(first.state, "qualified_a");
    assert.deepEqual(await importPeople(prisma, [person("one", { company: `d100 ${stamp} ONE`, content })]), { created: 0, updated: 1, stopped: 0 });
    const again = await find("one");
    assert.equal(again.page!.token, first.page!.token);
    assert.ok(again.page!.content);
  });

  it("adds nobody when one package in the file is wrong", async () => {
    await assert.rejects(importPeople(prisma, [person("ok"), person("bad", { content: { ...content, idea: "This will go viral" } })]), /viral/);
    assert.equal(await prisma.prospect.count({ where: { company: `D100 ${stamp} ok` } }), 0);
  });

  it("keeps a draft private and needs a package and a video before it goes live", async () => {
    await importPeople(prisma, [person("draft")]);
    const p = await find("draft");
    const token = p.page!.token;
    await assert.rejects(publish(p.id, true), /isn't written/);
    await importPeople(prisma, [person("draft", { content })]);
    await assert.rejects(publish(p.id, true), /video first/);
    await assert.rejects(setVideo(p.id, "https://evil.example/x"), /Loom or YouTube/);
    await setVideo(p.id, LOOM);
    assert.equal(await pageByToken(token, false), null);
    assert.ok(await pageByToken(token, true));
    await recordSeen(token, "open");
    assert.equal((await pageInfo(p.id))!.opens, 0);
    await publish(p.id, true);
    assert.ok(await pageByToken(token, false));
    await publish(p.id, false);
    assert.equal(await pageByToken(token, false), null);
    assert.equal(await pageByToken("nope", true), null);
  });

  it("tells the owner once, however many opens arrive together", async () => {
    const told: string[] = [];
    setOwnerNotifier({ ...logNotifier, notifyOpened: async (e) => void told.push(e.name) });
    await importPeople(prisma, [person("open", { content })]);
    const p = await find("open");
    await setVideo(p.id, LOOM);
    await publish(p.id, true);
    await Promise.all(Array.from({ length: 5 }, () => recordSeen(p.page!.token, "open")));
    await recordSeen(p.page!.token, "play");
    const info = (await pageInfo(p.id))!;
    assert.deepEqual(told, ["Test open"]);
    assert.equal(info.opens, 5);
    assert.ok(info.playedAt && info.waiting);
    await prisma.outreachEvent.create({ data: { prospectId: p.id, method: "dream100", step: "loom_followup", outcome: "sent", day: new Date("2032-01-01") } });
    assert.equal((await pageInfo(p.id))!.waiting, false);
  });

  it("still records the open when the alert fails", async () => {
    setOwnerNotifier({ ...logNotifier, notifyOpened: async () => { throw new Error("down"); } });
    await importPeople(prisma, [person("alert", { content })]);
    const p = await find("alert");
    await setVideo(p.id, LOOM);
    await publish(p.id, true);
    assert.deepEqual(await recordSeen(p.page!.token, "open"), { first: true });
    assert.equal((await pageInfo(p.id))!.opens, 1);
  });
});

describe("Dream 100 words and links", () => {
  const page = { gap: "The $& gap.", firstLine: "Line one.", url: "https://x.test/p/abc", live: true, firstOpenedAt: null, waiting: false };
  it("fills the first message and follows what the page says", () => {
    const first = dream100Message("loom", page)!;
    assert.ok(first.includes("The $& gap.") && first.includes(page.url) && !first.includes("["));
    assert.ok(dream100Message("loom", { ...page, live: false })!.includes("[Link]"));
    assert.ok(dream100Message("loom", undefined)!.includes("[The gap"));
    assert.ok(dream100Message("loom_followup", page)!.includes('"Line one."'));
    assert.match(dream100Message("loom_followup", { ...page, firstOpenedAt: new Date(), waiting: true })!, /^Saw you checked out/);
    assert.equal(dream100Message("loom_followup", { ...page, firstOpenedAt: new Date() }), null);
    assert.equal(dream100Message("call", page), null);
  });
  it("only plays Loom and YouTube", () => {
    assert.match(embedUrl(LOOM)!, /^https:\/\/www\.loom\.com\/embed\/67f8/);
    assert.match(embedUrl("https://youtu.be/YLoGOFWSI9U")!, /youtube-nocookie\.com\/embed\/YLoGOFWSI9U/);
    for (const bad of ["javascript:alert(1)", "https://loom.com.evil.example/share/67f8470e5d5a477d93e2d0cc13ede89c", "http://www.loom.com/share/67f8470e5d5a477d93e2d0cc13ede89c", "https://www.youtube.com/watch?v=short", ""]) assert.equal(embedUrl(bad), null, bad);
  });
  it("rejects half-finished files and unknown links", () => {
    assert.equal(PEOPLE.safeParse([{ ...person("x"), website: "javascript:alert(1)" }]).success, false);
    assert.equal(PEOPLE.safeParse([{ ...person("x"), content: { ...content, plan: content.plan.slice(1) } }]).success, false);
    assert.deepEqual(notAllowed(content), []);
  });
  it("puts only a name and a link in the alert", () => {
    assert.equal(slackOpenedText({ prospectId: "p1", name: "<!channel> Jo" }, "https://t.test"), "&lt;!channel&gt; Jo just opened their page. Message them now. <https://t.test/admin/sales/dream-100?who=p1|Open it>");
  });

  it("keeps the video on a live page, won't count a dead link as sent, and shows the clip", async () => {
    await importPeople(prisma, [person("safe", { content, links: [{ label: "LinkedIn", url: "https://www.linkedin.com/in/Safe-One/" }] })]);
    const p = await find("safe");
    assert.equal(p.linkedinUrl, "https://www.linkedin.com/in/safe-one/");
    const sent = () => tickOff({ prospectId: p.id, step: "loom", count: 0, outcome: "sent", userId: "u" });
    await assert.rejects(sent(), /isn't live/);
    await setVideo(p.id, LOOM);
    await publish(p.id, true);
    await assert.rejects(setVideo(p.id, null), /Take the page down/);
    await assert.rejects(setClip(p.id, "https://evil.example/x"), /Loom or YouTube/);
    await setClip(p.id, "https://www.youtube.com/shorts/abcdefghijk");
    assert.match((await pageByToken(p.page!.token, false))!.clip!, /youtube-nocookie/);
    assert.match(dream100Message("loom", (await pageInfo(p.id))!)!, /a clip we cut/);
    await sent();
    // Now being talked to: importing them again must not move them.
    await prisma.prospect.update({ where: { id: p.id }, data: { channel: "cold call" } });
    await importPeople(prisma, [person("safe", { content })]);
    assert.equal((await find("safe")).channel, "cold call");
  });

  it("moves someone never written to from another list onto this one", async () => {
    await prisma.prospect.create({ data: { company: `D100 ${stamp} moved`, contactName: "Test moved", channel: "cold call", state: "qualified_b" } });
    await importPeople(prisma, [person("moved")]);
    const p = await find("moved");
    assert.deepEqual([p.channel, p.state], ["dream100", "qualified_a"]);
  });
});
