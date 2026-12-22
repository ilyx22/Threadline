import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OPENERS, fillOpener, firstName, normaliseHandle, openerOfDay, parseCsv, parseIgBatch } from "./ig-batch";

describe("Instagram batch import", () => {
  it("parses quoted CSV fields", () => {
    assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\n'), [["a", "b"], ["x, y", 'say "hi"']]);
  });

  it("normalises handles and dedupes within the file", () => {
    assert.equal(normaliseHandle("https://www.instagram.com/Acme.CPA/?hl=en"), "acme.cpa");
    assert.equal(normaliseHandle("@Acme_CPA"), "acme_cpa");
    const csv = [
      "handle,url,name,firm,score,detail,site,followers,tag",
      "acme.cpa,,Jane Doe,Acme CPA,8,posted about Q4 tax,acme.com,1200,#cpafirm",
      "@ACME.CPA,,Jane Doe,Acme CPA,8,dup,acme.com,1200,#cpafirm",
      ",,,,,,,,",
      "bad handle!,,X,,,,,,",
    ].join("\n");
    const { rows, skipped } = parseIgBatch(csv);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].detail, "posted about Q4 tax");
    assert.equal(rows[0].url, "https://www.instagram.com/acme.cpa/");
    assert.equal(skipped.length, 2);
  });

  it("refuses a CSV without a handle column", () => {
    assert.throws(() => parseIgBatch("name,firm\nA,B"));
  });

  it("fills openers and alternates B and C by day", () => {
    assert.equal(firstName("Jane Doe"), "Jane");
    assert.equal(firstName("acme.cpa"), "there");
    assert.match(fillOpener(OPENERS.C, { name: "Jane Doe", firm: "Acme CPA" }), /^Hey Jane, quick one\. Is Acme CPA/);
    assert.equal(openerOfDay("2027-01-05"), "B");
    assert.equal(openerOfDay("2027-01-04"), "C");
  });
});
