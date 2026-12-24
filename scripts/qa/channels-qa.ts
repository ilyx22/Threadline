/**
 * Browser check of the LinkedIn, cold call and cold email pages against a LOCAL
 * database: adds test people, works a few, and saves screenshots.
 *   QA_BASE=http://127.0.0.1:3105 node scripts/qa/run.cjs channels-qa
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { launchChrome, open, setViewport, sleep } from "./cdp";

const BASE = process.env.QA_BASE ?? "http://127.0.0.1:3000";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("local database only");
const db = new PrismaClient();
const SHOTS = path.join("scripts", "qa", ".shots", "channels");
mkdirSync(SHOTS, { recursive: true });
const TAG = `QA channels ${Date.now()}`;
let failed = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
};

async function main() {
  const user = await db.user.findUniqueOrThrow({ where: { email: "qa-local@threadline.test" } });
  const token = randomBytes(32).toString("base64url");
  const session = await db.session.create({ data: { userId: user.id, token: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 3_600_000) } as never });
  const make = (n: string, data: object) => db.prospect.create({ data: { company: `${TAG} ${n}`, state: "qualified_b", createdAt: new Date("2020-01-01"), ...data } as never });
  const c1 = await make("Harbor Tax", { contactName: "Dana Reyes", channel: "cold call", phone: "+13125550101", igDetail: "Runs a 14-person tax firm" });
  const c2 = await make("Northside IT", { contactName: "Chris Vale", channel: "cold call", phone: "+12145550102", usState: "TX" });
  await make("No Number Co", { contactName: "Alex Poe", channel: "cold call" });
  const l1 = await make("Peak Advisory", { contactName: "Morgan Hill", channel: "linkedin", linkedinUrl: "https://www.linkedin.com/in/qa-morgan/", engagedWith: "why referrals dry up" });
  const l2 = await make("Stone Legal", { contactName: "Riley Stone", channel: "linkedin", linkedinUrl: "https://www.linkedin.com/in/qa-riley/", outreachStep: "li_message", liRequestedAt: new Date(), firstTouchAt: new Date() });
  const d1 = await make("Dream Co", { contactName: "Sam Dream", channel: "dream100", state: "qualified_a", linkedinUrl: "https://www.linkedin.com/in/qa-sam/", liRequestedAt: new Date(Date.now() - 15 * 86_400_000) });
  const org = await db.organization.findFirstOrThrow({ where: { kind: "internal" } });
  const inq = await db.inquiry.create({ data: { orgId: org.id, name: "Jamie Fox", company: `${TAG} Fox CPA`, channel: "email", source: "outbound", occurredAt: new Date(), category: "interested", prospectId: c1.id, evidenceBasis: "client_reported", evidenceSource: "qa", messages: { create: { orgId: org.id, direction: "in", channel: "email", body: "Yes, happy to see those scripts.", occurredAt: new Date() } } } as never });

  const { cdp, close } = await launchChrome({ port: 9371, profileDir: path.join(SHOTS, ".profile") });
  const errors: string[] = [];
  const run = async <T,>(expression: string): Promise<T> => ((await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T } }).result.value;
  const text = () => run<string>("document.querySelector('main')?.innerText ?? document.body.innerText");
  const shot = async (name: string) => {
    const [w, h] = await run<[number, number]>("[innerWidth, document.documentElement.scrollHeight]");
    const r = await cdp.send<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: Math.min(h, 6000), scale: 1 } });
    writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(r.data, "base64"));
  };
  const click = async (label: string) => {
    const ok = await run<boolean>(`(() => { const b = [...document.querySelectorAll("main button, main a, [role=dialog] button")].find((x) => x.innerText.trim().startsWith(${JSON.stringify(label)}) && x.offsetParent); if (!b) return false; b.click(); return true; })()`);
    await sleep(2500);
    return ok;
  };
  const until = async (ok: () => Promise<boolean>) => {
    for (let i = 0; i < 20 && !(await ok()); i++) await sleep(500);
  };
  const key = async (k: string) => {
    await run(`document.activeElement?.blur()`);
    for (const type of ["keyDown", "keyUp"]) await cdp.send("Input.dispatchKeyEvent", { type, key: k, text: type === "keyDown" ? k : undefined });
    await sleep(2500);
  };
  try {
    await cdp.send("Network.setCookie", { name: "threadline_session", value: token, url: BASE, httpOnly: true, path: "/" });
    for (const [size, w, h] of [["desktop", 1360, 900], ["phone", 390, 844]] as const) {
      await setViewport(cdp, w, h);
      for (const slug of ["cold-calls", "linkedin", "cold-email", "dream-100"]) {
        await open(cdp, `${BASE}/admin/sales/${slug}`);
        await sleep(1200);
        check(`${slug} ${size}: no sideways scroll`, !(await run<boolean>("document.documentElement.scrollWidth > innerWidth + 1")));
        check(`${slug} ${size}: no error page`, !/something went wrong|application error/i.test(await text()));
        await shot(`${slug}-${size}`);
      }
    }
    await setViewport(cdp, 1360, 900);

    await open(cdp, `${BASE}/admin/sales/cold-calls`);
    let t = await text();
    check("calls: first person, script and number", t.includes("Dana Reyes") && t.includes("Hi Dana, it's Ilyas") && t.includes("(312) 555-0101"));
    check("calls: someone with no number is counted, not listed", /needs a working number/.test(t) && !t.includes("Alex Poe"));
    await run(`[...document.querySelectorAll("main button")].find((b) => b.innerText.includes("Chris Vale"))?.click()`);
    await sleep(400);
    t = await text();
    check("calls: out of hours hides the Call button", /Too (early|late)|weekend/.test(t) ? !/Call \(214\)/.test(t) : /Call \(214\)/.test(t));
    await run(`[...document.querySelectorAll("main button")].find((b) => b.innerText.includes("Dana Reyes"))?.click()`);
    await sleep(300);
    await run(`(() => { const a = [...document.querySelectorAll("main a")].find((x) => x.href.startsWith("tel:")); a.addEventListener("click", (e) => e.preventDefault()); a.click(); })()`);
    await sleep(1600);
    check("calls: the timer runs", await run<boolean>(`/0:0[1-9]/.test(document.querySelector("[role=timer]")?.innerText ?? "")`));
    // Mid-call, somebody better to ring turns up and the page refreshes: the person on screen must not change.
    const pushy = await make("Pushy Co", { contactName: "Aaron Pushy", channel: "cold call", phone: "+13125550109", state: "contacted", firstTouchAt: new Date(), outreachStep: "call", outreachCount: 1, nextActionDueAt: new Date(Date.now() - 60_000) });
    await run(`(async () => { await fetch(location.href, { headers: { RSC: "1" } }); window.dispatchEvent(new Event("focus")); })()`);
    await run(`document.querySelector("main summary")?.click()`);
    await run(`(() => { const c = [...document.querySelectorAll("main input[type=checkbox]")][0]; c.click(); c.click(); })()`); // a tick refreshes the page data
    await until(async () => (await text()).includes("Aaron Pushy"));
    check("calls: a refresh mid-call shows the new person in the list", (await text()).includes("Aaron Pushy"));
    check("calls: but keeps who you're talking to, and the timer", await run<boolean>(`document.querySelector("[aria-label='This call'] h2")?.innerText === "Dana Reyes" && /0:[0-9]/.test(document.querySelector("[role=timer]")?.innerText ?? "")`));
    await db.prospect.delete({ where: { id: pushy.id } });
    await click("Never gets done");
    await key("1");
    const e1 = await db.outreachEvent.findFirst({ where: { prospectId: c1.id }, orderBy: { at: "desc" } });
    check("calls: key 1 logs no answer, with the angle and time", e1?.outcome === "no_answer" && e1.angle === "time" && (e1.seconds ?? 0) >= 1, JSON.stringify({ o: e1?.outcome, a: e1?.angle, s: e1?.seconds }));
    check("calls: one press, one record", (await db.outreachEvent.count({ where: { prospectId: c1.id } })) === 1);
    await run(`[...document.querySelectorAll("button")].filter((b) => b.innerText.trim() === "Undo" && b.offsetParent && !b.closest("main")).at(-1)?.click()`);
    await sleep(300);
    await until(async () => Boolean((await db.outreachEvent.findFirst({ where: { prospectId: c1.id } }))?.undoneAt));
    check("calls: undo from the message", Boolean((await db.outreachEvent.findFirst({ where: { prospectId: c1.id } }))?.undoneAt));

    await open(cdp, `${BASE}/admin/sales/linkedin`);
    await sleep(800);
    t = await text();
    check("linkedin: an old Dream 100 request says take it back", /Sam Dream[\s\S]{0,40}take it back/.test(t));
    await click("Withdrawn");
    check("linkedin: withdrawn is saved and their step is unchanged", await db.prospect.findUniqueOrThrow({ where: { id: d1.id } }).then((p) => Boolean(p.liWithdrawnAt) && p.outreachStep === null));
    await run(`[...document.querySelectorAll("main button")].find((b) => b.innerText.includes("Riley Stone"))?.click()`);
    await sleep(500);
    await shot("linkedin-message");
    await run(`(() => { const i = [...document.querySelectorAll("main input")].find((x) => x.closest("label")?.innerText.startsWith("What did you notice")); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, "just opened a second office"); i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await click("Put it in the message");
    await until(async () => (await text()).includes("just opened a second office"));
    check("linkedin: what you noticed goes into the message", (await text()).includes("just opened a second office"));
    const early = new Date() < new Date("2026-12-28T00:00:00Z") || [0, 6].includes(new Date().getUTCDay());
    if (!early) {
      await run(`[...document.querySelectorAll("main button")].find((b) => b.innerText.includes("Morgan Hill"))?.click()`);
      await sleep(500);
      await click("Request sent");
    }
    check(early ? "linkedin: nobody new is offered before the start date or at the weekend" : "linkedin: a request is counted once", early ? !(await text()).includes("Morgan Hill") : await db.outreachEvent.count({ where: { prospectId: l1.id, kpis: { contains: "li_requests" } } }).then((n) => n === 1));

    await open(cdp, `${BASE}/admin/sales/cold-email`);
    await sleep(800);
    t = await text();
    check("email: the reply, the clock and a call button", t.includes("Yes, happy to see those scripts") && t.includes("Ring them"));
    await shot("cold-email-answer");
    await run(`(() => { const c = [...document.querySelectorAll("main input[type=checkbox]")][0]; c.click(); })()`);
    await sleep(1500);
    check("email: a setup job stays ticked", (await db.setupTick.count({ where: { key: "em_address" } })) === 1);
    for (const g of ["linkedin", "cold-calls", "cold-email"]) {
      await open(cdp, `${BASE}/admin/sops/${g}`);
      await sleep(600);
      check(`guide ${g} opens`, (await text()).length > 1500);
    }
    await shot("guide-cold-email");
  } finally {
    await close();
    await db.setupTick.deleteMany({});
    await db.outreachEvent.deleteMany({ where: { inquiryId: inq.id } });
    await db.inquiry.deleteMany({ where: { id: inq.id } });
    await db.prospect.deleteMany({ where: { company: { startsWith: TAG } } });
    await db.session.deleteMany({ where: { id: session.id } });
    await db.$disconnect();
  }
  void [c2, l2, errors];
  console.log(failed ? `${failed} FAILED` : "all passed");
  process.exitCode = failed ? 1 : 0;
}
void main();
