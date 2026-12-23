/**
 * Browser check of "They said yes" on a LOCAL seeded database: fill the form in,
 * confirm, land on the first week, tick a step.
 *   QA_BASE=http://localhost:3105 node scripts/qa/run.cjs won-qa --session=<token>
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
  const app = await prisma.application.findFirst({ where: { orgId: null, status: "call_booked" } });
  if (!app) throw new Error("no application with a booked call to win");
  const { cdp, close } = await launchChrome({ port: 9353, profileDir: path.join("scripts", "qa", ".shots", ".chrome-profile-won") });
  const run = async <T,>(expression: string): Promise<T> => ((await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T } }).result.value;
  const click = async (text: string) => {
    const ok = await run<boolean>(`(() => { const b = [...document.querySelectorAll("button,a")].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && x.offsetParent); if (!b) return false; b.click(); return true; })()`);
    await sleep(700);
    return ok;
  };
  const fill = (id: string, value: string) =>
    run(`(() => { const e = document.getElementById(${JSON.stringify(id)}); const p = e.tagName === "SELECT" ? HTMLSelectElement : e.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype, "value").set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCookie", { name: "threadline_session", value: session, url: BASE, httpOnly: true, path: "/" });
    await setViewport(cdp, 1440, 1000);
    const orgs = await prisma.organization.count();
    const emails = await prisma.job.count({ where: { type: "email.send" } });
    await open(cdp, `${BASE}/admin/leads/won?application=${app.id}`, 1500);
    await click("Won");
    check("asks before doing anything", (await run<string>("document.body.innerText")).includes("Make them a client?") && (await prisma.organization.count()) === orgs);
    await click("Yes, set them up");
    await sleep(1500);
    check("refuses an empty form", (await prisma.organization.count()) === orgs);
    await fill("payment", "monthly");
    await fill("timeZone", "America/Chicago");
    await fill("setupCall", `${day(2)}T13:00`);
    await fill("session", `${day(6)}T14:00`);
    await fill("kitAddress", "12 Main St, Austin, TX 78701");
    await fill("firstWin", "Two calls with the right kind of buyer");
    await sleep(300);
    await click("Won");
    await click("Yes, set them up");
    for (let i = 0; i < 20 && !(await run<string>("location.pathname")).endsWith("/week-one"); i++) await sleep(500);
    await sleep(1200);
    const url = await run<string>("location.pathname");
    check("lands on the first week", url.endsWith("/week-one"), url);
    check("one client made, no email", (await prisma.organization.count()) === orgs + 1 && (await prisma.job.count({ where: { type: "email.send" } })) === emails);
    await run(`document.querySelector('button[role="checkbox"][aria-label="Order their filming kit"]').click()`);
    await sleep(1800);
    const won = await prisma.application.findUniqueOrThrow({ where: { id: app.id } });
    check("a tick is saved", (await prisma.task.count({ where: { orgId: won.orgId!, entityId: "kit", status: "done" } })) === 1);
    await open(cdp, `${BASE}/admin/leads/won?application=${app.id}`, 1500);
    check("going back opens the same week", (await run<string>("location.pathname")).endsWith("/week-one"));
    console.log(url);
  } finally {
    await close();
    await prisma.$disconnect();
  }
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
