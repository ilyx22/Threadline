/**
 * Ticks people off one after another against a LOCAL database and fails if a
 * button stays off after its save (see the nudge in components/forms/action-form.tsx).
 *   node scripts/qa/run.cjs tick-stress --session=<token>
 */
import { launchChrome, open, setViewport, sleep } from "./cdp";
const BASE = process.env.QA_BASE ?? "http://localhost:3105"; const session = process.argv.find((a) => a.startsWith("--session="))!.slice(10);
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) throw new Error("local database only");
let stuck = 0;
async function main() {
  const { cdp, close } = await launchChrome({ port: 9355, profileDir: "scripts/qa/.shots/.tick" });
  const run = async (e: string) => ((await cdp.send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })) as { result: { value: unknown } }).result.value;
  await cdp.send("Page.enable"); await cdp.send("Runtime.enable"); await cdp.send("Network.enable");
  await cdp.send("Network.setCookie", { name: "threadline_session", value: session, url: BASE, httpOnly: true, path: "/" });
  await setViewport(cdp, 1440, 1100);
  for (let i = 0; i < 12; i++) {
    await open(cdp, `${BASE}/admin/sales/dream-100`, 1500);
    const name = `document.querySelector('section[aria-label="Selected person"] h2')?.textContent`;
    const a = await run(name);
    await run(`[...document.querySelectorAll('section[aria-label="Selected person"] button')].find((x)=>x.textContent===("Loom sent"))?.click()`);
    await sleep(1800);
    const off = await run(`[...document.querySelectorAll('section[aria-label="Selected person"] button')].some((x)=>x.disabled)`);
    if (off || a === (await run(name))) stuck++;
    console.log(a, "->", await run(name), off ? "STUCK" : "ok");
  }
  close();
  console.log(stuck ? `${stuck} stuck` : "none stuck");
  process.exit(stuck ? 1 : 0);
}
void main();
