"""Watch edits in the browser and leave notes at the exact second (24 Dec 2026). Free, and nothing leaves this computer.

  python -I scripts/editor/review.py runs/shoot-2027-01-05        (one edit, or a folder holding many)

Pause where something is wrong, press a quick note or type your own, then "Send notes". They land in the edit's folder as
review/notes-v2.json, and NOTES_TO_FIX.md lists them with the line and graphic each one is about, ready for Claude to work through.
"Approve" copies that exact version into approved/ and records it. A new render needs a new approval.
"""
import argparse, json, re, shutil, sys, threading, time, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

HERE = Path(__file__).resolve().parent


def edits(root):
    found = sorted({p.parent.parent for p in root.rglob("review/versions.json")})
    return {"_" if p == root else str(p.relative_to(root)).replace("\\", "/"): p for p in found}


def read(p, default):
    return json.loads(p.read_text(encoding="utf8")) if p.exists() else default


def info(name, work):
    vs = read(work / "review/versions.json", [])
    return {"name": work.name if name == "_" else name, "id": name, "style": read(work / "brand.json", {}).get("style"),
            "approved": read(work / "review/approved.json", None),
            "versions": [{**{k: v[k] for k in ("v", "made", "lines")}, "notes": read(work / f"review/notes-v{v['v']}.json", [])} for v in vs]}


def save_notes(work, v, notes):
    ver = next(x for x in read(work / "review/versions.json", []) if x["v"] == v)
    clean = []
    for n in notes[:200]:
        t, text = float(n["t"]), str(n["text"]).strip()[:600]
        if not text or not 0 <= t < 36000:
            continue
        line = next((x for x in ver["lines"] if x["a"] <= t < x["b"]), None)
        g = next((x for x in ver["graphics"] if x["a"] <= t < x["b"]), None)
        clean.append({"t": round(t, 2), "text": text, "line": line and line["line"], "graphic": g and g["n"], "done": bool(n.get("done"))})
    clean.sort(key=lambda n: n["t"])
    (work / f"review/notes-v{v}.json").write_text(json.dumps(clean, indent=1, ensure_ascii=False), encoding="utf8")
    L = [f"# Notes on version {v}", ""]
    for n in clean:
        where = ", ".join(x for x in [n["line"], f"graphic {n['graphic']}" if n["graphic"] else None] if x)
        L.append(f"- [{'x' if n['done'] else ' '}] **{int(n['t'] // 60)}:{n['t'] % 60:04.1f}** ({where}) {n['text']}")
    (work / "NOTES_TO_FIX.md").write_text("\n".join(L) + "\n", encoding="utf8")
    return clean


def approve(root, name, work, v):
    vs = read(work / "review/versions.json", [])
    ver = next(x for x in vs if x["v"] == v)
    if ver is not vs[-1]:
        raise ValueError("there's a newer version, approve that one")
    if any(not n["done"] for n in read(work / f"review/notes-v{v}.json", [])):
        raise ValueError("there are open notes on this version")
    out = root / "approved"; out.mkdir(exist_ok=True)
    dst = out / f"{(work.name if name == '_' else name).replace('/', '-')}-v{v}.mp4"
    shutil.copy(work / f"review/v{v}.mp4", dst)
    rec = {"v": v, "sha": ver["sha"], "at": time.strftime("%Y-%m-%d %H:%M"), "file": str(dst)}
    (work / "review/approved.json").write_text(json.dumps(rec), encoding="utf8")
    return rec


PAGE = """<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Review</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui;background:#f5f3ef;color:#1c1b19}header{padding:14px 20px;border-bottom:1px solid #ddd8cf;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
select,button,textarea{font:inherit;border:1px solid #c9c3b8;border-radius:8px;background:#fff;padding:8px 12px;color:inherit}button{cursor:pointer}button:hover{border-color:#1c1b19}
:focus-visible{outline:3px solid #2f6fdb;outline-offset:1px}.go{background:#1c1b19;color:#fff;border-color:#1c1b19}main{display:grid;grid-template-columns:minmax(260px,420px) minmax(0,1fr);gap:28px;padding:20px;max-width:1150px}
video{width:100%;max-height:78vh;background:#000;border-radius:10px}#bar{position:relative;height:16px;margin:8px 0;background:#e4dfd5;border-radius:8px}#bar i{position:absolute;top:0;width:6px;height:16px;background:#c0392b;border-radius:3px}
.t{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 12px}.t button{padding:5px 10px;font-size:14px}h2{font-size:15px;margin:14px 0 2px}textarea{width:100%;min-height:64px}
li{display:flex;gap:10px;align-items:start;padding:8px 0;border-bottom:1px solid #e4dfd5}ul{list-style:none;padding:0;margin:8px 0}li span{flex:1;overflow-wrap:anywhere}li button{padding:3px 9px;font-size:14px}.done span{text-decoration:line-through;opacity:.6}
#status{white-space:pre-wrap;font-size:14px;margin:0 20px;padding:12px 14px;background:#fff;border-radius:10px;max-width:1110px}#msg{min-height:24px;font-weight:600}@media(max-width:760px){main{grid-template-columns:minmax(0,1fr)}video{max-height:56vh}}
</style><header><label>Edit <select id=e></select></label><label>Version <select id=v></select></label><span id=ap></span></header><div id=status hidden></div>
<main><div><video id=vid controls playsinline></video><div id=bar></div><div class=t><button data-j=-1>Back 1s</button><button data-j=-0.0333>Back a frame</button><button data-j=0.0333>On a frame</button><button data-j=1>On 1s</button></div><p id=say></p></div>
<div><div id=quick></div><h2><label for=txt>Your own note at <b id=now>0:00.0</b></label></h2><textarea id=txt></textarea><p><button id=add>Add note</button></p><h2>Notes</h2><ul id=list></ul>
<p><button class=go id=send>Send notes</button> <button id=ok>Approve this version</button></p><p id=msg role=status></p></div></main><script>
const $=i=>document.getElementById(i),f=t=>Math.floor(t/60)+':'+(t%60).toFixed(1).padStart(4,'0');let D,E,V,N=[],dirty=false;
const api=(p,b)=>fetch(p,b?{method:'POST',headers:{'content-type':'application/json','x-review':'1'},body:JSON.stringify(b)}:{}).then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error);return j});
function el(t,x){const n=document.createElement(t);if(x!=null)n.textContent=x;return n}
function pick(){E=D.edits.find(x=>x.id==$('e').value);$('v').replaceChildren(...E.versions.slice().reverse().map(v=>{const o=el('option','v'+v.v+' ('+v.made+')');o.value=v.v;return o}));ver()}
function ver(){V=E.versions.find(x=>x.v==$('v').value);N=V.notes.map(n=>({...n}));dirty=false;$('vid').src='/video/'+encodeURIComponent(E.id)+'/'+V.v;$('ap').textContent=E.approved&&E.approved.v==V.v?'Approved '+E.approved.at:'';draw()}
function draw(){$('list').replaceChildren(...N.map((n,i)=>{const l=el('li');if(n.done)l.className='done';const a=el('button',f(n.t));a.onclick=()=>{$('vid').currentTime=n.t;$('vid').pause()};const d=el('button',n.done?'Reopen':'Done');d.onclick=()=>{n.done=!n.done;dirty=true;draw()};const x=el('button','Remove');x.onclick=()=>{N.splice(i,1);dirty=true;draw()};l.append(a,el('span',n.text),d,x);return l}));if(!N.length)$('list').append(el('li','None yet. Pause where something is wrong.'));marks()}
function marks(){const d=$('vid').duration||1;$('bar').replaceChildren(...N.filter(n=>!n.done).map(n=>{const i=el('i');i.style.left=Math.min(99,n.t/d*100)+'%';return i}))}
function add(x){x=x.trim();if(!x)return;$('vid').pause();N.push({t:$('vid').currentTime,text:x});N.sort((a,b)=>a.t-b.t);dirty=true;draw()}
$('vid').ontimeupdate=()=>{const t=$('vid').currentTime;$('now').textContent=f(t);const l=V.lines.find(x=>t>=x.a&&t<x.b);$('say').textContent=l?l.line+': '+l.text:''};$('vid').onloadedmetadata=marks;
document.querySelectorAll('[data-j]').forEach(b=>b.onclick=()=>{$('vid').pause();$('vid').currentTime+=+b.dataset.j});$('bar').onclick=e=>{const r=$('bar').getBoundingClientRect();$('vid').currentTime=(e.clientX-r.left)/r.width*$('vid').duration};
$('add').onclick=()=>{add($('txt').value);$('txt').value=''};const say=m=>$('msg').textContent=m;
async function send(){V.notes=await api('/notes',{id:E.id,v:V.v,notes:N});N=V.notes.map(n=>({...n}));dirty=false;draw()}
$('send').onclick=()=>send().then(()=>say(N.length+' note'+(N.length==1?'':'s')+' saved. Tell Claude: "fix the notes on '+E.name+'".')).catch(e=>say(e.message));
$('ok').onclick=async()=>{try{if($('txt').value.trim())throw Error('Add or clear the note you were typing first.');if(dirty)await send();E.approved=await api('/approve',{id:E.id,v:V.v});$('ap').textContent='Approved '+E.approved.at;say('Approved. A copy is in the approved folder.')}catch(e){say('Not approved: '+e.message)}};
function guard(fn,s,get){return()=>{if(dirty&&!confirm('You have notes that are not saved. Leave them?')){s.value=get();return}fn()}}
$('e').onchange=guard(pick,$('e'),()=>E.id);$('v').onchange=guard(ver,$('v'),()=>V.v);onbeforeunload=e=>{if(dirty)e.preventDefault()};
api('/data').then(d=>{D=d;$('e').replaceChildren(...d.edits.map(x=>{const o=el('option',x.name+(x.style?' ('+x.style+')':''));o.value=x.id;return o}));for(const k in d.quick){$('quick').append(el('h2',k));const t=el('div');t.className='t';d.quick[k].forEach(q=>{const b=el('button',q);b.onclick=()=>add(q+($('txt').value.trim()?': '+$('txt').value.trim():''))||($('txt').value='');t.append(b)});$('quick').append(t)}pick();st()});
function st(){api('/status').then(s=>{$('status').hidden=!s.text;$('status').textContent=s.text}).catch(()=>{})}setInterval(st,15000);
</script></html>"""


class Local(BaseHTTPRequestHandler):
    """A small page server for this computer only. plan.py uses it too."""
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def out(self, body, kind="application/json", code=200):
        body = body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body)).encode()
        self.send_response(code); self.send_header("Content-Type", kind + ("; charset=utf-8" if "image" not in kind else "")); self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(body)

    def ok_host(self):  # only this computer's own page may talk to it
        port = self.server.server_address[1]
        if self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return True
        self.out({"error": "not allowed"}, code=403); return False

    def body(self, limit=500_000):
        """The posted JSON, or None after answering with an error."""
        n = int(self.headers.get("Content-Length") or 0)
        if n > limit:
            self.close_connection = True; self.out({"error": "that's too big"}, code=413); return None
        raw = self.rfile.read(n)
        if not self.ok_host():
            return None
        if self.headers.get("X-Review") != "1":
            self.out({"error": "not allowed"}, code=403); return None
        try:
            return json.loads(raw)
        except ValueError:
            self.out({"error": "that didn't arrive properly"}, code=400); return None

    def send_media(self, f, kind):
        size = f.stat().st_size; a, b = 0, size - 1
        r = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")  # needed for jumping around
        if r:
            a, b = int(r.group(1)), min(int(r.group(2) or b), b)
            if a > b:
                self.send_response(416); self.send_header("Content-Range", f"bytes */{size}"); self.send_header("Content-Length", "0"); self.end_headers(); return
        self.send_response(206 if r else 200); self.send_header("Content-Type", kind); self.send_header("Accept-Ranges", "bytes"); self.send_header("Content-Length", str(b - a + 1))
        if r:
            self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        self.end_headers()
        try:
            with f.open("rb") as fh:
                fh.seek(a); left = b - a + 1
                while left > 0 and (chunk := fh.read(min(1 << 20, left))):
                    self.wfile.write(chunk); left -= len(chunk)
        except (ConnectionError, TimeoutError):
            self.close_connection = True


def handler(root):
    class H(Local):
        def do_GET(self):
            if not self.ok_host():
                return
            path = urlparse(self.path).path
            if path == "/":
                return self.out(PAGE, "text/html")
            if path == "/data":
                return self.out({"edits": [info(k, w) for k, w in edits(root).items()], "quick": read(HERE / "feedback.json", {})})
            if path == "/status":
                f = root / "STATUS.md"
                return self.out({"text": f.read_text(encoding="utf8") if f.exists() else ""})
            m = re.fullmatch(r"/video/([^/]+)/(\d+)", path)
            work = m and edits(root).get(unquote(m.group(1)))
            f = work and work / f"review/v{int(m.group(2))}.mp4"
            if not f or not f.exists():
                return self.out({"error": "not found"}, code=404)
            self.send_media(f, "video/mp4")

        def do_POST(self):
            d = self.body()
            if d is None:
                return
            try:
                work = edits(root)[d["id"]]
                if self.path == "/notes":
                    return self.out(save_notes(work, int(d["v"]), d["notes"]))
                if self.path == "/approve":
                    return self.out(approve(root, d["id"], work, int(d["v"])))
                self.out({"error": "not found"}, code=404)
            except (ValueError, KeyError, StopIteration, TypeError) as e:
                self.out({"error": str(e) or "that didn't work"}, code=400)
    return H


def serve(folder, port):
    root = Path(folder).resolve()
    if not edits(root):
        sys.exit(f"no finished edits in {root} yet (run edit.py without --preview first)")
    return ThreadingHTTPServer(("127.0.0.1", port), handler(root))


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("folder"); ap.add_argument("--port", type=int, default=8765); ap.add_argument("--no-open", action="store_true")
    a = ap.parse_args(); s = serve(a.folder, a.port); url = f"http://127.0.0.1:{a.port}/"
    print(f"Review page: {url}  (Ctrl+C to stop)")
    if not a.no_open:
        threading.Timer(0.5, webbrowser.open, [url]).start()
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
