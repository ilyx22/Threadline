import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fromHeyReach, fromManyChat, fromQuiz, fromSmartlead, stripQuoted } from "./adapters";
import { FIRST_RESPONSE_TARGET_MINUTES, firstResponse, isNoCallDay, proposeCallSlots, workingMinutesBetween, zonedTime } from "./availability";
import { classifyByRules } from "./classify-rules";
import { BANNED_WORDS, checkDraft, composeTemplateDraft, findBannedWords, mentionsPrice } from "./draft-rules";
import { isHot } from "./notify";
import { configuredSecret, presentedSecrets, secretMatches } from "./secret";
import { isFreeEmailDomain, isReadyTimeline, moneyLowerBound, scoreLead } from "./scoring";

const fixture = (name: string) => JSON.parse(readFileSync(path.join(process.cwd(), "src/lib/inbox/fixtures", name), "utf8")) as unknown;
const ET = "America/New_York";

describe("owner inbox: adapters against documented samples", () => {
  it("Smartlead EMAIL_REPLY: lead email, reply text without the quoted original, message id as externalRef", () => {
    const r = fromSmartlead(fixture("smartlead-reply.json"));
    assert.ok(r.ok);
    assert.equal(r.lead.source, "smartlead");
    assert.equal(r.lead.email, "dana.reyes@reyesadvisory.example");
    assert.equal(r.lead.name, "Dana Reyes");
    assert.equal(r.lead.message, "Hi, this sounds interesting. Can we set up a call next week?");
    assert.equal(r.lead.externalRef, "<CAF-reply-0001@mail.reyesadvisory.example>");
    assert.equal(r.lead.occurredAt?.toISOString(), "2026-12-16T15:10:00.000Z");
    assert.deepEqual(r.lead.engagement, { replied: true, opened: true });
    assert.equal(r.lead.context, "Campaign: Founders Q1 test");
  });

  it("Smartlead: other events are ignored, an unreadable reply is invalid", () => {
    const open = fromSmartlead({ event_type: "EMAIL_OPEN", to_email: "a@b.co" });
    assert.ok(!open.ok && "ignored" in open);
    const bad = fromSmartlead({ event_type: "EMAIL_REPLY" });
    assert.ok(!bad.ok && "invalid" in bad);
  });

  it("HeyReach: the newest message the lead wrote, profile URL, campaign", () => {
    const r = fromHeyReach(fixture("heyreach-reply.json"));
    assert.ok(r.ok);
    assert.equal(r.lead.name, "Marcus Ito");
    assert.equal(r.lead.profileUrl, "https://www.linkedin.com/in/marcus-ito-example/");
    assert.equal(r.lead.message, "How does the filming side work? We're a small team.");
    assert.equal(r.lead.company, "Ito & Partners");
    assert.equal(r.lead.email, null);
    assert.match(r.lead.externalRef, /^hr:2-/);
    const sent = fromHeyReach({ event_type: "connection_request_sent" });
    assert.ok(!sent.ok && "ignored" in sent);
  });

  it("ManyChat: the documented template and the full-contact shape; a stable externalRef", () => {
    const a = fromManyChat(fixture("manychat.json"));
    assert.ok(a.ok);
    assert.equal(a.lead.name, "Priya Shah");
    assert.equal(a.lead.profileUrl, "https://www.instagram.com/priyashah.studio");
    assert.equal(a.lead.email, null);
    assert.equal(a.lead.context, "Trigger: Comment keyword BOOK");
    const again = fromManyChat(fixture("manychat.json"));
    assert.ok(again.ok);
    assert.equal(again.lead.externalRef, a.lead.externalRef);
    const b = fromManyChat(fixture("manychat-full-contact.json"));
    assert.ok(b.ok);
    assert.equal(b.lead.name, "Leo Grant");
    assert.equal(b.lead.email, "leo@gmail.com");
    assert.equal(b.lead.message, "not right now, maybe next quarter");
    assert.ok(!fromManyChat({ name: "x" }).ok);
  });

  it("Quiz: our shape and Tally's FORM_RESPONSE both give answers", () => {
    const a = fromQuiz(fixture("quiz.json"));
    assert.ok(a.ok);
    assert.equal(a.lead.externalRef, "quiz:qz_20261216_0001");
    assert.deepEqual(a.lead.quiz, { monthlyRevenue: "$100k+", typicalClientValue: "$20k-$50k", startTimeline: "Within about 2 weeks" });
    assert.match(a.lead.message, /Monthly revenue: \$100k\+/);
    const t = fromQuiz(fixture("quiz-tally.json"));
    assert.ok(t.ok);
    assert.equal(t.lead.name, "Sam Okafor");
    assert.equal(t.lead.email, "sam.okafor@gmail.com");
    assert.deepEqual(t.lead.quiz, { monthlyRevenue: "$10k-$30k", typicalClientValue: "$1k-$5k", startTimeline: "In 1-3 months" });
    assert.equal(t.lead.context, "Form: Founder content quiz");
    assert.ok(!fromQuiz({ submissionId: "x" }).ok);
  });

  it("strips quoted email history", () => {
    assert.equal(stripQuoted("Yes please.\n\nOn Mon, 1 Dec 2026, Bob wrote:\n> old"), "Yes please.");
    assert.equal(stripQuoted("Sure\n> quoted line\nthanks"), "Sure\nthanks");
  });
});

describe("owner inbox: rule classifier", () => {
  const cases: [string, string][] = [
    ["Please unsubscribe me from this list", "unsubscribe"],
    ["Not interested, remove me", "unsubscribe"],
    ["I am out of the office until 5 January with limited access to email.", "out_of_office"],
    ["We offer cheap backlinks and guest post placements", "spam"],
    ["Not interested, thanks", "objection"],
    ["We already work with an agency for this", "objection"],
    ["Not right now, maybe next quarter", "not_now"],
    ["Sounds interesting, let's talk", "interested"],
    ["Yes please, send me more details", "interested"],
    ["How much does it cost?", "question"],
    ["What does the process look like?", "question"],
  ];
  for (const [text, expected] of cases) {
    it(`"${text}" is ${expected}`, () => assert.equal(classifyByRules(text).category, expected));
  }
  it("a quiz with no free text is interested", () => {
    assert.equal(classifyByRules("Quiz submission\nMonthly revenue: $10k", { source: "quiz" }).category, "interested");
  });
});

describe("owner inbox: score", () => {
  it("free mail scores below a company domain", () => {
    assert.equal(isFreeEmailDomain("sam@gmail.com"), true);
    assert.equal(isFreeEmailDomain("sam@morenolegal.com"), false);
    const base = { engagement: { replied: true, opened: true }, inboundCount: 1, category: "interested" as const };
    assert.ok(scoreLead({ ...base, email: "sam@gmail.com" }).score < scoreLead({ ...base, email: "sam@morenolegal.com" }).score);
  });

  it("reads money bands and only 'within about 2 weeks' as ready", () => {
    assert.equal(moneyLowerBound("$30k-$100k"), 30_000);
    assert.equal(moneyLowerBound("100k+"), 100_000);
    assert.ok(moneyLowerBound("Under $10k")! < 10_000);
    assert.equal(moneyLowerBound("£1,500"), 1_500);
    assert.equal(moneyLowerBound("not sure"), null);
    assert.equal(isReadyTimeline("Within about 2 weeks"), true);
    assert.equal(isReadyTimeline("within_2_weeks"), true);
    assert.equal(isReadyTimeline("in two weeks"), true);
    assert.equal(isReadyTimeline("ASAP"), false);
    assert.equal(isReadyTimeline("In 1-3 months"), false);
    assert.equal(isReadyTimeline("Within about 4 weeks"), false);
  });

  it("quiz answers move the score; a ready, high-value company lead is hot", () => {
    const strong = scoreLead({ engagement: { replied: true, opened: null }, inboundCount: 1, email: "alex@morenolegal.example", category: "interested", quiz: { monthlyRevenue: "$100k+", typicalClientValue: "$20k-$50k", startTimeline: "Within about 2 weeks" } });
    const weak = scoreLead({ engagement: { replied: true, opened: null }, inboundCount: 1, email: "alex@gmail.com", category: "interested", quiz: { monthlyRevenue: "Under $10k", typicalClientValue: "Under $1k", startTimeline: "Just exploring" } });
    assert.ok(strong.score >= 85, `strong ${strong.score}`);
    assert.ok(weak.score < 50, `weak ${weak.score}`);
    assert.equal(isHot("interested", strong.score), true);
    assert.equal(isHot("interested", weak.score), false);
    assert.equal(strong.parts.find((p) => p.key === "quiz")?.points, 40);
  });

  it("unknown parts are left out, not counted as zero; unsubscribe and spam score 0; out of office is capped", () => {
    const linkedin = scoreLead({ engagement: { replied: true, opened: null }, inboundCount: 1, email: null, category: "interested" });
    assert.equal(linkedin.parts.length, 2);
    assert.equal(linkedin.score, Math.round((100 * 45) / 55));
    assert.equal(scoreLead({ engagement: { replied: true, opened: true }, inboundCount: 3, email: "a@acme.com", category: "unsubscribe" }).score, 0);
    assert.equal(scoreLead({ engagement: { replied: true, opened: true }, inboundCount: 1, email: "a@acme.com", category: "spam" }).score, 0);
    assert.ok(scoreLead({ engagement: { replied: true, opened: true }, inboundCount: 1, email: "a@acme.com", category: "out_of_office" }).score <= 15);
  });

  it("stays within 0-100", () => {
    const max = scoreLead({ engagement: { replied: true, opened: true }, inboundCount: 5, email: "a@acme.com", category: "interested", quiz: { monthlyRevenue: "$1m", typicalClientValue: "$100k", startTimeline: "within 2 weeks" } });
    assert.equal(max.score, 100);
  });
});

describe("owner inbox: availability and response time", () => {
  it("converts Eastern wall time across daylight saving", () => {
    assert.equal(zonedTime(2026, 12, 16, 9, 0, ET).toISOString(), "2026-12-16T14:00:00.000Z");
    assert.equal(zonedTime(2026, 7, 15, 9, 0, ET).toISOString(), "2026-07-15T13:00:00.000Z");
  });

  it("offers three slots on different weekdays, 1-7 days out, inside 9-5 Eastern", () => {
    const now = new Date("2026-12-18T15:00:00Z"); // Friday
    const slots = proposeCallSlots(now, 3);
    assert.equal(slots.length, 3);
    const days = new Set<string>();
    for (const s of slots) {
      const diff = s.start.getTime() - now.getTime();
      assert.ok(diff >= 12 * 3600_000 && diff <= 8 * 86_400_000, s.label);
      const wd = new Intl.DateTimeFormat("en-US", { timeZone: ET, weekday: "short" }).format(s.start);
      assert.ok(!["Sat", "Sun"].includes(wd), s.label);
      const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: ET, hour: "numeric", hourCycle: "h23" }).format(s.start));
      assert.ok(hour >= 9 && hour < 17, s.label);
      days.add(s.start.toISOString().slice(0, 10));
      assert.match(s.label, /ET$/);
    }
    assert.equal(days.size, 3);
    assert.match(slots[0].label, /^Monday 21 December, 3:00pm ET$/);
  });

  it("never offers a holiday, and always fits the 19:30 to 23:45 UK booking hours", () => {
    const uk = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
    // Every day for two years, including the weeks when only one country has changed its clocks.
    for (let i = 0; i < 730; i++) {
      const now = new Date(Date.UTC(2026, 11, 20 + i, 12));
      const slots = proposeCallSlots(now, 3);
      assert.equal(slots.length, 3, now.toISOString());
      for (const s of slots) {
        const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: ET }).format(s.start).split("-").map(Number);
        assert.ok(!isNoCallDay(y, m, d), s.label);
        assert.ok(uk(s.start) >= "19:30" && uk(s.start) <= "23:00", `${s.label} is ${uk(s.start)} UK`);
      }
    }
    const labels = proposeCallSlots(new Date("2026-12-23T12:00:00Z"), 3).map((s) => s.label.split(",")[0]);
    assert.deepEqual(labels, ["Monday 28 December", "Tuesday 29 December", "Wednesday 30 December"]);
  });

  it("knows the US federal holidays, observed days and 24 to 26 December", () => {
    const off: [number, number, number][] = [
      [2026, 12, 24], [2026, 12, 25], [2026, 12, 26], [2027, 1, 1], [2027, 1, 18], [2027, 2, 15], [2027, 5, 31], [2027, 6, 18], [2027, 6, 19],
      [2027, 7, 4], [2027, 7, 5], [2027, 9, 6], [2027, 10, 11], [2027, 11, 11], [2027, 11, 25], [2027, 12, 31],
    ];
    for (const [y, m, d] of off) assert.ok(isNoCallDay(y, m, d), `${y}-${m}-${d}`);
    for (const [y, m, d] of [[2026, 12, 23], [2026, 12, 28], [2027, 1, 4], [2027, 1, 11], [2027, 5, 24], [2027, 11, 18]] as [number, number, number][]) assert.ok(!isNoCallDay(y, m, d), `${y}-${m}-${d}`);
  });

  it("counts working minutes only", () => {
    // Wednesday 16 Dec 2026, 10:00 to 10:12 Eastern.
    assert.equal(workingMinutesBetween(new Date("2026-12-16T15:00:00Z"), new Date("2026-12-16T15:12:00Z")), 12);
    // Friday 16:50 Eastern to Monday 09:10 Eastern: 10 + 10.
    assert.equal(workingMinutesBetween(new Date("2026-12-18T21:50:00Z"), new Date("2026-12-21T14:10:00Z")), 20);
    // Overnight on a weekday, outside hours entirely.
    assert.equal(workingMinutesBetween(new Date("2026-12-16T23:00:00Z"), new Date("2026-12-17T13:00:00Z")), 0);
    assert.equal(workingMinutesBetween(new Date("2026-12-17T13:00:00Z"), new Date("2026-12-16T23:00:00Z")), 0);
  });

  it("first response against the 15-minute target", () => {
    assert.equal(FIRST_RESPONSE_TARGET_MINUTES, 15);
    const at = new Date("2026-12-16T15:00:00Z");
    assert.equal(firstResponse(at, new Date("2026-12-16T15:10:00Z")).status, "on_time");
    assert.equal(firstResponse(at, new Date("2026-12-16T15:40:00Z")).status, "late");
    assert.equal(firstResponse(at, null, new Date("2026-12-16T15:05:00Z")).status, "waiting");
    assert.equal(firstResponse(at, null, new Date("2026-12-16T16:00:00Z")).status, "overdue");
    // Arrived Saturday, still within target on Monday 09:05 Eastern.
    assert.equal(firstResponse(new Date("2026-12-19T15:00:00Z"), null, new Date("2026-12-21T14:05:00Z")).status, "waiting");
  });
});

describe("owner inbox: draft rules", () => {
  const slots = proposeCallSlots(new Date("2026-12-16T15:00:00Z"), 3);

  it("finds every banned word and price talk", () => {
    for (const w of BANNED_WORDS) assert.deepEqual(findBannedWords(`This is ${w} stuff`), [w], w);
    assert.deepEqual(findBannedWords("We'll revolutionize your game changer content"), ["revolutionise", "game-changing"]);
    assert.equal(mentionsPrice("It's $2,500 a month"), true);
    assert.equal(mentionsPrice("Our pricing is simple"), true);
    assert.equal(mentionsPrice("Would Tuesday at 3:00pm ET suit?"), false);
  });

  it("the template draft passes its own rules for both categories, offers the times and never prices", () => {
    for (const category of ["interested", "question"] as const) {
      const d = composeTemplateDraft({ name: "Dana Reyes", category, slots, signOff: "Sam" });
      assert.deepEqual(checkDraft(d, slots), [], d);
      assert.match(d, /^Hi Dana,/);
      for (const s of slots) assert.ok(d.includes(s.label));
      assert.ok(d.trim().endsWith("Sam"));
    }
  });

  it("rejects a draft that breaks a rule", () => {
    assert.ok(checkDraft(`Our guaranteed system costs $2k. ${slots[0].label} ${slots[1].label}`, slots).length >= 2);
    assert.deepEqual(checkDraft("Hi, happy to talk. When suits?", slots), ["does not offer at least two of the proposed call times"]);
  });
});

describe("owner inbox: webhook secret", () => {
  const secret = "s3cret-value-for-tests-0123456789";
  it("needs a configured secret of at least 16 characters", () => {
    assert.equal(configuredSecret("quiz", {}), null);
    assert.equal(configuredSecret("quiz", { INBOX_SECRET_QUIZ: "short" }), null);
    assert.equal(configuredSecret("quiz", { INBOX_SECRET_QUIZ: secret }), secret);
  });
  it("accepts the header, a bearer token, the URL and Smartlead's body field; rejects the rest", () => {
    const url = new URL("https://x.test/api/webhooks/inbox/smartlead");
    assert.ok(secretMatches(secret, presentedSecrets("quiz", new Headers({ "x-threadline-secret": secret }), url, null)));
    assert.ok(secretMatches(secret, presentedSecrets("quiz", new Headers({ authorization: `Bearer ${secret}` }), url, null)));
    assert.ok(secretMatches(secret, presentedSecrets("heyreach", new Headers(), new URL(`${url}?secret=${secret}`), null)));
    assert.ok(secretMatches(secret, presentedSecrets("smartlead", new Headers(), url, { secret_key: secret })));
    assert.ok(!secretMatches(secret, presentedSecrets("quiz", new Headers(), url, { secret_key: secret })));
    assert.ok(!secretMatches(secret, presentedSecrets("quiz", new Headers({ "x-threadline-secret": "wrong" }), url, null)));
    assert.ok(!secretMatches(secret, []));
  });
});
