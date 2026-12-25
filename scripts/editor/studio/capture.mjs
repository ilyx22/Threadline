// Draws the scenes with this computer's own Chrome, one picture per frame. node capture.mjs JOB.json (written by studio.py)
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const job = JSON.parse(readFileSync(process.argv[2], 'utf8')), here = new URL('.', import.meta.url), prof = mkdtempSync(join(tmpdir(), 'studio-'));
const exe = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`, '/usr/bin/google-chrome'].find(p => p && existsSync(p));
if (!exe) { console.error('Chrome is needed to draw the scenes, and was not found'); process.exit(1); }
const chrome = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--allow-file-access-from-files', '--force-color-profile=srgb', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-extensions', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let code = 0;
try {
  const address = await new Promise((ok, no) => {
    let b = ''; chrome.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    chrome.on('exit', () => no(Error('Chrome closed early'))); setTimeout(() => no(Error('Chrome did not start')), 30000);
  });
  const s = new WebSocket(address); await new Promise((ok, no) => { s.onopen = ok; s.onerror = no; });
  let id = 0; const wait = new Map();
  s.onmessage = m => { const d = JSON.parse(m.data), w = wait.get(d.id); if (w) { wait.delete(d.id); d.error ? w[1](Error(d.error.message)) : w[0](d.result); } };
  s.onclose = () => { for (const w of wait.values()) w[1](Error('Chrome closed early')); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { wait.set(++id, [ok, no]); s.send(JSON.stringify({ id, method, params, sessionId })); });
  const run = async (sid, expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sid);
    if (r.exceptionDetails) throw Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text).replace(/\n\s+at .*/g, '').replace(/^Error: /, ''));
    return r.result.value;
  };
  const icons = readFileSync(new URL('assets/icons.json', here), 'utf8');
  let next = 0, first = true;
  const worker = async () => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: job.scale || 1, mobile: false }, sessionId);
    await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
    await send('Page.navigate', { url: new URL('page.html', here).href }, sessionId);
    for (let i = 0; i < 100 && !(await run(sessionId, 'typeof window.setup==="function"&&document.readyState==="complete"').catch(() => false)); i++) await new Promise(r => setTimeout(r, 100));
    const { x, y, w, h } = job.plan.card;
    await run(sessionId, `Object.assign(document.getElementById('card').style,{left:'${x}px',top:'${y}px',width:'${w}px',height:'${h}px'});0`);
    const cues = await run(sessionId, `setup(${JSON.stringify(job.plan)},${icons})`);
    if (first) { first = false; writeFileSync(join(job.out, 'cues.json'), JSON.stringify(cues)); }
    while (next < job.frames.length) {
      const i = next++; await run(sessionId, `seek(${job.frames[i]})`);
      const shot = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, sessionId);
      writeFileSync(join(job.out, `${String(i + 1).padStart(5, '0')}.png`), Buffer.from(shot.data, 'base64'));
    }
  };
  const res = await Promise.allSettled(Array.from({ length: Math.min(job.pages || 4, Math.max(1, job.frames.length)) }, worker)), bad = res.find(r => r.status === 'rejected');
  if (bad) throw bad.reason;
} catch (e) { console.error(e.message); code = 1; } finally {
  chrome.kill(); await new Promise(r => setTimeout(r, 400));
  try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Windows may still hold a file; it's in the temp folder */ }
}
process.exit(code);
