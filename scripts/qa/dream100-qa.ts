/**
 * Browser check of a Dream 100 page against a LOCAL database: the owner's draft,
 * going live, a visitor opening it, and the owner being told.
 *   QA_BASE=http://127.0.0.1:3105 node scripts/qa/run.cjs dream100-qa --session=<token> --token=<page token>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { launchChrome, open, setViewport, sleep } from "./cdp";

const BASE = process.env.QA_BASE ?? "http://127.0.0.1:3000";
const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("local database only");
const prisma = new PrismaClient();
const SHOTS = path.join("scripts", "qa", ".shots", "dream100");
mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (name: string, ok: boolean, extra = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
};

async function main() {
  const token = arg("token");
  const url = `${BASE}/p/${token}`;
  const { cdp, close } = await launchChrome({ port: 9353, profileDir: path.join(SHOTS, ".profile") });
  const run = async <T,>(expression: string): Promise<T> => ((await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T } }).result.value;
  const shot = async (name: string, full = false) => {
    const h = full ? await run<number>("document.documentElement.scrollHeight") : 0;
    const w = await run<number>("innerWidth");
    const r = await cdp.send<{ data: string }>("Page.captureScreenshot", full ? { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } } : { format: "png" });
    writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(r.data, "base64"));
  };
  const click = async (text: string) => {
    const ok = await run<boolean>(`(() => { const b = [...document.querySelectorAll("button,a")].find((x) => x.textContent.trim() === ${JSON.stringify(text)} && x.offsetParent); if (!b) return false; b.click(); return true; })()`);
    await sleep(1800);
    return ok;
  };
  const signIn = () => cdp.send("Network.setCookie", { name: "threadline_session", value: arg("session"), url: BASE, httpOnly: true, path: "/" });
  const signOut = async () => void (await cdp.send("Network.clearBrowserCookies"));
  const page = () => prisma.prospectPage.findUniqueOrThrow({ where: { token } });
  const errors: string[] = [];
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Network.enable");
    cdp.on("Log.entryAdded", /* https upgrades fail on a local http server */ (p) => { const e = p.entry as { level: string; text: string; url?: string }; if (e.level === "error" && !/loom|404|https:\/\/(127|localhost)/.test(`${e.url}${e.text}`)) errors.push(`${e.text} ${e.url}`); });
    cdp.on("Runtime.exceptionThrown", (p) => errors.push(JSON.stringify(p).slice(0, 200)));
    await prisma.prospectPage.update({ where: { token }, data: { publishedAt: null, opens: 0, firstOpenedAt: null, lastOpenedAt: null, playedAt: null } });
    const prospectId = (await page()).prospectId;
    await prisma.prospect.update({ where: { id: prospectId }, data: { outreachStep: null, outreachCount: 0, firstTouchAt: null, state: "qualified_a", nextActionDueAt: null } });
    await prisma.outreachEvent.deleteMany({ where: { prospectId } });

    await setViewport(cdp, 390, 844);
    await open(cdp, url, 1200);
    check("a stranger can't open a draft", /not found|404|doesn/i.test(await run<string>("document.body.innerText")));
    await signIn();
    await setViewport(cdp, 1440, 1100);
    await open(cdp, `${BASE}/admin/sales/dream-100?who=${prospectId}`, 1800);
    check("the tab shows their page", /Draft, only you can see it/.test(await run<string>("document.body.innerText")));
    await shot("tab-draft", true);
    check("it goes live", await click("Put it live"));
    await sleep(2500);
    const msg = await run<string>("[...document.querySelectorAll('p')].find((x) => /^Was looking through/.test(x.textContent))?.innerText ?? ''");
    check("the message has the real link", msg.includes(`/p/${token}`), JSON.stringify(msg.slice(-70)));
    await open(cdp, url, 4500);
    check("my own visit isn't counted", (await page()).opens === 0);

    await signOut();
    await setViewport(cdp, 390, 844);
    await open(cdp, url, 800);
    await shot("page-phone", true);
    check("no sideways scroll on a phone", await run<boolean>("document.documentElement.scrollWidth <= innerWidth"));
    check("a quick glance isn't counted", (await page()).opens === 0);
    await sleep(3800);
    check("a real visit is", (await page()).opens === 1);
    await open(cdp, url, 4200);
    check("a refresh in the same tab isn't counted twice", (await page()).opens === 1);
    await run("document.querySelector('button').click()");
    await sleep(2500);
    check("play is recorded", (await page()).playedAt !== null);
    check("the player loads", await run<boolean>("!!document.querySelector('iframe[src^=\"https://www.loom.com/embed/\"]')"));
    await shot("page-playing");
    await setViewport(cdp, 1280, 900);
    await open(cdp, url, 800);
    await shot("page-desktop");
    check("hidden from search", /noindex/.test(await run<string>("document.querySelector('meta[name=robots]')?.content ?? ''")));

    await signIn();
    await prisma.prospect.update({ where: { id: prospectId }, data: { outreachStep: "loom_followup", state: "contacted", firstTouchAt: new Date(Date.now() - 864e5), nextActionDueAt: new Date(Date.now() + 2 * 864e5) } });
    await setViewport(cdp, 1440, 1100);
    await open(cdp, `${BASE}/admin`, 1800);
    check("Today says they opened it", /opened their page/.test(await run<string>("document.body.innerText")));
    await shot("today");
    await open(cdp, `${BASE}/admin/sales/dream-100?who=${prospectId}`, 1800);
    const t = await run<string>("document.body.innerText");
    check("the right message is ready", /Saw you checked out your package, Adi/.test(t));
    check("the tab says it was opened", /Opened .*Played the video/.test(t));
    await shot("tab-opened", true);
    await setViewport(cdp, 390, 844);
    await open(cdp, `${BASE}/admin/sales/dream-100?who=${prospectId}`, 1800);
    check("the tab fits a phone", await run<boolean>("document.documentElement.scrollWidth <= innerWidth"));
    await shot("tab-phone", true);
    check("no errors in the browser", errors.length === 0, errors.slice(0, 3).join(" | "));
  } finally {
    close();
    await prisma.$disconnect();
  }
  console.log(failed ? `${failed} failed` : "all passed");
  process.exitCode = failed ? 1 : 0;
}
void main();
