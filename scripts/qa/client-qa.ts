/**
 * Browser check of the client's own pages on a LOCAL seeded database: say yes to
 * a video, ask for a change on the next, list accounts, on a phone-sized screen.
 *   QA_BASE=http://localhost:3105 node scripts/qa/run.cjs client-qa --session=<token> --org=<slug> --week-session=<token> --week-org=<slug>
 */
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { launchChrome, open, setViewport, sleep } from "./cdp";

const BASE = process.env.QA_BASE ?? "http://localhost:3000";
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("local database only");
const prisma = new PrismaClient();
let failed = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
};

async function main() {
  const { cdp, close } = await launchChrome({ port: 9354, profileDir: path.join("scripts", "qa", ".shots", ".chrome-profile-client") });
  const run = async <T,>(expression: string): Promise<T> => ((await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T } }).result.value;
  const click = async (text: string) => {
    const ok = await run<boolean>(`(() => { const b = [...document.querySelectorAll("button,a,label")].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && x.offsetParent); if (!b) return false; b.click(); return true; })()`);
    await sleep(2200);
    return ok;
  };
  const text = () => run<string>("document.body.innerText");
  const as = (token: string) => cdp.send("Network.setCookie", { name: "threadline_session", value: token, url: BASE, httpOnly: true, path: "/" });
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await setViewport(cdp, 390, 844);
    await as(arg("session"));
    const org = await prisma.organization.findUniqueOrThrow({ where: { slug: arg("org") } });
    const stage = async (title: string) => (await prisma.contentItem.findFirstOrThrow({ where: { orgId: org.id, title } })).stage;
    const title = () => run<string>("document.querySelector('main section h2').textContent");

    await open(cdp, `${BASE}/app/${org.slug}/watch`, 1500);
    const first = await title();
    check("yes is pressed", await click("Yes, post it"));
    check("the first video is approved", (await stage(first)) === "approved", first);
    const second = await title();
    check("the next video shows by itself", second !== first, second);
    await click("Change something");
    await click("It doesn't sound like me");
    check("the second goes back with the reason", (await stage(second)) === "changes_requested" && (await prisma.comment.count({ where: { orgId: org.id, body: "It doesn't sound like me" } })) > 0);
    for (const p of ["", "/watch", "/film", "/film/scripts", "/results"]) {
      await open(cdp, `${BASE}/app/${org.slug}${p}`, 900);
      check(`no sideways scroll on ${p || "/"}`, await run<boolean>("document.documentElement.scrollWidth <= window.innerWidth"));
    }
    await open(cdp, `${BASE}/app/${org.slug}/production`, 900);
    check("an older page still opens by its address", (await text()).includes("Production"));

    await as(arg("week-session"));
    const week = await prisma.organization.findUniqueOrThrow({ where: { slug: arg("week-org") } });
    await open(cdp, `${BASE}/app/${week.slug}`, 1500);
    check("a new client lands on their steps, not a form", (await run<string>("location.pathname")) === `/app/${week.slug}` && /steps? left/.test(await text()));
    for (let i = 0; i < 5; i++) await run(`document.querySelectorAll("fieldset")[${i}].querySelectorAll("label")[${i ? 1 : 0}].click()`);
    await sleep(300);
    await click("Save");
    const w = await prisma.weekOne.findUniqueOrThrow({ where: { orgId: week.id } });
    check("accounts are saved", (w.accounts ?? "").split("\n").length === 5 && (w.accounts ?? "").startsWith("LinkedIn: yes"), w.accounts?.split("\n")[0]);
    check("one step left", (await text()).includes("One step left."));
    await open(cdp, `${BASE}/app/${org.slug}`, 900);
    check("one client can't open another's pages", !(await text()).includes("People have watched you"));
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
