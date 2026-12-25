"""Plan a video line by line before anything is made (25 Dec 2026). Free, and nothing leaves this computer.

  python -I scripts/editor/edit.py SCRIPT.md TAKE.mp4 --out runs/edits/NAME --plan-only     first, so the lines exist
  python -I scripts/editor/plan.py runs/edits/NAME

For each line: hear it, pick a scene, say what should happen, paste a screenshot to copy. It saves as you go. "Send plan" writes
BRIEF.md, which Claude turns into graphics.json. Fifteen minutes here is what makes the edit good: the tools can draw anything,
but not decide what helps the viewer.
"""
import argparse, base64, json, re, sys, threading, time, webbrowser
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from review import Local, read  # noqa: E402
from studio import SCENES  # noqa: E402

IMG = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}

def thinking(work):
    """What the director wrote for each line, and what the blind viewer made of it."""
    seen, out = {}, {}
    for r in read(work / "blind.json", {}).get("rows", []):
        seen.setdefault(r["line"], []).append(f"Blind viewer ({r['score']}/3): {r['thought']}")
    for b in read(work / "storyboard.json", {}).get("beats", []):
        s = b.get("show"); out.setdefault(b["line"], []).append("Speaker full screen. " + b.get("means", "") if s == "speaker" else f"{s.get('type') or 'Same board'}: {b.get('why', '')}")
    return {k: out.get(k, []) + seen.get(k, []) for k in {*out, *seen}}


PAGE = """<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Plan</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui;background:#f5f3ef;color:#1c1b19}header{position:sticky;top:0;z-index:2;background:#f5f3ef;padding:12px 20px;border-bottom:1px solid #ddd8cf;display:flex;gap:14px;align-items:center;flex-wrap:wrap}header b{font-size:19px}#st{color:#5d5a53;flex:1}
button,select,textarea,input{font:inherit;color:inherit;border:1px solid #c9c3b8;border-radius:8px;background:#fff;padding:8px 12px}button{cursor:pointer}button:hover{border-color:#1c1b19}:focus-visible{outline:3px solid #2f6fdb;outline-offset:1px}.go{background:#1c1b19;color:#fff;border-color:#1c1b19}
main{max-width:1180px;margin:auto;padding:20px}.r{display:grid;grid-template-columns:minmax(0,1.1fr) 150px minmax(0,1.4fr) 190px;gap:16px;background:#fff;border:1px solid #ddd8cf;border-radius:12px;padding:14px;margin-bottom:12px}.r p{margin:6px 0 0;font-size:17px;font-weight:600}.m{font-size:14px;color:#5d5a53;display:flex;gap:10px;align-items:center}.m button{padding:3px 10px;font-size:14px}
.th{font-size:14px;line-height:1.4;margin-top:8px;padding-left:10px;border-left:3px solid #c9c3b8;color:#45423c}textarea{width:100%;height:100%;min-height:110px;resize:vertical}.pick{padding:0;overflow:hidden;width:100%;aspect-ratio:9/12;background:#eeebe4;font-size:14px;display:grid;place-items:center}.pick img{width:100%;height:100%;object-fit:cover;object-position:top}.cap{font-size:14px;text-align:center;margin-top:4px}
.ref{border:2px dashed #c9c3b8;border-radius:8px;min-height:110px;display:grid;place-items:center;font-size:14px;text-align:center;color:#5d5a53;padding:8px;cursor:pointer;gap:6px}.ref img{max-width:100%;max-height:150px;border-radius:6px}.ref.on{border-color:#2f6fdb}
dialog{border:0;border-radius:14px;padding:18px;width:min(1000px,94vw);max-height:88vh;color:inherit}dialog::backdrop{background:rgba(0,0,0,.5)}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px}.g button{padding:0 0 8px;text-align:left;overflow:hidden}.g img{width:100%;display:block;aspect-ratio:9/11;object-fit:cover;object-position:top}.g b,.g span{display:block;padding:6px 10px 0}.g span{font-size:13px;line-height:1.3;color:#5d5a53}
@media(max-width:820px){.r{grid-template-columns:minmax(0,1fr) 110px}.r>div:nth-child(3){grid-column:1/-1}.r>div:nth-child(4){grid-column:1/-1}}</style>
<header><b id=name></b><label>Style <select id=style></select></label><span id=st role=status></span><button class=go id=send>Send plan</button></header>
<main id=rows></main><dialog id=dlg><p><button id=close>Close</button> <button id=none>No picture, just the speaker</button></p><div class=g id=grid></div></dialog><audio id=au preload=none></audio><input type=file id=file accept="image/png,image/jpeg,image/webp" hidden><script>
const $=i=>document.getElementById(i);let D,B,cur,tm;const el=(t,c,x)=>{const n=document.createElement(t);if(c)n.className=c;if(x!=null)n.textContent=x;return n};
const api=(p,b)=>fetch(p,{method:'POST',headers:{'content-type':'application/json','x-review':'1'},body:JSON.stringify(b)}).then(async r=>{const j=await r.json();if(!r.ok)throw Error(j.error);return j});
const row=id=>B.lines[id]=B.lines[id]||{note:'',scene:'',refs:[]};
function save(){$('st').textContent='Saving...';clearTimeout(tm);tm=setTimeout(()=>api('/save',B).then(()=>$('st').textContent='Saved').catch(e=>$('st').textContent='Not saved: '+e.message),500)}
function thumb(b,k){const s=row(k).scene;b.replaceChildren();if(s&&D.scenes[s].pic){const i=el('img');i.src='/scene/'+s;i.alt=s;b.append(i)}else b.append(el('span','',s==='aroll'?'Speaker + big word':'Pick a scene'))}
async function addRef(k,f,box){if(!f)return;try{const u=await new Promise((o,n)=>{const r=new FileReader;r.onload=()=>o(r.result);r.onerror=()=>n(Error('could not read it'));r.readAsDataURL(f)});const j=await api('/ref',{line:k,data:u});row(k).refs.push(j.name);refs(box,k);save()}catch(e){$('st').textContent='Picture not added: '+e.message}}
function refs(box,k){box.replaceChildren(...row(k).refs.map((n,i)=>{const w=el('div'),m=el('img');m.src='/refimg/'+n;m.alt='reference';const x=el('button','','Remove');x.onclick=e=>{e.stopPropagation();row(k).refs.splice(i,1);refs(box,k);save()};w.append(m,el('br'),x);return w}),el('span','','Click then Ctrl+V a screenshot, or drop one here'))}
function draw(){$('rows').replaceChildren(...D.lines.map(l=>{const r=el('div','r'),a=el('div'),m=el('div','m'),p=el('button','','Play');p.onclick=()=>{const u=$('au');u.src='/audio/'+l.take+'#t='+l.start+','+l.end;u.play().catch(()=>$('st').textContent='No sound for this line');};m.append(el('span','',l.line+'  '+l.secs+' s'),p);a.append(m,el('p','',l.text),...(D.think[l.line]||[]).map(x=>el('div','th',x)));
const s=el('div'),b=el('button','pick'),c=el('div','cap',row(l.line).scene||'');b.setAttribute('aria-label','Pick a scene for '+l.line);thumb(b,l.line);b.onclick=()=>{cur=[l.line,b,c];$('dlg').showModal()};s.append(b,c);
const n=el('div'),t=el('textarea');t.value=row(l.line).note;t.placeholder='What happens on screen? What are the words on it, and what makes each part appear?';t.setAttribute('aria-label','What happens on '+l.line);t.oninput=()=>{row(l.line).note=t.value;save()};n.append(t);
const f=el('div'),x=el('div','ref');x.tabIndex=0;refs(x,l.line);x.onpaste=e=>addRef(l.line,[...e.clipboardData.files][0],x);x.ondragover=e=>{e.preventDefault();x.classList.add('on')};x.ondragleave=()=>x.classList.remove('on');x.ondrop=e=>{e.preventDefault();x.classList.remove('on');addRef(l.line,e.dataTransfer.files[0],x)};x.ondblclick=()=>{$('file').onchange=()=>{addRef(l.line,$('file').files[0],x);$('file').value=''};$('file').click()};f.append(x);r.append(a,s,n,f);return r}))}
function choose(s){row(cur[0]).scene=s;thumb(cur[1],cur[0]);cur[2].textContent=s;$('dlg').close();save()}
$('close').onclick=()=>$('dlg').close();$('none').onclick=()=>choose('aroll');$('send').onclick=()=>{clearTimeout(tm);api('/send',B).then(j=>$('st').textContent='Sent, '+j.planned+' of '+D.lines.length+' lines planned. Tell Claude: "make the edit from my plan for '+D.name+'".').catch(e=>$('st').textContent='Not sent: '+e.message)};
fetch('/data').then(r=>r.json()).then(d=>{D=d;B=d.brief;$('name').textContent=d.name;if(d.takeaway)$('st').textContent='The point: '+d.takeaway;$('style').replaceChildren(...Object.entries(d.styles).map(([k,v])=>{const o=el('option','',k);o.value=k;o.title=v;return o}));$('style').value=B.style;$('style').onchange=()=>{B.style=$('style').value;save()};
for(const[k,v]of Object.entries(d.scenes)){if(k==='aroll')continue;const b=el('button'),i=el('img');i.src='/scene/'+k;i.alt='';b.append(i,el('b','',k),el('span','',v.what));b.onclick=()=>choose(k);$('grid').append(b)}draw()});
</script></html>"""


def lines(work):
    return [{"line": p["line"], "text": p["spoken"], "take": p["take"], "start": p["start"], "end": p["end"], "secs": round(sum(b - a for a, b in p["pieces"]), 1)} for p in read(work / "edl.json", [])]


def tidy(work, d):
    """Only what the page is meant to send, in the sizes it's meant to be."""
    ids, styles = {x["line"] for x in lines(work)}, {f.stem for f in (HERE / "styles").glob("*.json")}
    if d.get("style") not in styles:
        raise ValueError("pick a style")
    out = {}
    for k, v in d.get("lines", {}).items():
        if k in ids:
            refs = [r for r in v.get("refs", []) if re.fullmatch(r"[\w-]+\.(png|jpg|webp)", str(r)) and (work / "brief" / r).exists()][:6]
            out[k] = {"note": str(v.get("note", ""))[:2000], "scene": v["scene"] if v.get("scene") in SCENES else "", "refs": refs}
    return {"style": d["style"], "lines": out}


def send(work, b):
    ls = lines(work); done = [x for x in ls if any(b["lines"].get(x["line"], {}).get(k) for k in ("note", "scene", "refs"))]
    if not done:
        raise ValueError("nothing planned yet")
    L = [f"# Plan: {work.name}", "", f"Style: {b['style']}. Sent {time.strftime('%Y-%m-%d %H:%M')}.", "",
         "For Claude: turn this into graphics.json (see studio.py), then run edit.py with --mockup and show board.jpg before the full render.",
         "Lines with nothing planned: suggest something, or leave the speaker on screen. Never invent a figure, quote or logo.", ""]
    for x in ls:
        v = b["lines"].get(x["line"], {})
        L += [f"## {x['line']} ({x['secs']} s): {x['text']}", f"- Scene: {v.get('scene') or 'not picked'}", f"- What happens: {v.get('note') or 'nothing written'}"] + [f"- Copy this: brief/{r}" for r in v.get("refs", [])] + [""]
    (work / "BRIEF.md").write_text("\n".join(L), encoding="utf8")
    return {"planned": len(done)}


def handler(work):
    class H(Local):
        def do_GET(self):
            if not self.ok_host():
                return
            path = urlparse(self.path).path
            if path == "/":
                return self.out(PAGE, "text/html")
            if path == "/data":
                styles = {f.stem: json.loads(f.read_text(encoding="utf8")).get("about", "") for f in sorted((HERE / "styles").glob("*.json"))}
                used = read(work / "brand.json", {}).get("style")
                return self.out({"name": work.name, "lines": lines(work), "styles": styles, "think": thinking(work), "takeaway": read(work / "storyboard.json", {}).get("takeaway", ""), "brief": read(work / "brief.json", {"style": used if used in styles else "studio", "lines": {}}),
                                 "scenes": {k: {"what": v[0], "pic": (HERE / f"studio/scenes/{k}.jpg").exists()} for k, v in SCENES.items()}})
            m = re.fullmatch(r"/scene/([a-z]+)|/refimg/([\w-]+\.(?:png|jpg|webp))|/audio/(\d+)", path)
            f = m and (HERE / f"studio/scenes/{m[1]}.jpg" if m[1] else work / "brief" / m[2] if m[2] else work / f"take{m[3]}.flac")
            if not f or not f.exists():
                return self.out({"error": "not found"}, code=404)
            self.send_media(f, "audio/flac" if m[3] else "image/" + {"jpg": "jpeg"}.get(f.suffix[1:], f.suffix[1:]))

        def do_POST(self):
            d = self.body(12_000_000)
            if d is None:
                return
            try:
                if self.path == "/ref":
                    m = re.match(r"data:(image/(?:png|jpeg|webp));base64,", d["data"])
                    if not m or d["line"] not in {x["line"] for x in lines(work)}:
                        raise ValueError("use a PNG, JPG or WebP picture")
                    raw = base64.b64decode(d["data"][m.end():], validate=True); (work / "brief").mkdir(exist_ok=True)
                    name = f"{d['line']}-{time.time_ns() // 1_000_000}{IMG[m[1]]}"; (work / "brief" / name).write_bytes(raw)
                    return self.out({"name": name})
                b = tidy(work, d); tmp = work / "brief.tmp"; tmp.write_text(json.dumps(b, indent=1, ensure_ascii=False), encoding="utf8"); tmp.replace(work / "brief.json")
                self.out(send(work, b) if self.path == "/send" else {"ok": True})
            except (ValueError, KeyError, TypeError, AttributeError) as e:
                self.out({"error": str(e) or "that didn't work"}, code=400)
    return H


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("folder"); ap.add_argument("--port", type=int, default=8766); ap.add_argument("--no-open", action="store_true"); a = ap.parse_args()
    work = Path(a.folder).resolve()
    if not lines(work):
        sys.exit(f"no lines in {work} yet: run edit.py with --plan-only first")
    s = ThreadingHTTPServer(("127.0.0.1", a.port), handler(work)); u = f"http://127.0.0.1:{a.port}/"; print(f"Planning page: {u}  (Ctrl+C to stop)")
    if not a.no_open:
        threading.Timer(0.5, webbrowser.open, [u]).start()
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
