"""The studio look: animated scenes over a talking head, in one of our styles (25 Dec 2026). Used by edit.py when a style has "engine": "studio".

  python -I scripts/editor/studio.py library [--style studio]     draws every scene once: studio/library.jpg, to pick from

Between scenes the speaker is full screen. During a scene: title on top, the picture in the middle, the words as they're said,
and the speaker in a card underneath. graphics.json is the same file the other styles use, with more to choose from:

  {"line": "L1", "to": "L2", "type": "funnel", "items": ["Traffic", "Funnels", "Offers"], "cues": ["traffic", "funnels", "offers"],
   "title": "Every business comes down to | *3 simple things*"}
  {"line": "L4", "type": "aroll", "text": "Offers"}                 no scene, a big word over the speaker

title   *word* is underlined, [word] sits in a coloured box, _word_ is italic, | starts a new line. It stays until another title, or "title": ""
theme   "light" for the paper look. Leave it out for dark
cues    the spoken words each part lands on, in order. Leave them out and the parts arrive one after another

Every sound is made here from scratch, from what moves on screen, so there's nothing to license. cue_sheet.md lists them.
"""
import argparse
import json
import os
import re
import shutil
import site
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote

os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.append(site.getusersitepackages())  # python -I leaves this out
import numpy as np  # noqa: E402
import graphics as gfx  # noqa: E402

HERE = Path(__file__).resolve().parent / "studio"
FPS, RATE = 30, 48000
CARD = {"x": 66, "y": 1400, "w": 948, "h": 540, "r": 36}
IMAGES = gfx.IMAGES
TALL, FLAT = (315, 352, 450, 780), (110, 480, 860, 484)  # where a real clip sits: upright, or landscape

# What each scene is for, and an example. Also the list Claude and the planning page choose from.
SCENES = {
    # --- Boards: one picture that carries the argument and changes as it's told. Start here.
    "arc": ("How something changes over the telling: attention, trust, a call. Acts: trace, drop, band, note, fill, focus", {"y": "Attention", "x": "Over time", "ghost": True, "items": [{"at": 70}, {"at": 95}, {"at": 30}, {"at": 78}, {"at": 25}, {"at": 72}], "end": "floor", "acts": [{"at": 1.2, "do": "trace", "to": 2}, {"at": 1.6, "do": "band", "from": 1, "to": 2, "label": "Hook"}]}),
    "steps": ("Up to 5 points as the map of the video. Coming ones are blurred. Act: go", {"items": ["Open your last five sales calls", "Write down every question", "Film the three that repeat"], "acts": [{"at": 1.5, "do": "go", "on": 2}]}),
    "timeline": ("5 to 10 points on a line, the camera goes in to each. Acts: go, wide", {"items": ["Price", "How long it takes", "Who else has done it", "What could go wrong", "What happens first", "Who does the work"], "acts": [{"at": 1.5, "do": "go", "on": 2}]}),
    "loop": ("A cycle of 4 stages. Acts: go, wide", {"items": ["Watch", "Trust", "Call", "Refer"], "acts": [{"at": 0.8, "do": "go", "on": 1}, {"at": 1.4, "do": "go", "on": 2}, {"at": 2.0, "do": "go", "on": 3}, {"at": 2.4, "do": "go", "on": 4}, {"at": 2.6, "do": "wide"}]}),
    "page": ("A page of writing. Real words appear on a line as they're said. Act: write", {"title": "SALES CALL", "lines": ["", "", "How much is this going to cost me?", "", "How long before we see anything?", "", ""], "acts": [{"at": 1, "do": "write", "on": 3}, {"at": 2, "do": "write", "on": 5}]}),
    "tally": ("What keeps coming up, counted. Acts: write, mark, rank, go, say (kind reply or thought), wide", {"title": "LAST 5 SALES CALLS", "rows": [{"q": "Can you start in May?", "n": 1}, {"q": "Do you come on site?", "n": 4}, {"q": "Who does the work?", "n": 1}, {"q": "What if it goes wrong?", "n": 3}, {"q": "Do you use our forms?", "n": 3}], "acts": [{"at": 0.4, "do": "write"}, {"at": 1.0, "do": "mark"}, {"at": 2.0, "do": "rank"}]}),
    "checks": ("Questions, each with an empty place for its answer, so a missing answer can be SEEN. Acts: ask, answer (text, good: true or it's crossed out, strike: false for just the red X), clear, run (a pile of videos goes through and every slot stays empty), go", {"rows": [{"q": "What did it ask them to do?", "icon": "click"}, {"q": "Who was it for?", "icon": "user"}, {"q": "Did a buyer mention it?", "icon": "phone"}], "acts": [{"at": 0.3, "do": "ask"}, {"at": 1.2, "do": "answer", "on": 1, "text": "\"Thanks for watching\""}, {"at": 2.6, "do": "run"}]}),
    "clip": ("The real thing playing: a video, a call, a screen. Needs file and source. Acts: count, point, pulse", {"file": "@demo", "source": "example", "tag": "Your last post", "caption": "Nobody asked for this one", "acts": [{"at": 1, "do": "count", "to": 214}]}),
    "pair": ("The same thing done two ways. Act: pick left or right", {"left": {"title": "Our *new office*", "label": "What you posted", "verdict": "Skipped"}, "right": {"title": "What it [costs]", "label": "What they asked", "verdict": "Watched", "good": True}, "acts": [{"at": 1.5, "do": "pick", "on": "right"}]}),
    "fork": ("They expect A, you go to B. Acts: go a, go b", {"a": "A", "b": "B", "acts": [{"at": 1.2, "do": "go", "on": "a"}, {"at": 2.2, "do": "go", "on": "b"}]}),
    "meter": ("How much, or how long. kind bar or dial. Act: to", {"max": 60, "unit": " min", "label": "One sales call", "acts": [{"at": 1, "do": "to", "value": 34}]}),
    "grid": ("A pile of the same thing, so a number is felt. Acts: pick, become (turn some into another icon)", {"n": 11, "label": "11 videos", "acts": [{"at": 1.5, "do": "pick", "on": [2, 7], "stay": True}]}),
    "figure": ("A person at work, and what's in their head. Acts: learn, stuck", {"label": "Your buyer", "from": "Your video", "acts": [{"at": 1.2, "do": "learn"}]}),
    # --- Single scenes: one point, once.
    "object": ("One real thing: a page, screenshot or product", {"title": "Client handbook", "label": "12 pages"}),
    "phone": ("A phone showing a post, page or app", {"file": "@demo", "label": "Their last post"}),
    "cluster": ("A ring of people or examples round one idea", {"label": "Big ideas", "items": [{"icon": i} for i in ("user", "video", "mic", "idea", "book", "chat")]}),
    "funnel": ("Stages narrowing to one thing", {"items": ["Traffic", "Funnels", "Offers"], "icon": "cart"}),
    "list": ("Points as rows, one at a time", {"items": ["What it costs", "How long it takes", "What could go wrong"]}),
    "script": ("A script or page with its parts picked out", {"title": "Video script", "items": ["Subject", "Stakes", "Proof", "Next step"]}),
    "graph": ("One figure and its line. Needs a source", {"value": "$250,000", "label": "Revenue", "source": "example only"}),
    "curve": ("A shape over time with its moments named. Not for real figures", {"label": "Attention", "items": [{"label": "Hook", "at": 70}, {"label": "Peak", "at": 95}, {"label": "Dip", "at": 35}, {"label": "Next peak", "at": 90}]}),
    "bars": ("A comparison. Needs a source", {"source": "example only", "items": [{"label": "Jan", "value": 80}, {"label": "Feb", "value": 28, "hot": True}, {"label": "Mar", "value": 92}]}),
    "profile": ("A real profile, as it looks in the app. Needs a source", {"name": "Sam Example", "handle": "@samexample", "stats": [{"n": "48", "label": "posts"}, {"n": "1,204", "label": "followers"}], "source": "example only"}),
    "prompt": ("Typing into an AI chat or a search box", {"app": "Ask your assistant", "text": "What do buyers ask before they sign?"}),
    "pipeline": ("What happens next, step by step", {"items": [{"icon": "video", "label": "They watch"}, {"label": "Button", "button": True}, {"icon": "mail", "label": "You email"}, {"icon": "money", "label": "They buy", "hot": True}]}),
    "select": ("Options, and the one that matters", {"items": ["Post more", "Post better", "Post to buyers"], "pick": "Post to buyers"}),
    "audience": ("A crowd round one person. keep picks out the few who matter; question asks something over the crowd", {"label": "You", "keep": True}),
    "mind": ("An idea in somebody's head, with people drawn to it", {"label": "Your offer"}),
    "orbit": ("Everything connected to one centre", {"label": "Founder", "items": [{"icon": "mail", "label": "Email"}, {"icon": "phone", "label": "Calls"}, {"icon": "users", "label": "Team"}, {"icon": "chart", "label": "Sales"}]}),
    "roadmap": ("Stages joined by a line", {"items": ["The stakes", "The twist", "The question", "The answer"]}),
    "calendar": ("How often, or how long", {"label": "Film twice a month", "days": [4, 18]}),
    "target": ("Hitting the point, or missing it (miss: true)", {"label": "Right buyer, right message"}),
    "cta": ("Comment a word (say), get a thing (get)", {"say": "ROADMAP", "get": "The 12-week plan"}),
    "exchange": ("Two sides swapping one thing for another", {"left": "Editor", "right": "Founder", "give": "Videos", "get": "$"}),
    "compare": ("This against that", {"left": {"title": "Most videos", "items": ["Talk about you", "No next step"]}, "right": {"title": "Yours", "items": ["Answer a buyer", "One next step"]}}),
    "number": ("One figure, big", {"text": "72%", "label": "of the video is pictures"}),
    "quote": ("Somebody's exact words", {"text": "How much is this going to cost me?", "label": "Every buyer, first call"}),
    "aroll": ("No scene: the speaker full screen with a big word", {"text": "Offers"}),
}
FIGURES = ("graph", "bars", "profile")


# ---------- plan ----------
def rate(path):
    import cv2
    c = cv2.VideoCapture(str(path)); r = c.get(5) or 30; c.release(); return r


def is_video(g):
    return bool(g.get("file")) and Path(g["file"]).suffix.lower() not in IMAGES


def url(path):
    return "file:///" + quote(str(Path(path).resolve()).replace("\\", "/"), safe="/:")


def with_files(x, base):
    """Pictures named inside a scene (items, sides) become full addresses. A missing one is an error."""
    if isinstance(x, list):
        return [with_files(i, base) for i in x]
    if not isinstance(x, dict):
        return x
    out = {k: with_files(v, base) for k, v in x.items()}
    if isinstance(out.get("file"), str) and not out["file"].startswith("file:"):
        f = (Path(base) / out["file"]).resolve()
        if not f.exists():
            raise SystemExit(f"graphics: no such file: {f}")
        out["file"] = url(f)
    return out


def captions(plan, words):
    """One or two words at a time, in time with the voice."""
    said, out = [x for x in gfx.spoken(plan, words) if not re.match(r"^(u+[hm]+|e+rm*|mm+|hmm+)\W*$", x[1], re.I)], []
    for i, (ln, w, t) in enumerate(said):
        prev = out[-1] if out else None
        if prev and prev["n"] == 1 and prev["line"] == ln and t - prev["a"] < 0.5 and not re.search(r"[.,!?;:]$", prev["text"]) and len(prev["text"] + w) <= 14:
            prev["text"] += " " + w; prev["n"] = 2
        else:
            out.append({"a": t, "text": w, "n": 1, "line": ln})
    for c, nxt in zip(out, out[1:] + [None]):
        end = next(p["out_end"] for p in plan if p["line"] == c["line"])
        c["b"] = min(nxt["a"] if nxt else end, c["a"] + 1.6)
    return [{k: (round(v, 3) if k in "ab" else v) for k, v in c.items() if k in ("a", "b", "text")} for c in out if c["b"] - c["a"] > 0.02]


def timeline(spans, plan, words, brand, overlays=()):
    from edit import probe
    scenes, big, titles, videos, ids = [], [], [], [], {}
    text = next((o["text"] for o in overlays if o.get("style") != "Tag"), None)  # the script's own headline, until a scene sets one
    for s in spans:
        g = s["g"]
        if g.get("type") == "aroll":
            big.append({"a": s["a"], "b": s["b"], "text": g["text"]}); continue
        if g.get("back"):  # the same board again, exactly as it was left
            sc = ids[g["back"]]; sc["windows"].append([s["a"], s["b"]]); sc["acts"] += s.get("acts", []); sc["b"] = s["b"]
            theme = sc["theme"]
            if "title" in g:
                text = g["title"]
            if text:
                titles.append({"a": s["a"], "b": s["b"], "text": text, "theme": theme, "again": bool(titles) and titles[-1]["text"] == text})
            continue
        kind, data = g.get("type") or ("clip" if g.get("file") and g.get("source") else "object"), {k: v for k, v in g.items() if k not in ("line", "to", "word", "at", "for", "cues", "layout", "motion", "acts", "id", "rights", "theme", "example")}
        if kind in FIGURES and not g.get("source"):
            raise SystemExit(f"graphic {s['n']} ({kind}) shows figures, so it needs a source")
        if g.get("file"):
            data["file"] = url(g["file"])
            if kind == "clip":
                if is_video(g):
                    vi = probe(g["file"]); w0, h0 = vi["w"], vi["h"]
                else:
                    from PIL import Image
                    w0, h0 = Image.open(g["file"]).size
                data["box"] = FLAT if w0 > h0 else TALL; data["picture"] = not is_video(g); data.setdefault("source", "not given")
                if is_video(g):  # Chrome draws stills: the moving picture goes in behind, through a hole
                    videos.append({"a": s["a"], "b": s["b"], "file": str(g["file"]), "box": data["box"], "fps": rate(g["file"])})
            elif is_video(g):
                raise SystemExit(f"graphic {s['n']} ({kind}) can't hold a video: use clip")
        if "title" in g and kind not in ("object", "script", "page", "tally"):
            text = g["title"]
        elif g.get("heading") is not None:
            text = g["heading"]
        theme = g.get("theme") or brand.get("theme", "dark")
        if text:
            if titles and titles[-1]["text"] == text and titles[-1]["theme"] == theme and s["a"] - titles[-1]["b"] < 0.05:
                titles[-1]["b"] = s["b"]
            else:
                titles.append({"a": s["a"], "b": s["b"], "text": text, "theme": theme, "again": bool(titles) and titles[-1]["text"] == text})
        scenes.append({"n": s["n"], "a": s["a"], "b": s["b"], "windows": [[s["a"], s["b"]]], "type": kind, "theme": theme, "cues": s.get("cues"), "acts": list(s.get("acts", [])), "data": data})
        if g.get("id"):
            ids[g["id"]] = scenes[-1]
    return {"accent": brand.get("accent", "#E0262D"), "accent2": brand.get("accent2", "#C01CFF"), "card": CARD, "scenes": scenes, "big": big, "titles": titles, "captions": captions(plan, words), "videos": videos}, videos


# ---------- draw ----------
def capture(plan, frames, out, scale=1.0, pages=4):
    out.mkdir(parents=True, exist_ok=True)
    for f in out.glob("*.png"):
        f.unlink()
    job = out / "job.json"
    job.write_text(json.dumps({"plan": plan, "frames": frames, "out": str(out), "scale": scale, "pages": pages}), encoding="utf8")
    r = subprocess.run(["node", str(HERE / "capture.mjs"), str(job)], capture_output=True, text=True, encoding="utf8", errors="replace")
    if r.returncode:
        raise SystemExit("studio: " + (r.stderr.strip() or "the scenes couldn't be drawn"))
    return json.loads((out / "cues.json").read_text(encoding="utf8"))


# ---------- sound ----------
def sound(name):
    """Short effects, made from noise and plain tones."""
    rng = np.random.default_rng(7)

    def env(n, up, down):
        t = np.arange(n) / RATE
        return np.minimum(t / up, 1) * np.exp(-np.maximum(t - up, 0) / down)

    def tone(n, f0, f1):
        f = np.geomspace(f0, f1, n)
        return np.sin(2 * np.pi * np.cumsum(f) / RATE)

    def air(n, lo, hi):  # noise with a band that sweeps
        x, y, out = rng.standard_normal(n), 0.0, np.empty(n)
        a = 1 - np.exp(-2 * np.pi * np.geomspace(lo, hi, n) / RATE)
        for i in range(n):
            y += a[i] * (x[i] - y); out[i] = y
        return np.concatenate([[0], np.diff(out)]) * 3 + out * 0.3
    n = {"tick": .03, "click": .07, "pop": .11, "thud": .2, "swish": .28, "whoosh": .42}[name]
    n = int(n * RATE)
    s = {"tick": lambda: tone(n, 2600, 2100) * env(n, .001, .006), "click": lambda: (tone(n, 420, 260) + .25 * rng.standard_normal(n)) * env(n, .001, .014),
         "pop": lambda: tone(n, 620, 210) * env(n, .003, .028), "thud": lambda: tone(n, 130, 48) * env(n, .004, .06),
         "swish": lambda: air(n, 900, 6500) * np.hanning(n), "whoosh": lambda: air(n, 250, 3200) * np.hanning(n) ** 1.4}[name]()
    s[-200:] *= np.linspace(1, 0, 200)
    return s / np.abs(s).max()


LEVEL = {"tick": .05, "click": .11, "pop": .10, "thud": .20, "swish": .07, "whoosh": .10}


def sound_track(cues, total, path):
    """Quiet, never two on top of each other, never the same one three times running at full level."""
    import wave
    mix, kept, last = np.zeros(int((total + 0.5) * RATE)), [], {}
    order = {"whoosh": 0, "thud": 1, "swish": 2, "click": 3, "pop": 4, "tick": 5}
    for c in sorted(cues, key=lambda c: (round(c["t"] / .09), order[c["sound"]])):
        if (kept and c["t"] - kept[-1]["t"] < .09) or c["t"] >= total:
            continue
        s = sound(c["sound"]) * LEVEL[c["sound"]] * (0.7 if c["t"] - last.get(c["sound"], -9) < .5 else 1)
        i = int(c["t"] * RATE); mix[i:i + len(s)] += s[:len(mix) - i]
        last[c["sound"]] = c["t"]; kept.append(c)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes((np.clip(mix, -1, 1) * 32767).astype("<i2").tobytes())
    return kept


# ---------- put together ----------
def apply(work, base, out, spans, plan, words, overlays, brand, preview, enc, bt709, ffmpeg, run, probe, hdr):
    """base (the cut) + scenes, title, words, speaker card and sound -> out."""
    from compose import compose, faces
    total = probe(work / base)["duration"]; notes = []
    tl, _ = timeline(spans, plan, words, brand, overlays)
    step = 3 if preview else 1  # drafts draw every third frame at half size
    times = [round(i * step / FPS, 4) for i in range(int(total * FPS / step + 0.999))]
    fdir, scale = work / "frames", 0.5 if preview else 1.0
    source = work / ("wide.mp4" if (work / "wide.mp4").exists() else base); face = faces(work / base)
    tl["under"] = int(min(max(face[1] + face[3] + 70, 1080), 1330)) if face else 1200  # full-screen words go below the chin
    cues = capture(tl, times, fdir, scale)
    audio = ["-i", base]
    if brand.get("sfx", True):
        kept = sound_track(cues, total, work / "sfx.wav"); audio += ["-i", "sfx.wav", "-filter_complex", "[1:a][2:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.82:level=false[aout]", "-map", "0:v", "-map", "[aout]"]
        L = ["# Sound cues", "", "| Time | On screen | Sound |", "|---|---|---|"] + [f"| {c['t']:.2f} | {c['what']} | {c['sound']} |" for c in kept]
        (work / "cue_sheet.md").write_text("\n".join(L) + "\n", encoding="utf8")
    else:
        audio += ["-map", "0:v", "-map", "1:a"]
    notes += compose(source, tl, [(t, fdir / f"{i + 1:05d}.png") for i, t in enumerate(times)], step, scale, ffmpeg, enc, bt709, audio + ["-t", f"{total:.3f}"], out, work)
    shutil.rmtree(fdir, ignore_errors=True)
    for s in tl["scenes"]:
        if s["cues"] and s["cues"][0] - s["a"] > 1 and s["type"] in ("list", "funnel", "pipeline", "compare", "select", "quote"):
            notes.append(f"graphic {s['n']} is empty for {s['cues'][0] - s['a']:.1f} s until its first cue: start it later")
    share = sum(b - a for s in tl["scenes"] for a, b in s["windows"]) / max(total, 0.1)
    if not 0.5 <= share <= 0.85:
        notes.append(f"scenes fill {share:.0%} of the video. The look we're copying is about 72% scenes, 28% speaker")
    return notes


# ---------- the library ----------
def library(style):
    """Every scene once, 3 seconds in, so each board shows some of its moves."""
    from PIL import Image, ImageDraw
    from edit import load_brand
    brand = load_brand(style=style); out = HERE / "_library"; out.mkdir(exist_ok=True); (HERE / "scenes").mkdir(exist_ok=True)
    demo = out / "demo.png"; im = Image.new("RGB", (540, 1080), "#20242c"); d = ImageDraw.Draw(im); d.rectangle([40, 120, 500, 620], fill="#39404d")
    for i in range(4):
        d.rectangle([40, 670 + i * 50, 500 - i * 60, 695 + i * 50], fill="#4a5262")
    im.save(demo)
    names = [k for k in SCENES if k != "aroll"]; T = 4.0
    items = [{**SCENES[k][1], "type": k, "heading": k, "line": f"L{i}", **({"file": str(demo)} if SCENES[k][1].get("file") else {}), **({"theme": "light"} if i % 7 == 5 else {})} for i, k in enumerate(names, 1)]
    plan = [{"line": f"L{i}", "out_start": (i - 1) * T, "out_end": i * T, "spoken": "one"} for i in range(1, len(names) + 1)]
    tl, _ = timeline(gfx.resolve(items, plan, {}, brand), plan, {}, brand); tl["under"] = 1330; tl["captions"] = []
    capture(tl, [round(i * T + 3.6, 3) for i in range(len(names))], out / "f", 0.5)
    cols, W, H = 7, 243, 432; rows = -(-len(names) // cols); sheet = Image.new("RGB", (cols * (W + 12) + 12, rows * (H + 12) + 12), "#c9c7c2")
    for i, k in enumerate(names):
        f = Image.open(out / "f" / f"{i + 1:05d}.png").convert("RGBA").resize((270, 480), Image.LANCZOS); bg = Image.new("RGB", (270, 480), "#5b6470"); bg.paste(f, (0, 0), f)
        bg.save(HERE / "scenes" / f"{k}.jpg", quality=86); sheet.paste(bg.resize((W, H), Image.LANCZOS), (12 + i % cols * (W + 12), 12 + i // cols * (H + 12)))
    sheet.save(HERE / "library.jpg", quality=90); shutil.rmtree(out, ignore_errors=True)
    print(f"-> {HERE / 'library.jpg'} ({len(names)} scenes)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest="do", required=True); a = sub.add_parser("library"); a.add_argument("--style", default="studio"); library(ap.parse_args().style)
