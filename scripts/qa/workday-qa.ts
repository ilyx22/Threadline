/**
 * Browser check of the owner's daily pages against a LOCAL seeded database:
 * tick, undo, log a reply, answer it. Reads the database to confirm each one.
 *   QA_BASE=http://localhost:3105 node scripts/qa/run.cjs workday-qa --session=<token>
 */
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { launchChrome, open, setViewport, sleep } from "./cdp";

const BASE = process.env.QA_BASE ?? "http://localhost:3000";
const session = process.argv.find((a) => a.startsWith("--session="))?.slice(10) ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("local database only");
const prisma = new PrismaClient();
let failed = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
};

async function main() {
  const { cdp, close } = await launchChrome({ port: 9352, profileDir: path.join("scripts", "qa", ".shots", ".chrome-profile-workday") });
  const run = async <T,>(expression: string): Promise<T> => ((await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T } }).result.value;
  const click = async (text: string) => {
    const ok = await run<boolean>(`(() => { const b = [...document.querySelectorAll("button,a")].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && x.offsetParent); if (!b) return false; b.click(); return true; })()`);
    await sleep(1800);
    return ok;
  };
  const text = () => run<string>("document.body.innerText");
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCookie", { name: "threadline_session", value: session, url: BASE, httpOnly: true, path: "/" });
    await setViewport(cdp, 1440, 1000);
    const ticks = () => prisma.outreachEvent.count({ where: { step: "ig_opener", undoneAt: null } });

    await open(cdp, `${BASE}/admin/sales/instagram`, 1500);
    const before = await ticks();
    const first = await run<string>(`document.querySelector('section[aria-label="Selected person"] h2').textContent`);
    check("Sent is pressed", await click("Sent"));
    await sleep(1500);
    check("one more counted", (await ticks()) === before + 1);
    const second = await run<string>(`document.querySelector('section[aria-label="Selected person"] h2').textContent`);
    check("moves to the next person", first !== second, `${first} to ${second}`);
    check("Undo in the message", await click("Undo"));
    check("the count is back", (await ticks()) === before);

    await open(cdp, `${BASE}/admin/inbox?log=1`, 1800);
    const picked = await run<boolean>(`(() => { const b = [...document.querySelectorAll('section[aria-label="Log a reply"] li button')].find((x) => /demo_firm_2/.test(x.textContent)); if (!b) return false; b.click(); return true; })()`);
    await sleep(500);
    check("someone can be picked", picked);
    check("Yes is pressed", await click("Yes"));
    check("they are in the inbox", (await prisma.inquiry.count({ where: { answeredAt: null, company: "Castellano CPA" } })) >= 1);
    check("it says what happened", /in your inbox with a reply ready/.test(await text()));

    const waiting = await prisma.inquiry.count({ where: { prospectId: { not: null }, answeredAt: null } });
    await open(cdp, `${BASE}/admin/inbox`, 1500);
    check("Answered is pressed", await click("Answered"));
    check("one fewer waiting", (await prisma.inquiry.count({ where: { prospectId: { not: null }, answeredAt: null } })) === waiting - 1);
    check("Undo brings them back", (await click("Undo")) && (await prisma.inquiry.count({ where: { prospectId: { not: null }, answeredAt: null } })) === waiting);

    await open(cdp, `${BASE}/admin/prospects/instagram`, 1200);
    check("the old Instagram link still works", (await run<string>("location.pathname")) === "/admin/sales/instagram");
    await open(cdp, `${BASE}/admin?time=15`, 1200);
    check("15 minutes hides long jobs", !/Record 8/.test(await text()));
  } finally {
    close();
    await prisma.$disconnect();
  }
  console.log(failed ? `${failed} failed` : "all passed");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
