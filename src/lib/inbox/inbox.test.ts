import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { sharedInternalOrg } from "./test-org";
import { ADAPTERS } from "./adapters";
import { checkDraft } from "./draft-rules";
import {
  approveAndSend,
  disqualifyLead,
  draftInboxReply,
  inboxList,
  inboxThread,
  ingestInbound,
  internalOrgId,
  markBooked,
  markReplySent,
  readSignals,
  snoozeLead,
} from "./index";
import { setOwnerNotifier, type HotLeadEvent } from "./notify";
import { registerSender, type OutgoingReply } from "./sender";
import { handleInboxWebhook } from "./webhook";
import { proposeCallSlots } from "./availability";

/**
 * Integration: fixtures through the adapters into Inquiry + LeadMessage in the
 * internal workspace, triage with the demo provider, drafts, the owner's
 * actions and the webhook handler. Runs without ANTHROPIC_API_KEY (demo).
 */
const stamp = Date.now();
const fixture = (name: string) => JSON.parse(readFileSync(path.join(process.cwd(), "src/lib/inbox/fixtures", name), "utf8")) as Record<string, unknown>;
let orgId = "";
let ownerId = "";
const pings: HotLeadEvent[] = [];
const SECRET = `inbox-test-secret-${stamp}`;

/** Fixture copies with unique refs so reruns and a shared database never collide. */
function unique(name: string) {
  const f = fixture(name);
  const s = String(stamp);
  if (name.startsWith("smartlead")) {
    (f.reply_message as Record<string, unknown>).message_id = `<reply-${s}@x.example>`;
    f.sl_lead_email = f.to_email = `dana.${s}@reyesadvisory.example`;
  }
  if (name.startsWith("heyreach")) (f.lead as Record<string, unknown>).profile_url = `https://www.linkedin.com/in/marcus-${s}/`;
  if (name === "manychat.json") f.subscriber_id = `sub-${s}`;
  if (name === "manychat-full-contact.json") f.id = `sub2-${s}`;
  if (name === "quiz.json") {
    f.submissionId = `qz-${s}`;
    f.email = `alex.${s}@morenolegal.example`;
  }
  return f;
}

before(async () => {
  const existing = await prisma.organization.findFirst({ where: { kind: "internal" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (existing) orgId = existing.id;
  else {
    orgId = await sharedInternalOrg();
  }
  ownerId = (await prisma.user.create({ data: { email: `inbox-owner-${stamp}@example.com`, name: "Sam Owner", passwordHash: "x" } })).id;
  setOwnerNotifier({ name: "test", notifyHotLead: async (e) => void pings.push(e) });
  process.env.INBOX_SECRET_QUIZ = SECRET;
  process.env.INBOX_SECRET_SMARTLEAD = SECRET;
});

after(async () => {
  setOwnerNotifier(null);
  registerSender("email", null);
  const mine = await prisma.inquiry.findMany({ where: { orgId, OR: [{ email: { contains: String(stamp) } }, { link: { contains: String(stamp) } }, { name: { in: ["Priya Shah", "Leo Grant"] }, createdAt: { gte: new Date(stamp - 60_000) } }] }, select: { id: true } });
  await prisma.task.deleteMany({ where: { orgId, entityType: "inquiry", entityId: { in: mine.map((m) => m.id) } } });
  await prisma.inquiry.deleteMany({ where: { id: { in: mine.map((m) => m.id) } } });
  await prisma.aiGeneration.deleteMany({ where: { entityType: "inquiry", entityId: { in: mine.map((m) => m.id) } } });
  await prisma.user.delete({ where: { id: ownerId } });
});

async function ingestFixture(name: string, source: keyof typeof ADAPTERS) {
  const r = ADAPTERS[source](unique(name));
  assert.ok(r.ok, name);
  return { lead: r.lead, out: await ingestInbound(r.lead) };
}

describe("owner inbox (integration, demo provider)", () => {
  it("lands every source in the internal workspace with channel and source", async () => {
    assert.equal(await internalOrgId(), orgId);
    const sl = await ingestFixture("smartlead-reply.json", "smartlead");
    const hr = await ingestFixture("heyreach-reply.json", "heyreach");
    const mc = await ingestFixture("manychat.json", "manychat");
    const qz = await ingestFixture("quiz.json", "quiz");
    const expect: [typeof sl, string, string, string][] = [
      [sl, "email", "outbound", "inbound:smartlead"],
      [hr, "linkedin_dm", "outbound", "inbound:heyreach"],
      [mc, "instagram_dm", "content", "inbound:manychat"],
      [qz, "website_form", "content", "inbound:quiz"],
    ];
    for (const [x, channel, source, evidence] of expect) {
      assert.equal(x.out.created, true);
      const i = await prisma.inquiry.findUniqueOrThrow({ where: { id: x.out.inquiryId }, include: { messages: true } });
      assert.equal(i.orgId, orgId);
      assert.equal(i.channel, channel);
      assert.equal(i.source, source);
      assert.equal(i.evidenceSource, evidence);
      assert.equal(i.messages.length, 1);
      assert.equal(i.messages[0].externalRef, x.lead.externalRef);
      assert.ok(i.category);
      assert.ok(typeof i.leadScore === "number");
    }
    assert.equal(sl.out.category, "interested");
    assert.equal(hr.out.category, "question");
    assert.equal(mc.out.category, "interested");
    assert.equal(qz.out.category, "interested");
    assert.equal(readSignals((await prisma.inquiry.findUniqueOrThrow({ where: { id: qz.out.inquiryId } })).inboxSignals).classifiedBy, "demo");
  });

  it("ignores a repeat delivery by externalRef", async () => {
    const r = ADAPTERS.smartlead(unique("smartlead-reply.json"));
    assert.ok(r.ok);
    const again = await ingestInbound(r.lead);
    assert.equal(again.duplicate, true);
    assert.equal(await prisma.leadMessage.count({ where: { orgId, externalRef: r.lead.externalRef } }), 1);
  });

  it("scores the ready company quiz lead highest and pings the owner once", async () => {
    const list = await inboxList({ view: "open" });
    const quiz = list.find((r) => r.email === `alex.${stamp}@morenolegal.example`);
    assert.ok(quiz && quiz.score! >= 85, `quiz score ${quiz?.score}`);
    const mine = list.filter((r) => r.email?.includes(String(stamp)) || r.name === "Marcus Ito" || r.name === "Priya Shah");
    for (let k = 1; k < list.length; k++) assert.ok((list[k - 1].score ?? -1) >= (list[k].score ?? -1));
    assert.ok(mine.length >= 3);
    assert.ok(pings.some((p) => p.inquiryId === quiz!.id && p.source === "quiz"));
    // a second message from the same person merges and does not ping again
    const before = pings.length;
    const f = unique("quiz.json");
    f.submissionId = `qz-${stamp}-2`;
    const second = ADAPTERS.quiz(f);
    assert.ok(second.ok);
    const out = await ingestInbound(second.lead);
    assert.equal(out.merged, true);
    assert.equal(out.inquiryId, quiz!.id);
    assert.equal(pings.length, before);
  });

  it("filters by category and channel", async () => {
    const linkedin = await inboxList({ channel: "linkedin_dm" });
    assert.ok(linkedin.length >= 1 && linkedin.every((r) => r.channel === "linkedin_dm"));
    const questions = await inboxList({ category: "question" });
    assert.ok(questions.every((r) => r.category === "question"));
  });

  it("drafts a short reply with call times and no price for interested leads and questions; not for not-now", async () => {
    const sl = await prisma.inquiry.findFirstOrThrow({ where: { orgId, email: `dana.${stamp}@reyesadvisory.example` } });
    const thread = await inboxThread(sl.id);
    assert.ok(thread?.draft, "a draft was written on arrival");
    assert.equal(thread!.draft!.status, "draft");
    const slots = proposeCallSlots(new Date(), 3);
    assert.deepEqual(checkDraft(thread!.draft!.body, slots), []);
    const redo = await draftInboxReply(sl.id, ownerId);
    assert.equal(redo.origin, "demo");
    assert.equal(await prisma.replyDraft.count({ where: { inquiryId: sl.id, status: "draft" } }), 1);

    const nn = ADAPTERS.manychat(unique("manychat-full-contact.json"));
    assert.ok(nn.ok);
    const out = await ingestInbound(nn.lead);
    assert.equal(out.category, "not_now");
    assert.equal(out.draftId, null);
    await assert.rejects(draftInboxReply(out.inquiryId, ownerId), /interested leads and questions/);
  });

  it("Approve and send records the approval and sends nothing without a sender; Mark sent sets first response", async () => {
    const sl = await prisma.inquiry.findFirstOrThrow({ where: { orgId, email: `dana.${stamp}@reyesadvisory.example` } });
    const d = (await inboxThread(sl.id))!.draft!;
    const res = await approveAndSend(d.id, ownerId, "Hi Dana, edited by the owner.");
    assert.equal(res.sent, false);
    const approved = await prisma.replyDraft.findUniqueOrThrow({ where: { id: d.id } });
    assert.equal(approved.status, "approved");
    assert.equal(approved.body, "Hi Dana, edited by the owner.");
    assert.equal(approved.approvedById, ownerId);
    assert.equal(await prisma.leadMessage.count({ where: { inquiryId: sl.id, direction: "out" } }), 0);
    assert.equal((await prisma.inquiry.findUniqueOrThrow({ where: { id: sl.id } })).firstResponseAt, null);
    await markReplySent(d.id, ownerId);
    const done = await prisma.inquiry.findUniqueOrThrow({ where: { id: sl.id } });
    assert.ok(done.firstResponseAt);
    const row = (await inboxList({})).find((r) => r.id === sl.id)!;
    assert.equal(row.firstResponse.responded, true);
  });

  it("with a registered sender, Approve and send hands over the approved text once", async () => {
    const sent: OutgoingReply[] = [];
    registerSender("email", { name: "fake", send: async (r) => (sent.push(r), { sent: true }) });
    const f = unique("smartlead-reply.json");
    (f.reply_message as Record<string, unknown>).message_id = `<reply-${stamp}-b@x.example>`;
    f.sl_lead_email = f.to_email = `jo.${stamp}@acme-example.com`;
    const r = ADAPTERS.smartlead(f);
    assert.ok(r.ok);
    const out = await ingestInbound(r.lead);
    assert.ok(out.draftId);
    const res = await approveAndSend(out.draftId!, ownerId, "Hi Jo, short reply.");
    assert.equal(res.sent, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body, "Hi Jo, short reply.");
    assert.equal((await prisma.replyDraft.findUniqueOrThrow({ where: { id: out.draftId! } })).status, "sent");
    registerSender("email", null);
  });

  it("Mark booked, Snooze and Disqualify move the lead between views", async () => {
    const hr = await prisma.inquiry.findFirstOrThrow({ where: { orgId, link: `https://www.linkedin.com/in/marcus-${stamp}/` } });
    await snoozeLead(hr.id, new Date(Date.now() + 3 * 86_400_000));
    assert.ok(!(await inboxList({ view: "open" })).some((r) => r.id === hr.id));
    assert.ok((await inboxList({ view: "snoozed" })).some((r) => r.id === hr.id));
    await assert.rejects(snoozeLead(hr.id, new Date(Date.now() - 1000)), /future/);
    await markBooked(hr.id);
    assert.ok((await inboxList({ view: "booked" })).some((r) => r.id === hr.id));
    const qz = await prisma.inquiry.findFirstOrThrow({ where: { orgId, email: `alex.${stamp}@morenolegal.example` } });
    await disqualifyLead(qz.id, "Not a fit");
    const lost = await prisma.inquiry.findUniqueOrThrow({ where: { id: qz.id } });
    assert.equal(lost.stage, "lost");
    assert.match(lost.notes ?? "", /Not a fit/);
    assert.equal(await prisma.replyDraft.count({ where: { inquiryId: qz.id, status: { in: ["draft", "approved"] } } }), 0);
    assert.ok((await inboxList({ view: "closed" })).some((r) => r.id === qz.id));
  });

  it("webhook handler: secret required, stores, dedupes, ignores non-reply events", async () => {
    const url = "http://localhost/api/webhooks/inbox/quiz";
    const body = JSON.stringify({ ...unique("quiz.json"), submissionId: `qz-${stamp}-web`, email: `web.${stamp}@example.org` });
    const post = (u: string, b: string, headers: Record<string, string> = {}) => new NextRequest(u, { method: "POST", body: b, headers: { "content-type": "application/json", ...headers } });

    assert.equal((await handleInboxWebhook("quiz", post(url, body))).status, 401);
    assert.equal((await handleInboxWebhook("quiz", post(url, body, { "x-threadline-secret": "wrong" }))).status, 401);
    const ok = await handleInboxWebhook("quiz", post(url, body, { "x-threadline-secret": SECRET }));
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).outcome, "created");
    const dup = await handleInboxWebhook("quiz", post(url, body, { "x-threadline-secret": SECRET }));
    assert.equal((await dup.json()).outcome, "duplicate");
    assert.equal((await handleInboxWebhook("quiz", post(url, "{not json", { "x-threadline-secret": SECRET }))).status, 400);

    const open = await handleInboxWebhook("smartlead", post(`http://localhost/api/webhooks/inbox/smartlead?secret=${SECRET}`, JSON.stringify({ event_type: "EMAIL_OPEN" })));
    assert.equal((await open.json()).outcome, "ignored");

    delete process.env.INBOX_SECRET_HEYREACH;
    assert.equal((await handleInboxWebhook("heyreach", post("http://localhost/api/webhooks/inbox/heyreach", "{}"))).status, 503);
  });
});
