import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { outputSettings } from "./anthropic";
import { refinePrompt } from "./prompts";

describe("what we send to the model", () => {
  it("never sends a temperature, and keeps the whole limit for the answer", () => {
    assert.deepEqual(outputSettings("claude-sonnet-5", 200), { max_tokens: 200, thinking: { type: "disabled" } });
    for (const m of ["claude-sonnet-5-5", "claude-opus-5-5"]) {
      const s = outputSettings(m, 200);
      assert.equal("thinking" in s, false); // these refuse "disabled"
      assert.ok(s.max_tokens > 2000);
    }
  });
  it("asks a revision to own up to any fact it adds, and shows it the call to action", () => {
    const p = refinePrompt({ context: "", hook: "h", body: "b", cta: "Book a call", instruction: "shorter" as never }).user;
    assert.match(p, /"claims"/);
    assert.match(p, /Book a call/);
  });
});
