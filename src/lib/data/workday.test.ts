import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { prisma } from "@/lib/db/client";
import { workday } from "./workday";

const stamp = Date.now();
const make = (n: string, data: object) => prisma.prospect.create({ data: { company: `Day ${stamp} ${n}`, contactName: n, channel: "cold call", state: "qualified_b", phone: "+13125550142", usState: "IL", createdAt: new Date("2001-01-01"), ...data } });
after(async () => void (await prisma.prospect.deleteMany({ where: { company: { startsWith: `Day ${stamp}` } } })));
const calls = async (at: string) => (await workday(new Date(at))).methods.find((m) => m.method.key === "calls")!;

describe("the day's lists", () => {
  it("puts someone who has to wait below someone who can be rung, and says there's work left", async () => {
    const soon = new Date();
    const today = soon.toISOString().slice(0, 10);
    await make("fresh", {});
    await make("later", { state: "contacted", firstTouchAt: new Date("2020-01-01"), outreachStep: "call", outreachCount: 1, nextActionDueAt: new Date(Math.min(soon.getTime() + 60 * 60_000, Date.parse(`${today}T23:59:30Z`))) });
    const names = (await calls(soon.toISOString())).people.map((p) => p.name);
    if (names.includes("later") && names.includes("fresh")) assert.ok(names.indexOf("fresh") < names.indexOf("later"), names.join());
    const start = await calls("2027-01-05T12:00:00Z");
    assert.equal(start.left, (start.target ?? 0) - start.done); // never "done" just because the list is short
    assert.equal((await calls("2027-01-09T12:00:00Z")).left, 0); // nobody is rung on a Saturday
  });

  it("offers no new LinkedIn requests before 28 December or at a weekend", async () => {
    await make("li", { channel: "linkedin", linkedinUrl: "https://www.linkedin.com/in/x/" });
    const li = async (at: string) => (await workday(new Date(at))).methods.find((m) => m.method.key === "linkedin")!.people.filter((p) => p.step === "li_connect").length;
    assert.deepEqual([await li("2026-12-24T12:00:00Z"), await li("2027-01-02T12:00:00Z")], [0, 0]);
    assert.ok((await li("2026-12-28T12:00:00Z")) >= 1 && (await li("2026-12-28T12:00:00Z")) <= 5);
  });
});
