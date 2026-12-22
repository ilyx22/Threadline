import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseSop, templatesIn } from "./doc";

describe("SOP document parser", () => {
  const src = readFileSync("content/sops/instagram-dms-email-replies.md", "utf8");
  const blocks = parseSop(src);

  it("reads the decision tree as a table", () => {
    const table = blocks.find((b) => b.type === "table");
    assert.ok(table && table.type === "table");
    assert.deepEqual(table.header, ["They say", "You send next"]);
    assert.ok(table.rows.length >= 10);
  });

  it("finds the openers and the email reply as copyable templates", () => {
    const text = JSON.stringify(blocks);
    assert.ok(text.includes("I can write you a free video script if useful."));
    assert.ok(blocks.some((b) => b.type === "quote"));
    assert.equal(templatesIn('Say "Hey {name}, quick one. Is {firm} taking on clients?" then wait').length, 1);
  });

  it("keeps nested bullets under their item and numbering after a quote", () => {
    const lists = blocks.filter((b) => b.type === "list");
    assert.ok(lists.some((l) => l.type === "list" && l.items.some((i) => i.children.length > 0)));
    assert.ok(lists.some((l) => l.type === "list" && l.ordered && l.start === 3));
  });
});
