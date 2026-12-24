import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { STEPS, STEP_KEYS, advance, currentStep, replyKpis, type OutreachPerson } from "./outreach";
import { findBannedWords } from "@/lib/inbox/draft-rules";
import { CALL_OBJECTIONS, CALL_REPLIER, CALL_SCRIPT, GUIDES, IG_NUDGES, IG_REPLIES, IG_SCRIPT_SENT, LI_ENGAGED, LI_FOLLOWUPS, LI_MESSAGE, linkedInMessage, stepCopy } from "./outreach-copy";
import { PLAN_CHANNELS } from "./plan";

const person = (p: Partial<OutreachPerson>): OutreachPerson => ({ state: "new", channel: "instagram", igStage: null, firstTouchAt: null, outreachStep: null, ...p });

describe("outreach steps", () => {
  it("walks Instagram: opener, nudge next day, nudge 3 days later, then LinkedIn", () => {
    const a = advance("ig_opener", "sent", 0);
    assert.deepEqual([a.outreachStep, a.days, a.outcome.kpis], ["ig_nudge_1", 1, ["ig_dms"]]);
    const b = advance("ig_nudge_1", "sent", 0);
    assert.deepEqual([b.outreachStep, b.days, b.outcome.kpis], ["ig_nudge_2", 3, []]);
    const c = advance("ig_nudge_2", "sent", 0);
    assert.equal(c.outreachStep, "li_connect");
    assert.equal(c.nextAction, "Connect on LinkedIn");
  });

  it("stops a repeating step at its limit and rests for 90 days", () => {
    assert.deepEqual([advance("call", "no_answer", 5).outreachStep, advance("call", "no_answer", 5).outreachCount], ["call", 6]);
    const last = advance("call", "no_answer", 6);
    assert.deepEqual([last.outreachStep, last.days], ["done", 90]);
  });

  it("every step leads somewhere real and its outcomes are unique", () => {
    for (const k of STEP_KEYS) {
      const s = STEPS[k];
      assert.equal(new Set(s.outcomes.map((o) => o.key)).size, s.outcomes.length);
      for (const o of s.outcomes) if (typeof o.next === "object") assert.ok(STEPS[o.next.step], `${k} ${o.key}`);
    }
    assert.throws(() => advance("loom", "nope", 0));
  });

  it("works out where existing records are without any new data", () => {
    assert.equal(currentStep(person({ igStage: "to_dm" })), "ig_opener");
    assert.equal(currentStep(person({ igStage: "opener_sent" })), "ig_nudge_1");
    assert.equal(currentStep(person({ igStage: "replied" })), null);
    assert.equal(currentStep(person({ igStage: "positive", state: "replied" })), "ig_script");
    assert.equal(currentStep(person({ igStage: "lost" })), null);
    assert.equal(currentStep(person({ channel: "LinkedIn DM", state: "qualified_b" })), "li_connect");
    assert.equal(currentStep(person({ channel: "dream100", state: "qualified_a" })), "loom");
    assert.equal(currentStep(person({ channel: "dream100", state: "contacted", firstTouchAt: new Date() })), "loom_followup");
    assert.equal(currentStep(person({ channel: "cold call", state: "qualified_b" })), "call");
    // not checked for fit yet, or already talking: not on a list
    assert.equal(currentStep(person({ channel: "linkedin", state: "new" })), null);
    assert.equal(currentStep(person({ channel: "linkedin", state: "replied" })), null);
    assert.equal(currentStep(person({ igStage: "opener_sent", outreachStep: "done" })), null);
  });

  it("counts a logged reply on the right number", () => {
    assert.deepEqual(replyKpis("instagram", "yes"), ["ig_replies", "ig_positive"]);
    assert.deepEqual(replyKpis("instagram", "no"), ["ig_replies"]);
    assert.deepEqual(replyKpis("linkedin", "question"), ["li_replies"]);
    assert.deepEqual(replyKpis("calls", "yes"), []);
  });

  it("uses only words that are in the guide", () => {
    const sop = readFileSync("content/sops/instagram-dms-email-replies.md", "utf8");
    for (const line of [...Object.values(IG_NUDGES), ...Object.values(IG_REPLIES), IG_SCRIPT_SENT]) assert.ok(sop.includes(line), line);
    assert.ok(stepCopy("loom", "B")!.includes("[Link]"));
    assert.equal(stepCopy("loom_followup", "B"), null);
    assert.equal(stepCopy("call", "B"), null);
    const li = readFileSync("content/sops/linkedin.md", "utf8");
    for (const line of [...Object.values(LI_MESSAGE), LI_ENGAGED, ...LI_FOLLOWUPS]) assert.ok(li.includes(line), line);
    const calls = readFileSync("content/sops/cold-calls.md", "utf8");
    assert.ok(calls.includes(CALL_REPLIER));
    for (const s of CALL_SCRIPT.filter((x) => x.key !== "dig")) assert.ok(calls.includes(s.say[0].replace(/^Thanks\. /, "").split("? ")[0].slice(0, 60)), s.key);
  });

  it("keeps prices, hype and made-up proof out of every line", () => {
    const words = [...Object.values(GUIDES).flatMap((g) => g?.rows ?? []), ...CALL_OBJECTIONS.rows].map((r) => r.say).concat(CALL_SCRIPT.flatMap((s) => s.say), Object.values(LI_MESSAGE), LI_ENGAGED, LI_FOLLOWUPS);
    for (const w of words) {
      assert.deepEqual(findBannedWords(w), [], w);
      assert.ok(!/[$£]\s?\d/.test(w), w);
    }
  });

  it("LinkedIn: checks on a request for 14 days, then says to take it back", () => {
    let m = advance("li_connect", "sent", 0);
    let day = m.days;
    assert.deepEqual([m.outcome.kpis, m.outreachStep], [["li_requests"], "li_message"]);
    while (m.outreachStep === "li_message") {
      m = advance("li_message", "waiting", m.outreachCount);
      day += m.days;
    }
    assert.deepEqual([m.outreachStep, day], ["li_withdraw", 14]);
    assert.deepEqual([advance("li_withdraw", "withdrawn", 0).outreachStep, advance("li_withdraw", "withdrawn", 0).days], ["done", 90]);
    assert.equal(advance("li_withdraw", "accepted", 0).outreachStep, "li_message");
  });

  it("LinkedIn: fills the message from what was noticed, or leaves a gap to fill", () => {
    const p = { detail: null, engagedWith: null, count: 0 };
    assert.match(linkedInMessage("li_message", "B", p)!, /\[one true/);
    assert.equal(linkedInMessage("li_message", "B", { ...p, detail: "just hired $& two people" }), "Saw {firm} just hired $& two people and wondered who makes your content. Is it you, or someone on the team?");
    assert.match(linkedInMessage("li_message", "C", { ...p, engagedWith: "pricing" })!, /liked the post about pricing/);
    assert.notEqual(linkedInMessage("li_followup", "B", p), linkedInMessage("li_followup", "B", { ...p, count: 1 }));
  });

  it("calls: a time they asked for is kept even after the last try, and never is for good", () => {
    assert.equal(advance("call", "callback", 6).outreachStep, "call");
    assert.equal(advance("call", "gatekeeper", 6).outreachStep, "done");
    assert.equal(advance("call", "never", 0).outreachStep, "done");
    assert.deepEqual([advance("call", "wrong_number", 3).outreachStep, advance("call", "wrong_number", 3).nextAction], ["call", "Find a working number"]);
    assert.equal(currentStep(person({ channel: "cold call", state: "qualified_b", noContactAt: new Date() })), null);
  });

  it("has a guide file for every Dream 100 link", () => {
    for (const f of ["process", "finding-people", "podcasts", "page-and-messages", "filming"]) assert.ok(readFileSync(`content/sops/dream-100-${f}.md`, "utf8").startsWith("# Dream 100"));
    assert.ok(GUIDES.dream100!.rows.every((r) => !/\$\d/.test(r.say)));
  });

  it("plans Instagram at the 15 a day cap", () => {
    assert.equal(PLAN_CHANNELS.find((c) => c.key === "instagram")!.volume, 15);
  });
});
