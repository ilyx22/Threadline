import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { STEPS, STEP_KEYS, advance, currentStep, replyKpis, type OutreachPerson } from "./outreach";
import { GUIDES, IG_NUDGES, IG_REPLIES, IG_SCRIPT_SENT, stepCopy } from "./outreach-copy";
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
      for (const o of s.outcomes) if (o.next !== "rest") assert.ok(STEPS[o.next.step], `${k} ${o.key}`);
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
    assert.equal(stepCopy("li_message", "B"), null);
  });

  it("has a guide file for every Dream 100 link", () => {
    for (const f of ["process", "finding-people", "podcasts", "page-and-messages", "filming"]) assert.ok(readFileSync(`content/sops/dream-100-${f}.md`, "utf8").startsWith("# Dream 100"));
    assert.ok(GUIDES.dream100!.rows.every((r) => !/\$\d/.test(r.say)));
  });

  it("plans Instagram at the 15 a day cap", () => {
    assert.equal(PLAN_CHANNELS.find((c) => c.key === "instagram")!.volume, 15);
  });
});
