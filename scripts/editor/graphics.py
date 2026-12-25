"""Graphics over a talking-head edit (24 Dec 2026). Used by edit.py --graphics FILE.

graphics.json is a list. Each entry says what to show, and which spoken word brings it in:
  {"line": "L2", "word": "calendar", "file": "calendar.png", "for": 2.5, "source": "client screenshot", "rights": "client"}
  {"line": "L3", "to": "L5", "type": "list", "title": "Three questions", "items": ["Cost", "Timing", "Risk"], "cues": ["cost", "timing", "risk"]}
  {"line": "L6", "type": "number", "text": "3", "label": "videos from one call"}
  {"line": "L7", "type": "quote", "text": "How much is this going to cost me?", "label": "every buyer, first call"}

line    the script line it belongs to. word = the spoken word it lands on (or "at" = seconds into the line; default: line start)
to/for  stay until the end of that line / for this many seconds. Default: the end of its own line, or the next graphic
layout  card    = on top of the picture, upper part
        explain = graphic on top, speaker in a rounded card underneath
        full    = covers the picture
        Leave it out to use the style's own layout, so one graphics.json works for two styles.
motion  rise | slide_left | slide_right | fade | cut
source, rights  where a file came from, and why we may use it. Needed for every file (see SOURCES.md)
"""
import json
import os
import re
import site
import subprocess
import sys
from pathlib import Path

os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")
sys.path.append(site.getusersitepackages())  # python -I leaves this out, and Pillow and OpenCV live there

W, H = 1080, 1920
GFX = (40, 330, 1000, 680)      # explain: the graphic (x, y, w, h)
FACE = (40, 1140, 1000, 720)    # explain: the speaker's card
CARD = (70, 330, 940, 560)      # card: over the picture
CAP_MARGIN = 800                # explain: captions sit between the two, measured from the bottom
LAYOUTS, MOTIONS = ("card", "explain", "full"), ("rise", "slide_left", "slide_right", "fade", "cut")
RIGHTS = ("own", "client", "licensed", "generated", "permission")
INDEX = {"go": ("on",), "ask": ("on",), "answer": ("on",), "mark": ("on",), "become": ("on",), "light": ("on",), "pick": ("on",), "note": ("on",), "write": ("on",), "focus": ("on",), "tag": ("on",), "trace": ("to",), "band": ("from", "to")}  # these count from 1
IMAGES = {".png", ".jpg", ".jpeg", ".webp"}
TYPES = ("list", "number", "quote")

plain = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())  # noqa: E731


def load(path, studio=False):
    """studio = the style can draw every scene in studio.py. The others only have list, number and quote."""
    from studio import SCENES, with_files
    types = tuple(SCENES) if studio else TYPES
    path = Path(path).resolve()
    items = json.loads(path.read_text(encoding="utf8"))
    for i, g in enumerate(items, 1):
        where = f"graphic {i} ({g.get('file') or g.get('type')})"
        if not g.get("line"):
            raise SystemExit(f"{where}: needs a line, like \"L2\"")
        if studio and g.get("back"):
            if not any(x.get("id") == g["back"] for x in items[:i - 1]):
                raise SystemExit(f"{where}: nothing before it has the id \"{g['back']}\"")
            continue
        if not g.get("file") and not g.get("type") or (g.get("file") and g.get("type") and not studio):
            raise SystemExit(f"{where}: needs either a file or a type ({', '.join(types)})")
        if g.get("type") and g["type"] not in types:
            raise SystemExit(f"{where}: this style can't draw that. It has {', '.join(types)}" + ("" if studio or g["type"] not in SCENES else ". The studio style can"))
        for k in ("items", "left", "right"):
            if k in g:
                g[k] = with_files(g[k], path.parent)
        if g.get("layout") and g["layout"] not in LAYOUTS:
            raise SystemExit(f"{where}: layout must be one of {', '.join(LAYOUTS)}")
        if g.get("motion") and g["motion"] not in MOTIONS:
            raise SystemExit(f"{where}: motion must be one of {', '.join(MOTIONS)}")
        if g.get("file"):
            f = (path.parent / g["file"]).resolve()
            if not f.exists():
                raise SystemExit(f"{where}: no such file: {f}")
            g["file"] = str(f)
    return items


# ---------- when ----------
def spoken(plan, words):
    """Every spoken word with its time in the finished edit: [(line, word, start)]. Estimated where there's no timing."""
    out = []
    for p in plan:
        ws = [w for w in words.get(p["line"], []) if w.get("w") and isinstance(w.get("s"), (int, float))]
        if ws:
            out += [(p["line"], w["w"], min(p["out_start"] + max(0, w["s"]), p["out_end"])) for w in ws]
        else:
            toks = p["spoken"].split()
            out += [(p["line"], w, p["out_start"] + (p["out_end"] - p["out_start"]) * i / len(toks)) for i, w in enumerate(toks)]
    return out


def resolve(items, plan, words, brand):
    """graphics.json -> what is on screen when. A missing line or word is an error, never a silent guess."""
    studio = brand.get("engine") == "studio"
    order = [p["line"] for p in plan]
    by = {p["line"]: p for p in plan}
    said = spoken(plan, words)

    def when(word, first, last, after=-1.0):
        lines = order[order.index(first): order.index(last) + 1]
        want = plain(word)
        here = [(plain(w), t) for ln, w, t in said if ln in lines]
        for i in range(len(here)):  # by letters, so "OpenGL" matches "Open GL", but only on whole words
            got, j = "", i
            while j < len(here) and len(got) < len(want):
                got += here[j][0]; j += 1
            if want and got == want and here[i][1] > after:
                return here[i][1]
        raise SystemExit(f"graphics: '{word}' isn't said in {first}{'' if first == last else ' to ' + last}"
                         f"{' after the cue before it' if after >= 0 else ''}. Heard: {' '.join(w for ln, w, _ in said if ln in lines)}")

    spans = []
    for n, g in enumerate(items, 1):
        last = g.get("to") or g["line"]
        for ln in (g["line"], last):
            if ln not in by:
                raise SystemExit(f"graphic {n}: {ln} isn't in this edit (lines: {', '.join(order)})")
        a = when(g["word"], g["line"], last) if g.get("word") else by[g["line"]]["out_start"] + float(g.get("at", 0))
        b = a + float(g["for"]) if g.get("for") else by[last]["out_end"]
        lay = g.get("layout") or brand.get("graphic_layout", "card")
        base = {"n": n, "b": min(b, plan[-1]["out_end"]), "layout": lay, "g": g, "stay": bool(g.get("to") or g.get("for")),
                "motion": g.get("motion") or ("cut" if lay == "full" else brand.get("graphic_motion", "rise"))}
        acts, after = [], -1.0
        for act in g.get("acts", []) if studio else []:
            if not act.get("do"):
                raise SystemExit(f"graphic {n}: every act needs a \"do\"")
            t = when(act["word"], act.get("line") or g["line"], act.get("line") or last, after - 0.001) if act.get("word") else a + float(act.get("at", 0))
            v = {k: x for k, x in act.items() if k not in ("word", "line", "at")}
            for k in INDEX.get(act["do"], ()):
                if k in v:
                    v[k] = {"left": 0, "right": 1, "a": 0, "b": 1}.get(v[k]) if isinstance(v[k], str) else [x - 1 for x in v[k]] if isinstance(v[k], list) else v[k] - 1
            acts.append({**v, "t": round(t, 3)}); after = t
        base["acts"] = acts
        if studio and g.get("cues"):
            t = []
            for c in g["cues"]:
                t.append(when(c, g["line"], last, t[-1] if t else -1.0))
            # no start given: come in just before the first cue, so a scene never sits empty
            spans.append({**base, "a": min(a, t[0]) if g.get("word") or g.get("at") is not None else max(a, t[0] - 0.25), "show": 0, "cues": t})
        elif g.get("type") == "list" and g.get("cues"):
            if len(g["cues"]) != len(g["items"]):
                raise SystemExit(f"graphic {n}: {len(g['items'])} items but {len(g['cues'])} cues")
            t = []
            for c in g["cues"]:
                t.append(when(c, g["line"], last, t[-1] if t else -1.0))
            t[0] = min(a, t[0]) if not g.get("word") else a
            for k, s in enumerate(t):
                spans.append({**base, "a": s, "b": t[k + 1] if k + 1 < len(t) else base["b"], "show": k + 1, "motion": base["motion"] if k == 0 else "cut"})
        else:
            spans.append({**base, "a": a, "show": len(g.get("items", []))})
    if studio:
        for s in spans:
            s["layout"] = "studio"
    spans.sort(key=lambda s: s["a"])
    for s, nxt in zip(spans, spans[1:]):
        s["b"] = min(s["b"], nxt["a"])  # one at a time: the next one takes over
    short = [s for s in spans if s["b"] - s["a"] < 0.4]
    if short:
        raise SystemExit("graphics on screen for under 0.4 s: " + ", ".join(f"{s['n']} at {s['a']:.1f} s" for s in short))
    for s in spans:  # whole frames, like the cuts
        s["a"], s["b"] = round(s["a"] * 30) / 30, round(s["b"] * 30) / 30
    return spans


# ---------- what ----------
def font(size, serif=False):
    from PIL import ImageFont
    return ImageFont.truetype("georgiaz.ttf" if serif else "arialbd.ttf", size)


def fit(draw, text, width, height, size, serif=False, low=30):
    """Biggest size at which the wrapped text fits the box."""
    while True:
        f, lines, cur = font(size, serif), [], ""
        for w in text.split():
            if cur and draw.textlength(cur + " " + w, font=f) > width:
                lines.append(cur); cur = w
            else:
                cur = (cur + " " + w).strip()
        lines.append(cur)
        wide = max(draw.textlength(x, font=f) for x in lines)
        if (wide <= width and len(lines) * size * 1.22 <= height) or size <= low:
            if wide > width or len(lines) * size * 1.22 > height:
                raise SystemExit(f"graphics: too much text for one card, shorten it: {text[:60]}")
            return f, lines, size
        size -= 4


def rounded(im, r=28):
    from PIL import Image, ImageChops, ImageDraw
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, im.width - 1, im.height - 1], r, fill=255)
    im = im.convert("RGBA")
    im.putalpha(ImageChops.multiply(im.getchannel("A"), m))
    return im


def draw_card(g, show, brand, size):
    from PIL import Image, ImageDraw
    w, h = size
    bg, fg, ac = brand.get("card_bg", "#15181D"), brand.get("card_text", "#FFFFFF"), brand.get("accent", "#F2C14E")
    im = Image.new("RGB", size, bg); d = ImageDraw.Draw(im); m = 60
    if g["type"] == "list":
        y = m
        if g.get("title"):
            f, ls, s = fit(d, g["title"], w - 2 * m, 90, 58)
            for ln in ls:
                d.text((m, y), ln, font=f, fill=fg); y += int(s * 1.2)
            y += 24
        n = len(g["items"]); row = min(130, (h - y - m + 16) // n)
        if row < 62:
            raise SystemExit(f"graphics: {n} items don't fit on one card, use 6 or fewer")
        fits = [fit(d, t, w - 2 * m - 130, row - 24, 48, low=26) for t in g["items"]]
        for k in range(show):
            top = y + k * row
            d.rounded_rectangle([m, top, w - m, top + row - 16], 14, fill=brand.get("card_row", "#23272F"))
            d.rectangle([m, top + 10, m + 8, top + row - 26], fill=ac)
            mid = top + (row - 16) / 2
            d.text((m + 54, mid), str(k + 1), font=font(44), fill=fg, anchor="mm")
            f, ls, s = fits[k]
            for j, ln in enumerate(ls):
                d.text((m + 104, mid + (j - (len(ls) - 1) / 2) * s * 1.15), ln, font=f, fill=fg, anchor="lm")
    else:
        big = g["type"] == "number"
        label_h = 130 if g.get("label") else 0
        f, ls, s = fit(d, g["text"], w - 2 * m, h - 2 * m - label_h, 300 if big else 84, serif=not big, low=40)
        y = (h - label_h) / 2 - (len(ls) - 1) * s * 0.6
        for ln in ls:
            d.text((w / 2, y), ln, font=f, fill=ac if big else fg, anchor="mm"); y += s * 1.2
        if g.get("label"):
            f, ls, s = fit(d, g["label"], w - 2 * m, 100, 42)
            for j, ln in enumerate(ls):
                d.text((w / 2, h - m - 46 + j * s * 1.15), ln, font=f, fill=fg, anchor="mm")
    return im


def face_y(video):
    """Middle of the speaker's face, as the median over 9 frames. None if there's no face."""
    import cv2
    import numpy as np
    model = Path(__file__).resolve().parent / "models" / "face_detection_yunet_2023mar.onnx"
    cap = cv2.VideoCapture(str(video)); n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)); seen = []
    det = cv2.FaceDetectorYN.create(str(model), "", (540, 960), 0.7, 0.3, 10)
    for i in range(9):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(n * (i + 0.5) / 9))
        ok, f = cap.read()
        if not ok:
            continue
        f = cv2.resize(f, (540, 960))
        _, faces = det.detect(f)
        if faces is not None:
            x, y, w, h = max(faces, key=lambda b: b[2] * b[3])[:4]
            seen.append((y * 2, (y + h) * 2))
    cap.release()
    return tuple(float(v) for v in np.median(np.array(seen), axis=0)) if seen else None


# ---------- draw it on ----------
def apply(work, base, out, spans, brand, enc, bt709, ffmpeg, run, probe, hdr):
    """Put the graphics on base (the cut, no text) and write out. Returns (caption spans, things to look at)."""
    from PIL import Image, ImageDraw
    gdir = work / "graphics"; gdir.mkdir(exist_ok=True)
    notes, inputs, fc, cur = [], ["-i", base], [], "0:v"
    face = face_y(work / base)
    ex = []
    for s in (s for s in spans if s["layout"] == "explain"):  # touching ones share a background, so nothing flickers
        if ex and s["a"] - ex[-1][1] < 0.05:
            ex[-1][1] = s["b"]
        else:
            ex.append([s["a"], s["b"]])
    n = 1
    if ex:
        fx, fy, fw, fh = FACE
        ch = int(W * fh / fw) // 2 * 2
        y = min(max(int((sum(face) / 2 if face else 700) - ch * 0.45), 0), H - ch)
        if not face:
            notes.append("no face found: check how the speaker sits in the lower card")
        rounded(Image.new("RGB", (fw, fh), "white"), 36).getchannel("A").save(gdir / "mask.png")
        Image.new("RGB", (W, H), brand.get("ground", "#0B0B0D")).save(gdir / "ground.png")
        inputs += ["-loop", "1", "-framerate", "30", "-i", "graphics/mask.png", "-loop", "1", "-framerate", "30", "-i", "graphics/ground.png"]
        on = "+".join(f"between(t,{a:.3f},{b - 0.01:.3f})" for a, b in ex)
        fc += ["[0:v]split[b0][f0]", f"[f0]crop={W}:{ch}:0:{y},scale={fw}:{fh},format=yuva420p[f1]", "[1:v]format=gray[m]",
               "[f1][m]alphamerge=shortest=1[f2]", f"[2:v][f2]overlay={fx}:{fy}:shortest=1[e0]", f"[b0][e0]overlay=0:0:enable='{on}':eof_action=pass[x0]"]
        cur, n = "x0", 3
    for i, s in enumerate(spans, 1):
        g, a, b, d = s["g"], s["a"], s["b"], s["b"] - s["a"]
        X, Y, bw, bh = {"explain": GFX, "card": CARD, "full": (0, 0, W, H)}[s["layout"]]
        f = Path(g["file"]) if g.get("file") else None
        if f and f.suffix.lower() not in IMAGES:  # a video graphic
            info = probe(f)
            k = max(bw / info["w"], bh / info["h"]) if s["layout"] == "full" else min(bw / info["w"], bh / info["h"])
            w, h = int(info["w"] * k) // 2 * 2, int(info["h"] * k) // 2 * 2
            inputs += ["-stream_loop", "-1", "-i", str(f)]
            chain = f"{hdr if info['hdr'] else ''}scale={w}:{h}" + (f",crop={W}:{H}" if s["layout"] == "full" else "") + ",setsar=1,fps=30"
            if info["duration"] < d - 0.1:
                notes.append(f"graphic {s['n']} ({f.name}) is {info['duration']:.1f} s and loops to fill {d:.1f} s")
        else:
            im = Image.open(f).convert("RGBA") if f else draw_card(g, s["show"], brand, (W, H) if s["layout"] == "full" else (bw, bh))
            k = max(bw / im.width, bh / im.height) if s["layout"] == "full" else min(bw / im.width, bh / im.height)
            if f and k > 1.5:
                notes.append(f"graphic {s['n']} ({f.name}) is small and will look soft ({im.width}x{im.height})")
            im = im.resize((max(2, round(im.width * k)), max(2, round(im.height * k))), Image.LANCZOS)
            if s["layout"] == "full":
                x0, y0 = (im.width - W) // 2, (im.height - H) // 2
                im = im.crop((x0, y0, x0 + W, y0 + H))
            else:
                im = rounded(im)
            im.save(gdir / f"{i:02d}.png")
            inputs += ["-loop", "1", "-framerate", "30", "-i", f"graphics/{i:02d}.png"]
            w, h, chain = im.width, im.height, "setsar=1"
        x, y = X + (bw - w) // 2, Y + (bh - h) // 2
        if s["layout"] == "full":
            x = y = 0
        if s["layout"] == "card" and face and y + h > face[0] + 20:
            notes.append(f"graphic {s['n']} covers the speaker's face at {a:.1f} s: use explain, or a wider image")
        mo, q = s["motion"], f"pow(1-min(1,(t-{a:.3f})/0.25),2)"
        ox = f"{x}+{W - x}*{q}" if mo == "slide_left" else f"{x}-{x + w}*{q}" if mo == "slide_right" else str(x)
        oy = f"{y}+50*{q}" if mo == "rise" else str(y)
        fade = ",fade=t=in:st=0:d=0.18:alpha=1" if mo in ("rise", "fade") else ""
        fc.append(f"[{n}:v]{chain},format=yuva420p,trim=0:{d:.3f},setpts=PTS-STARTPTS{fade},setpts=PTS+{a:.3f}/TB[g{i}]")
        fc.append(f"[{cur}][g{i}]overlay=x='{ox}':y='{oy}':eof_action=pass:enable='between(t,{a:.3f},{b - 0.01:.3f})'[y{i}]")
        cur, n = f"y{i}", n + 1
    fc.append(f"[{cur}]format=yuv420p[vout]")
    (work / "graphics.txt").write_text(";\n".join(fc), encoding="utf8")
    run([ffmpeg, "-y", "-v", "error"] + inputs + ["-/filter_complex", "graphics.txt", "-map", "[vout]", "-map", "0:a", "-c:v", "libx264"] + enc
        + ["-pix_fmt", "yuv420p"] + bt709 + ["-c:a", "copy", "-t", f"{probe(work / base)['duration']:.3f}", out], cwd=str(work))
    return [(a, b, CAP_MARGIN) for a, b in ex], notes


def checks(spans, plan, total, brand):
    """Two rows for the report: does the picture keep changing, and may we use what's in it?"""
    marks = [0.0, total] + [p["out_start"] for p in plan[1:]] + [t for s in spans for t in (s["a"], s["b"], *(s.get("cues") or []), *(a["t"] for a in s.get("acts", [])))]
    marks = sorted({round(min(m, total), 2) for m in marks})
    gap, at = max((b - a, a) for a, b in zip(marks, marks[1:]))
    limit = brand.get("max_still")
    rows = []
    if limit:
        rows.append(("Picture keeps changing", gap <= limit, f"longest stretch with nothing new: {gap:.1f} s from {at:.1f} s (this style aims for {limit} s)"))
    if spans:
        bad = sorted({s["n"] for s in spans if s["g"].get("file") and (not s["g"].get("source") or s["g"].get("rights") not in RIGHTS)})
        rows.append(("Graphics: source and rights", not bad, "all noted" if not bad else f"graphic {', '.join(map(str, bad))}: add source, and rights ({', '.join(RIGHTS)})"))
    return rows
