import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { AttioClient } from "@/lib/crm/attio";
import { sendOutboxRow } from "@/lib/crm/outbox";
import { syncApplication, syncProspect } from "@/lib/crm/lead-sync";
import { POST } from "@/app/api/webhooks/leads/form/route";
import { emailableWhere, ingestApplicationForm, leadBoard, leadInbox, leadRecord, moveLead, newLeadsWhere } from "./applications";
import { fitFor, parseApplicationForm, type FormAnswers } from "./form";

const stamp = Date.now();
const DAY = 86_400_000;
let n = 0;
const mail = (who: string) => `${who}.${stamp}@acme${stamp}.example`;

const tally = (fields: [string, string, unknown, { id: string; text: string }[]?][], ref = `r${stamp}-${++n}`) => ({
  eventId: `e-${ref}`, eventType: "FORM_RESPONSE", createdAt: new Date().toISOString(),
  data: { responseId: ref, formId: "f1", createdAt: new Date().toISOString(), fields: fields.map(([label, type, value, options]) => ({ key: label, label, type, value, options })) },
});
const REV = [{ id: "a", text: "Under $30K" }, { id: "b", text: "$30K to $50K" }, { id: "c", text: "$50K+" }];
const step1 = (email: string) => tally([["First name", "INPUT_TEXT", "Leah"], ["Business email", "INPUT_EMAIL", email], ["Phone number", "INPUT_PHONE_NUMBER", "+1 555 0100"]]);
const step2 = (email: string, rev: string) => tally([["name", "HIDDEN_FIELDS", "Leah"], ["email", "HIDDEN_FIELDS", email], ["What do you sell?", "INPUT_TEXT", "Brand design"], ["How much revenue do you make a month?", "MULTIPLE_CHOICE", [rev], REV], ["What do you spend on marketing a month?", "INPUT_TEXT", "$2K"], ["When could you start?", "INPUT_TEXT", "January"], ["How many followers do you have?", "INPUT_TEXT", "1,200"], ["Favourite colour", "INPUT_TEXT", "Blue"]]);
const form = (body: unknown): FormAnswers => {
  const r = parseApplicationForm(body);
  assert.ok(r.ok);
  return r.form;
};

const before2 = process.env.INBOX_SECRET_FORM;
before(() => {
  process.env.INBOX_SECRET_FORM = "form-secret-for-tests-only";
});
after(async () => {
  if (before2 === undefined) delete process.env.INBOX_SECRET_FORM;
  else process.env.INBOX_SECRET_FORM = before2;
  const apps = await prisma.application.findMany({ where: { email: { contains: `.${stamp}@` } }, select: { id: true } });
  const ps = await prisma.prospect.findMany({ where: { company: { contains: `${stamp}` } }, select: { id: true } });
  for (const { id } of [...apps, ...ps]) {
    await prisma.crmOutbox.deleteMany({ where: { entityId: { startsWith: id } } });
    await prisma.crmLink.deleteMany({ where: { entityId: { startsWith: id } } });
  }
  await prisma.application.deleteMany({ where: { id: { in: apps.map((a) => a.id) } } });
  await prisma.prospect.deleteMany({ where: { id: { in: ps.map((p) => p.id) } } });
});

describe("the application form", () => {
  it("reads both steps by their labels and keeps anything it doesn't know", () => {
    const f = form(step2("A@B.example", "b"));
    assert.deepEqual([f.email, f.name, f.sells, f.revenue, f.spend, f.start, f.followers], ["a@b.example", "Leah", "Brand design", "$30K to $50K", "$2K", "January", "1,200"]);
    assert.deepEqual(f.other, [{ label: "Favourite colour", value: "Blue" }]);
    assert.equal(parseApplicationForm({ eventType: "OTHER" }).ok, false);
    assert.equal(parseApplicationForm(tally([["Name", "INPUT_TEXT", "x"]])).ok, false);
  });

  it("judges fit on monthly dollars only, at $30K", () => {
    assert.equal(fitFor("tally", "Under $30K"), "not_yet");
    assert.equal(fitFor("tally", "$10K to $30K"), "not_yet");
    assert.equal(fitFor("tally", "$30K to $50K"), "good");
    assert.equal(fitFor("tally", "I'd rather not say"), null);
    assert.equal(fitFor("site", "£250k – £1m"), null, "yearly pounds are for a person to judge");
  });

  it("joins the two steps into one lead, and ignores a repeat", async () => {
    const e = mail("good");
    const one = await ingestApplicationForm(form(step1(e)));
    assert.equal(one.outcome, "created");
    assert.equal(one.fit, null);
    const body = step2(e, "c");
    const two = await ingestApplicationForm(form(body));
    assert.deepEqual([two.outcome, two.id, two.fit], ["updated", one.id, "good"]);
    assert.equal((await ingestApplicationForm(form(body))).outcome, "duplicate");
    const a = await prisma.application.findUniqueOrThrow({ where: { id: one.id }, include: { events: true } });
    assert.deepEqual([a.phone, a.whatYouSell, a.marketingSpend, a.recheckAt, a.roadmapAt], ["+1 555 0100", "Brand design", "$2K", null, null]);
    assert.equal(a.events.length, 2);
    assert.match(a.extra ?? "", /Favourite colour: Blue/);
  });

  it("makes one lead when both steps arrive at the same moment", async () => {
    const e = mail("race");
    await Promise.all([ingestApplicationForm(form(step1(e))), ingestApplicationForm(form(step2(e, "c")))]);
    assert.equal(await prisma.application.count({ where: { email: e } }), 1);
  });
});

describe("a bad fit", () => {
  it("records the roadmap, saves the email, and comes back in 90 days", async () => {
    const e = mail("bad");
    const { id, fit } = await ingestApplicationForm(form(step2(e, "a")));
    assert.equal(fit, "not_yet");
    const a = await prisma.application.findUniqueOrThrow({ where: { id } });
    assert.ok(a.roadmapAt);
    assert.equal(a.roadmapHow, "form");
    assert.equal(a.emailState, "ok");
    assert.ok(Math.abs(a.recheckAt!.getTime() - (Date.now() + 90 * DAY)) < 1.5 * DAY);
    const text = (await leadRecord(id))!.history.map((h) => h.text).join("\n");
    assert.match(text, /Under \$30K a month/);
    assert.match(text, /free roadmap/);
    const inNew = async (now: Date) => (await prisma.application.count({ where: { AND: [newLeadsWhere(now), { id }] } })) === 1;
    assert.equal(await inNew(new Date()), false, "not on the new count today");
    assert.equal((await leadInbox()).find((l) => l.id === id)?.isNew, false, "the page agrees with the menu");
    const later = new Date(Date.now() + 91 * DAY);
    assert.equal(await inNew(later), true);
    assert.ok((await leadInbox(later)).some((l) => l.id === id && l.askAgain));
    assert.ok((await leadBoard()).counts.warm >= 1);
    await moveLead(id, "still_not", later);
    assert.equal(await inNew(later), false);
    assert.equal(await inNew(new Date(Date.now() + 182 * DAY)), true);
  });

  it("an unsubscribe sticks, whatever happens next", async () => {
    const e = mail("unsub");
    const { id } = await ingestApplicationForm(form(step2(e, "a")));
    const emailable = async () => (await prisma.application.count({ where: { AND: [emailableWhere(), { id }] } })) === 1;
    assert.equal(await emailable(), true);
    await moveLead(id, "unsubscribed");
    assert.equal(await emailable(), false);
    await assert.rejects(moveLead(id, "roadmap_emailed"), /unsubscribed/);
    await ingestApplicationForm(form(step2(e, "a")));
    assert.equal(await emailable(), false, "filling the form in again doesn't opt them back in");
  });
});

describe("the form's web address", () => {
  const post = (body: string, headers: Record<string, string> = {}) => POST(new NextRequest("http://localhost/api/webhooks/leads/form", { method: "POST", body, headers }));
  it("is off without a secret, refuses a wrong one, and stores a real one", async () => {
    const body = JSON.stringify(step2(mail("web"), "b"));
    const s = process.env.INBOX_SECRET_FORM;
    delete process.env.INBOX_SECRET_FORM;
    assert.equal((await post(body)).status, 503);
    process.env.INBOX_SECRET_FORM = s;
    assert.equal((await post(body, { "x-threadline-secret": "nope" })).status, 401);
    const ok = await post(body, { "x-threadline-secret": s! });
    assert.deepEqual([ok.status, (await ok.json()).outcome], [200, "created"]);
    assert.equal((await post("{", { "x-threadline-secret": s! })).status, 400);
  });
});

describe("leads in Attio (fake)", () => {
  const ON = { ATTIO_LEAD_SYNC: "on" };
  const calls: { method: string; path: string }[] = [];
  let rec = 0;
  const client = new AttioClient("test", (async (url: string, init: RequestInit) => {
    calls.push({ method: init.method!, path: new URL(url).pathname });
    return new Response(JSON.stringify({ data: { id: { record_id: `rec_${stamp}_${++rec}` } } }), { status: 200 });
  }) as unknown as typeof fetch);
  const send = async (ids: string[]) => {
    for (const id of ids) assert.equal(await sendOutboxRow(id, { client }), "sent");
  };

  it("is off until switched on", async () => {
    const { id } = await ingestApplicationForm(form(step2(mail("off"), "c")));
    assert.deepEqual(await syncApplication(id, {}), []);
    assert.equal(await prisma.crmOutbox.count({ where: { entityId: { startsWith: id } } }), 0);
  });

  it("sends company, person and one deal, then updates that deal instead of making another", async () => {
    const { id } = await ingestApplicationForm(form(step2(mail("deal"), "c")));
    await send(await syncApplication(id, ON));
    assert.equal(calls.filter((c) => c.method === "POST" && /deals/.test(c.path)).length, 1);
    await moveLead(id, "booked");
    const again = await syncApplication(id, ON);
    await send(again.slice(-1));
    assert.equal(calls.filter((c) => c.method === "POST" && /deals/.test(c.path)).length, 1, "no second deal");
    assert.equal(calls.filter((c) => c.method === "PATCH" && /deals/.test(c.path)).length, 1);
    assert.deepEqual(await syncApplication(id, ON), again, "asking twice queues nothing new");
  });

  it("keeps a bad fit as a person, never a deal", async () => {
    const { id } = await ingestApplicationForm(form(step2(mail("nodeal"), "a")));
    await syncApplication(id, ON);
    assert.equal(await prisma.crmOutbox.count({ where: { entityId: { startsWith: id }, operation: "upsert_deal" } }), 0);
    assert.equal(await prisma.crmOutbox.count({ where: { entityId: { startsWith: id }, operation: "upsert_person" } }), 1);
  });

  it("copies outreach people only once they reply", async () => {
    const p = await prisma.prospect.create({ data: { company: `Sync ${stamp}`, website: `https://sync${stamp}.example`, channel: "linkedin", state: "contacted" } });
    assert.deepEqual(await syncProspect(p.id, ON), []);
    await prisma.prospect.update({ where: { id: p.id }, data: { state: "replied", repliedAt: new Date() } });
    assert.equal((await syncProspect(p.id, ON)).length, 2);
  });
});
