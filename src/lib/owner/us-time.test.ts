import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { callRank, callable, showPhone, theirTime, usPhone } from "./us-time";

const at = (s: string) => new Date(s);

describe("US call times", () => {
  it("knows who can be called in the 17:30 UK block", () => {
    const t = at("2027-01-05T17:30:00Z"); // 9:30 Pacific, 12:30 Eastern
    assert.equal(theirTime(t, "CA")!.replace(/\s/g, " "), "9:30 AM");
    assert.deepEqual(["CA", "NY", "HI"].map((s) => callable(t, s)), ["now", "now", "early"]);
    assert.ok(callRank(t, "CA") < callRank(t, "NY"));
    assert.equal(callable(t, null), "unknown");
  });
  it("never calls early in either half of a split state, late, or at the weekend", () => {
    const early = at("2027-01-05T14:30:00Z"); // 8:30 Central, 7:30 Mountain
    assert.deepEqual([callable(early, "IL"), callable(early, "TX")], ["now", "early"]);
    assert.equal(callable(at("2027-01-05T23:00:00Z"), "NY"), "late");
    assert.equal(callable(at("2027-01-09T17:30:00Z"), "NY"), "weekend");
  });
  it("follows the clocks, which change on different days", () => {
    assert.equal(callable(at("2027-03-15T12:30:00Z"), "NY"), "now"); // US has changed, UK hasn't
    assert.equal(callable(at("2027-03-12T12:30:00Z"), "NY"), "early");
  });
  it("reads US numbers however they're written, and refuses the rest", () => {
    for (const p of ["(312) 555-0100", "1-312-555-0100", "+1 312.555.0100"]) assert.equal(usPhone(p), "+13125550100");
    for (const p of ["020 7946 0958", "+44 20 7946 0958", "112 555 0100", "312 555 0100 ext 4", "", null]) assert.equal(usPhone(p), null);
    assert.equal(showPhone("+13125550100"), "(312) 555-0100");
  });
});
