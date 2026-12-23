import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { can } from "@/lib/auth/roles";
import { dayAndTime, weekTitle } from "@/lib/client/simple";
import { prisma } from "@/lib/db/client";
import { clientMenu, clientNav, teamNav } from "@/lib/navigation";
import { markWon, moveWeek, tickStep } from "@/lib/won/won";
import { clientCounts, firstWeek, nextFilming, scriptsToRead, simpleResults, videosToWatch } from "./client-simple";

const stamp = Date.now();
const DAY = 86_400_000;

describe("the client's menu", () => {
  it("has four pages, and every older page keeps its place in the editor's menu", () => {
    assert.deepEqual(clientNav("x").map((i) => i.label), ["Home", "Watch", "Film", "Results"]);
    for (const i of [...clientNav("x"), ...clientMenu("x")]) assert.ok(can("client_admin", i.capability), i.label);
    assert.ok(teamNav("x").some((i) => i.href.endsWith("/production")));
  });

  it("writes dates the American way, in their time", () => {
    assert.equal(dayAndTime(new Date("2027-01-12T19:00:00Z"), "America/New_York"), "Tuesday, January 12 at 2:00 PM");
    assert.equal(dayAndTime(new Date("2027-01-12T19:00:00Z"), "America/Los_Angeles"), "Tuesday, January 12 at 11:00 AM");
    assert.deepEqual([4, 1, 0].map((n) => weekTitle("Dan", n)), ["Hi Dan. Four steps left.", "Hi Dan. One step left.", "You're ready, Dan."]);
  });
});

describe("the client's pages", () => {
  let orgId = "";
  let other = "";
  let userId = "";
  let prospectId = "";
  before(async () => {
    const u = await prisma.user.create({ data: { email: `cs.${stamp}@threadline.example`, name: "CS QA", passwordHash: "x" } });
    userId = u.id;
    prospectId = (await prisma.prospect.create({ data: { company: `Simple ${stamp}`, contactName: "Dan" } })).id;
    orgId = (await markWon({ userId, name: u.name, role: "super_admin" }, { prospectId, name: "Dan", company: `Simple ${stamp}`, email: `dan.${stamp}@s.example`, timeZone: "America/Chicago", setupCallAt: new Date(Date.now() + 2 * DAY), sessionAt: new Date(Date.now() + 6 * DAY), payment: "monthly" })).orgId;
    other = (await prisma.organization.create({ data: { name: `Other ${stamp}`, slug: `other-${stamp}`, kind: "client" } })).id;
  });
  after(async () => {
    const eng = await prisma.engagement.findMany({ where: { orgId }, select: { id: true } });
    await prisma.crmOutbox.deleteMany({ where: { entityId: { in: [orgId, ...eng.map((e) => e.id)] } } });
    await prisma.prospect.delete({ where: { id: prospectId } });
    await prisma.organization.deleteMany({ where: { id: { in: [orgId, other] } } });
    await prisma.user.delete({ where: { id: userId } });
  });

  it("counts the four steps from what really happened", async () => {
    assert.equal((await firstWeek(orgId))!.left, 4);
    await tickStep(orgId, "c_slack", true);
    await prisma.onboardingSession.update({ where: { orgId }, data: { sentForReviewAt: new Date() } });
    await prisma.asset.create({ data: { orgId, category: "test_clip", title: "Test" } });
    const w = (await firstWeek(orgId))!;
    assert.deepEqual(w.steps.filter((s) => !s.done).map((s) => s.key), ["c_accounts"]);
    assert.equal(await firstWeek(other), null);
  });

  it("shows the next session and follows it when it moves", async () => {
    const at = new Date(Date.now() + 5 * DAY);
    await moveWeek(orgId, { setupCallAt: new Date(Date.now() + 2 * DAY), sessionAt: at });
    const f = await nextFilming(orgId);
    assert.equal(f.at?.getTime(), at.getTime());
    assert.equal(f.timeZone, "America/Chicago");
    assert.equal((await nextFilming(orgId, new Date(at.getTime() + DAY))).at, null, "a past date is never shown as next");
  });

  it("says nothing it can't back up, and adds one video's accounts together", async () => {
    assert.deepEqual(await simpleResults(orgId), { views: null, videos: 0, leads: 0, best: null, recent: [] });
    const item = await prisma.contentItem.create({ data: { orgId, title: "One", stage: "live" } });
    const post = (platform: string) => prisma.publishRecord.create({ data: { orgId, contentItemId: item.id, platform, status: "published", publishedAt: new Date() } });
    const [a, b] = [await post("linkedin"), await post("instagram")];
    let r = await simpleResults(orgId);
    assert.deepEqual([r.videos, r.views, r.best], [1, null, null], "no numbers back yet is not zero views");
    await prisma.performanceSnapshot.create({ data: { orgId, publishRecordId: a.id, views: 100 } });
    await prisma.performanceSnapshot.create({ data: { orgId, publishRecordId: b.id, views: 50 } });
    r = await simpleResults(orgId);
    assert.deepEqual([r.videos, r.views, r.best?.views], [1, 150, 150]);
    assert.equal((await simpleResults(other)).videos, 0);
  });

  it("only offers what is waiting for this client", async () => {
    const mine = await prisma.contentItem.create({ data: { orgId, title: "Mine", stage: "in_review" } });
    assert.deepEqual(await videosToWatch(orgId), [], "nothing to watch until there is a video");
    await prisma.asset.create({ data: { orgId, contentItemId: mine.id, category: "edited_media", title: "Cut", storagePath: `${orgId}/x.mp4`, mimeType: "video/mp4" } });
    assert.equal((await clientCounts(orgId)).videos, 1);
    await prisma.contentItem.create({ data: { orgId: other, title: "Theirs", stage: "in_review" } });
    const v = await videosToWatch(orgId);
    assert.deepEqual(v.map((x) => [x.title, x.src, x.link, x.hash.length]), [["Mine", `/api/files/${orgId}/x.mp4`, null, 64]]);
    assert.deepEqual(await scriptsToRead(orgId), []);
  });
});
