"""Threadline AI editor v1.2 (11 Dec 2026).

One scripted piece, several raw takes in -> one 9:16 edit out, plus a take report and auto-QA.

  python -I scripts/editor/edit.py SCRIPT.md TAKE1.mp4 [TAKE2.mp4 ...] --out runs/edits/M3
         [--broll FILE --broll-lines L4-L9 --layout split|pip] [--overlays overlays.json]
         [--plan-only] [--preview] [--mockup] [--brand brand.json] [--plan edl.json]
         [--style simple] [--graphics graphics.json]

v1.2: plan-first (PLAN.md), per-client brand.json, active-word caption highlight, punch-in on alternate lines,
clean.mp4 kept for platform versions (versions.py), cuts.jpg frame check, fast --preview, NOTES.md project log.

Steps
 1. Parse the script table (| L1 | line | ...) and the "On-screen and visuals" bullets.
 2. Per take: mono audio; Gemini locates every attempt at every script line (start/end, words spoken, clean,
    complete, delivery 1-5, issues). ffmpeg silencedetect gives real silence edges.
 3. Best clean delivery of each line across all takes; cut points snapped into silences; long pauses inside a
    line tightened.
 4. Word timings: one Gemini call on the chosen lines gives per-word times, so captions land on the words.
 5. Render 1080x1920: trim + concat, -14 LUFS, captions + on-screen text (ASS). Layouts for the b-roll range:
    split = face top / b-roll bottom (M3 tally sheet); pip = b-roll full width + round face bubble (M7 screen).
 6. Auto-QA against the measurable parts of the 12-point standard. Writes edit.mp4, captions.srt, overlays.json,
    edl.json, words.json, REPORT.md.

Spend: about $0.01 per take plus one small call for word timings. Key from .env.research.local. Output in runs/.
"""
import argparse, hashlib, json, os, re, shutil, site, subprocess, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.append(site.getusersitepackages())  # python -I leaves this out, and Pillow lives there
import gem  # noqa: E402
import graphics as gfx  # noqa: E402
import studio  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
MODEL = gem.MODEL
FF_DIR = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe"
BANNED = ["viral", "10x", "guaranteed", "guarantee", "ai-powered", "unlock", "leverage", "revolutionise", "revolutionize",
          "synergy", "cutting-edge", "game-changing", "supercharge", "content at scale", "monthly"]


def find_bin(name):
    for p in FF_DIR.glob(f"*/bin/{name}.exe"):
        return str(p)
    return name


FFMPEG, FFPROBE = find_bin("ffmpeg"), find_bin("ffprobe")


def load_env():
    f = ROOT / ".env.research.local"
    if f.exists():
        for line in f.read_text(encoding="utf8").splitlines():
            if "=" in line and not line.startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"'))


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf8", errors="replace", **kw)
    if r.returncode != 0:
        raise RuntimeError(f"command failed: {' '.join(map(str, cmd[:6]))} ...\n{r.stderr[-1500:]}")
    return r


def log_spend(work, what, cost):
    with (Path(work) / "spend.log").open("a", encoding="utf8") as f:
        f.write(f"{time.strftime('%Y-%m-%d %H:%M')} {what} ${cost}\n")


# ---------- 1. script parsing ----------
def parse_script(path):
    text = Path(path).read_text(encoding="utf8")
    lines = [{"id": m.group(1), "text": m.group(2).strip()}
             for m in re.finditer(r"^\|\s*(L\d+)\s*\|\s*(.+?)\s*\|", text, re.M)]
    overlays = []
    sec = re.search(r"^## On-screen[^\n]*\n(.*?)(?=^## )", text, re.M | re.S)
    if sec:
        for m in re.finditer(r"^- \*\*(L\d+(?:[–-]L?\d+)?|0 s)[^*]*:\*\*\s*(.*?)(?=^- \*\*|\Z)", sec.group(1), re.M | re.S):
            label, body = m.group(1), m.group(2)
            start = "L1" if label == "0 s" else re.match(r"L\d+", label).group(0)
            tag = re.search(r"tag \*\*(.+?)\*\*", body)
            if tag:  # a persistent label, e.g. "EXAMPLE · ...", kept on screen to the line the script names
                until = re.search(r"(?:to|until)\s+L(\d+)", body[tag.end():])
                overlays.append({"from": start, "to": f"L{until.group(1)}" if until else None, "text": tag.group(1).strip().rstrip("."), "style": "Tag"})
                body = body[:tag.start()] + body[tag.end():]
            bold = re.findall(r"\*\*(.+?)\*\*", body)
            if not bold:
                continue
            rng = re.match(r"L(\d+)[–-]L?(\d+)", label)
            overlays.append({"from": start, "to": f"L{rng.group(2)}" if rng else None,
                             "text": " / ".join(b.strip().rstrip(".") for b in bold[:4])})
    return lines, overlays


# ---------- 2. per-take analysis ----------
def probe(path):
    r = run([FFPROBE, "-v", "error", "-show_entries", "stream=codec_type,width,height,codec_name,pix_fmt,color_transfer:format=duration",
             "-of", "json", str(path)])
    d = json.loads(r.stdout)
    v = next((s for s in d["streams"] if s["codec_type"] == "video"), None)
    return {"duration": float(d["format"]["duration"]), "w": v and v["width"], "h": v and v["height"],
            "vcodec": v and v.get("codec_name"), "pix": v and v.get("pix_fmt"),
            "hdr": bool(v) and v.get("color_transfer") in ("arib-std-b67", "smpte2084")}


# iPhones film in HDR by default. Squeezed straight to normal video it looks washed out, so convert it first.
HDR_TO_SDR = ("zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,"
              "zscale=t=bt709:m=bt709:r=tv,format=yuv420p,")
BT709 = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]


def silences(path, noise="-32dB", dur=0.18):
    r = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path), "-af", f"silencedetect=noise={noise}:d={dur}",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf8", errors="replace")
    out, cur = [], None
    for line in r.stderr.splitlines():
        if "silence_start" in line:
            cur = float(line.split("silence_start:")[1].split()[0])
        elif "silence_end" in line and cur is not None:
            out.append((max(0.0, cur), float(line.split("silence_end:")[1].split()[0])))
            cur = None
    return out


PROMPT = """You are an assistant video editor. The audio is one raw take of a founder recording a short-form video script.
The take may contain several attempts at some lines, false starts, stumbles, a spoken slate ("M3, take 2"), off-script chat and silence.
Script lines (id: text):
{lines}

For EVERY script line, list EVERY attempt at it in the audio. Return JSON only:
{{"attempts": [{{"line": "L1", "start": seconds, "end": seconds, "spoken": "exact words spoken in this attempt",
   "complete": true/false (all the meaning of the line delivered), "clean": true/false (no stumble, restart, filler or cut-off),
   "delivery": 1-5 (energy, clarity, conviction; 5 = would publish), "issues": "short note or empty"}}],
 "take_notes": {{"energy": 1-5, "pace_wpm": number, "eye_line_or_tone_notes": "", "top_fix_for_next_take": ""}}}}
Times are seconds from the start of the audio, to 0.1 s. start = first word begins, end = last word ends. Be precise.
Never include the slate in an attempt. Small wording differences from the script are fine if the meaning is kept; note them in issues."""


def analyse_take(i, take, lines, work):
    info = probe(take)
    audio = work / f"take{i}.flac"  # not MP3: that shifts the sound by up to 70 ms, and cuts are measured on it
    if not audio.exists():
        run([FFMPEG, "-y", "-v", "error", "-i", str(take), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "flac", str(audio)])
    cache = work / f"take{i}.gemini.json"
    if cache.exists():
        res, cost = json.loads(cache.read_text(encoding="utf8")), 0.0  # already paid on the first run
    else:
        res, cost = gem.call([gem.media_part(audio, "audio/flac"),
                              {"text": PROMPT.format(lines="\n".join(f"{l['id']}: {l['text']}" for l in lines))}])
        cache.write_text(json.dumps(res, indent=1, ensure_ascii=False), encoding="utf8")
        log_spend(work, f"take{i}", cost)
    return {"index": i, "path": str(take), "info": info, "silences": silences(audio), "gemini": res, "cost": cost}


# ---------- 3. choose + snap ----------
def snap(t, sil, side, window=0.6):
    """side='start': move into the silence just before speech; 'end': into the silence just after."""
    for s0, s1 in sil:  # Gemini put the point inside a silence: move to the speech edge of that silence
        if s0 - 0.05 <= t <= s1 + 0.05 and (s1 - s0) > 0.3:
            return max(s0, s1 - 0.10) if side == "start" else min(s1, s0 + 0.14)
    best = None
    for s0, s1 in sil:
        edge = s1 if side == "start" else s0
        if abs(edge - t) <= window and (best is None or abs(edge - t) < abs(best[0] - t)):
            best = (edge, s0, s1)
    if not best:
        return t - 0.12 if side == "start" else t + 0.15
    edge, s0, s1 = best
    return max(s0, edge - 0.10) if side == "start" else min(s1, edge + 0.14)


def tighten(s, e, sil, max_gap=0.45, keep=0.18):
    """Split [s, e] around long pauses inside the line, keeping `keep` seconds of each pause."""
    pieces, cur = [], s
    for s0, s1 in sil:
        if s0 > s + 0.25 and s1 < e - 0.25 and (s1 - s0) > max_gap:
            pieces.append([round(cur, 3), round(s0 + keep / 2, 3)])
            cur = s1 - keep / 2
    pieces.append([round(cur, 3), round(e, 3)])
    return pieces


def choose(lines, takes):
    plan, missing = [], []
    for l in lines:
        cands = []
        for t in takes:
            for a in t["gemini"].get("attempts", []):
                if a.get("line") == l["id"] and (a.get("end") or 0) > (a.get("start") or 0):
                    score = (2 if a.get("complete") else 0) + (2 if a.get("clean") else 0) + (a.get("delivery") or 0) / 5
                    cands.append((score, t["index"], a.get("start"), t, a))
        if not cands:
            missing.append(l["id"]); continue
        _, _, _, t, a = max(cands, key=lambda c: (c[0], c[1], c[2]))  # ties -> later take, later attempt
        s = max(0.0, snap(a["start"], t["silences"], "start"))
        e = min(t["info"]["duration"], snap(a["end"], t["silences"], "end"))
        plan.append({"line": l["id"], "script": l["text"], "take": t["index"], "src": t["path"],
                     "start": round(s, 3), "end": round(e, 3), "pieces": tighten(s, e, t["silences"]),
                     "spoken": a.get("spoken", l["text"]), "clean": a.get("clean"), "complete": a.get("complete"),
                     "delivery": a.get("delivery"), "issues": a.get("issues", ""), "alternatives": len(cands) - 1})
    return plan, missing


def timeline(plan):
    """Pieces start and last a whole number of frames, or the captions drift later with every cut (97 ms after 30)."""
    t = 0.0
    for p in plan:
        p["pieces"] = [[round(round(a * 30) / 30, 4), round((round(a * 30) + max(1, round((b - a) * 30))) / 30, 4)] for a, b in p["pieces"]]
        p["out_start"] = round(t, 3); t += sum(b - a for a, b in p["pieces"]); p["out_end"] = round(t, 3)
    return t


# ---------- 4. word timings ----------
WORDS_PROMPT = """Each audio clip below is one spoken line, labelled with its id. For every clip return every spoken word with its
start and end time in seconds from the start of THAT clip, to 0.05 s. Return JSON only:
{"lines": [{"line": "L1", "words": [{"w": "Your", "s": 0.12, "e": 0.30}]}]}
Keep the words exactly as spoken, with punctuation attached to the word before it."""


def word_times(plan, work):
    cache = work / "words.json"
    key = [[p["line"], p["src"], p["pieces"]] for p in plan]
    if cache.exists():
        c = json.loads(cache.read_text(encoding="utf8"))
        if c.get("key") == key:
            return c["lines"], 0.0
    parts = []
    for p in plan:
        clip = work / f"line_{p['line']}.flac"
        sel = "+".join(f"between(t,{a},{b})" for a, b in p["pieces"])
        run([FFMPEG, "-y", "-v", "error", "-i", p["src"], "-vn", "-af", f"aselect='{sel}',asetpts=N/SR/TB",
             "-ac", "1", "-ar", "16000", "-c:a", "flac", str(clip)])
        parts += [{"text": f"Clip {p['line']}:"}, gem.media_part(clip, "audio/flac")]
    try:
        res, cost = gem.call(parts + [{"text": WORDS_PROMPT}])
    except RuntimeError as e:
        print(f"word timings unavailable ({e}); falling back to syllable timing")
        return {}, 0.0
    lines = {d["line"]: d.get("words", []) for d in res.get("lines", [])}
    cache.write_text(json.dumps({"key": key, "lines": lines}, indent=1, ensure_ascii=False), encoding="utf8")
    log_spend(work, "word-timings", cost)
    return lines, cost


FILLER = re.compile(r"^(um+|uh+|uhm+|erm+|er|ah|mm+|hmm+)$")


def quiet_points(src):
    """A function that moves a cut to the quietest 5 ms within 60 ms, so joins don't click or clip a word."""
    import array
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", str(src), "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout
    s = array.array("h", raw[: len(raw) // 2 * 2])

    def quiet(t):
        best = None
        for k in range(-12, 13):
            i = int((t + k * 0.005) * 16000)
            if i < 0 or i + 80 > len(s):
                continue
            e = sum(x * x for x in s[i:i + 80]) + abs(k)  # nearest wins a tie
            if best is None or e < best[0]:
                best = (e, (i + 40) / 16000)
        return best[1] if best else t
    return quiet


def cut_fillers(p, words, quiet=lambda t: t):
    """Take ums and doubled words out of the picture, the sound and the captions. p has one source and its own pieces."""
    clean = lambda w: re.sub(r"[^a-z']", "", w["w"].lower())  # noqa: E731
    ws = [w for w in words if isinstance(w.get("s"), (int, float)) and isinstance(w.get("e"), (int, float))]
    if len(ws) != len(words):
        return words, 0
    drop = [i for i, w in enumerate(ws) if FILLER.match(clean(w)) or
            (i + 1 < len(ws) and len(clean(w)) > 1 and clean(w) == clean(ws[i + 1]) and ws[i + 1]["s"] - w["e"] < 0.4 and clean(w) not in ("that", "had", "very", "really"))]
    spans = []
    for i in drop:
        a = ws[i]["s"] if i == 0 else max(ws[i - 1]["e"], ws[i]["s"] - 0.08)
        b = ws[i + 1]["s"] - 0.02 if i + 1 < len(ws) else ws[i]["e"]
        if b - a >= 0.12:
            spans.append((a, b, i))
    if not spans:
        return words, 0
    gone = {i for _, _, i in spans}
    pieces, t, taken = [], 0.0, 0.0
    for x, y in p["pieces"]:  # out time -> source time, piece by piece
        cur = x
        for a, b, _ in spans:
            sa, sb = x + a - t, x + b - t
            if sb > x and sa < y:
                sa, sb = quiet(sa) if sa > x else sa, quiet(sb) if sb < y else sb
                if sb <= sa:
                    continue
                taken += min(sb, y) - max(sa, x)
                if sa - cur > 0.05:
                    pieces.append([round(cur, 3), round(sa, 3)])
                cur = max(cur, sb)
        if y - cur > 0.05:
            pieces.append([round(cur, 3), round(y, 3)])
        t += y - x
    p["pieces"] = pieces
    out = []
    for i, w in enumerate(ws):
        if i not in gone:
            back = sum(min(b, w["s"]) - a for a, b, _ in spans if a < w["s"])
            out.append({**w, "s": round(max(0, w["s"] - back), 3), "e": round(max(0, w["e"] - back), 3)})
    p["spoken"] = " ".join(w["w"] for w in out)
    return out, len(gone)


# ---------- 5. render ----------
def ass_time(t):
    h, rem = divmod(max(t, 0), 3600); m, s = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def srt_time(t):
    t = max(t, 0); ms = int(round(t * 1000))
    h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def text_width(brand):
    """Pixel width of caption text, so three long words never run off the screen."""
    try:
        from PIL import ImageFont
        font = ImageFont.truetype("arialbd.ttf", brand["caption_size"])
    except Exception:
        return lambda t: len(t) * brand["caption_size"] * 0.68
    return lambda t: font.getlength(t.upper() if brand["uppercase"] else t)


def caption_groups(p, words, max_words=3, width=None, limit=900):
    """Groups of up to 3 words, broken at punctuation or when the line gets too wide. Uses real word times when present."""
    span = max(p["out_end"] - p["out_start"], 0.2)
    ws = [w for w in (words or []) if isinstance(w, dict) and w.get("w")]
    timed = bool(ws) and all(isinstance(w.get("s"), (int, float)) for w in ws)
    if not timed:
        toks = re.findall(r"\S+", p["spoken"])
        wt = [max(1, len(re.sub(r"\W", "", w)) // 3 + 1) for w in toks]
        tot, acc, ws = sum(wt) or 1, 0.0, []
        for tok, x in zip(toks, wt):
            ws.append({"w": tok, "s": span * acc / tot, "e": span * (acc + x) / tot}); acc += x
    groups, cur = [], []
    for w in ws:
        if cur and width and width(" ".join(x["w"] for x in cur) + " " + w["w"]) > limit:
            groups.append(cur); cur = []
        cur.append(w)
        if len(cur) >= max_words or re.search(r"[.,:;?!]$", w["w"]):
            groups.append(cur); cur = []
    if cur:
        groups.append(cur)
    out = []
    for i, g in enumerate(groups):
        a = p["out_start"] + min(max(g[0]["s"], 0), span)
        nxt = p["out_start"] + min(max(groups[i + 1][0]["s"], 0), span) if i + 1 < len(groups) else p["out_end"]
        ws_rel = [(min(max(w["s"], 0), span),) for w in g]  # word starts relative to the line, for highlighting
        out.append([a, nxt, " ".join(w["w"] for w in g), ws_rel])
    end = p["out_end"]
    for g in reversed(out):  # never two at once: overlapping captions push each other up the screen
        g[1] = end; g[0] = end = max(min(g[0], end - 0.12), p["out_start"])
    return [tuple(g) for g in out], timed


BRAND = {  # per-client look; override with --brand brand.json (any subset of these keys)
    "font": "Arial", "caption_size": 74, "uppercase": True, "max_words": 3,
    "text": "#FFFFFF", "outline": "#000000", "highlight": "#F2C14E",  # highlight = the word being spoken
    "highlight_active": True, "punch_in": True, "punch_zoom": 1.08,
    "tag_bg": "#000000", "top_bg": "#FFFFFF", "top_text": "#000000", "fontsdir": None,
}


STYLES = Path(__file__).resolve().parent / "styles"


def load_brand(path=None, style=None):
    """Our defaults, then the named style, then the client's own brand on top."""
    b = dict(BRAND)
    if style:
        f = STYLES / f"{style}.json"
        if not f.exists():
            raise SystemExit(f"no style called {style}. There is: {', '.join(sorted(x.stem for x in STYLES.glob('*.json')))}")
        b.update(json.loads(f.read_text(encoding="utf8")), style=style)
    if path:
        b.update(json.loads(Path(path).read_text(encoding="utf8")))
    return b


def ass_colour(hexc, alpha=0):
    h = hexc.lstrip("#")
    return f"&H{alpha:02X}{h[4:6]}{h[2:4]}{h[0:2]}".upper()


def build_ass(plan, overlays, words, work, broll_range, layout, res=(1080, 1920), brand=None, name="subs.ass", cap_spans=()):
    """cap_spans = [(start, end, margin)]: where graphics move the captions."""
    b = brand or BRAND
    W, H = res; k = H / 1920
    capv = {"face": b.get("cap_margin", 520), "split": b.get("seam", 960), "pip": 600}
    fs = int(b["caption_size"] * min(1, W / 1080)); f = b["font"]
    txt_c, out_c = ass_colour(b["text"]), ass_colour(b["outline"])
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,{f},{fs},{txt_c},{txt_c},{out_c},&H64000000,1,0,0,0,100,100,0,0,1,5,2,2,80,80,{int(capv['face'] * k)},1
Style: CapB,{f},{fs - 4},{txt_c},{txt_c},{out_c},&H64000000,1,0,0,0,100,100,0,0,1,5,2,2,80,80,{int((capv[layout] if layout != 'face' else capv['face']) * k)},1
Style: Tag,{f},34,&H00FFFFFF,&H00FFFFFF,{ass_colour(b['tag_bg'])},&H96000000,1,0,0,0,100,100,1,0,3,10,0,7,60,60,{int(96 * k)},1
Style: Top,{f},{b.get("top_size", 56)},{ass_colour(b['top_text'])},{ass_colour(b['top_text'])},{ass_colour(b['top_bg'])},{ass_colour(b['top_bg'])},1,0,0,0,100,100,0,0,3,18,0,8,70,70,{int(170 * k)},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev, srt, n, timed_lines = [], [], 1, 0
    hl = "{\\c" + ass_colour(b["highlight"]) + "}"
    starts = {p["line"]: p["out_start"] for p in plan}
    for p in plan:
        groups, timed = caption_groups(p, words.get(p["line"]), b["max_words"], text_width(b), W - 180)
        timed_lines += timed
        for a, bb, txt, ws in groups:
            style = "CapB" if broll_range and broll_range[0] <= a < broll_range[1] else "Cap"
            mv = next((int(m * k) for x, y, m in cap_spans if x <= (a + bb) / 2 < y), 0)
            toks = [w.replace("{", "(").replace("}", ")") for w in txt.split()]
            if b["uppercase"]:
                toks = [t.upper() for t in toks]
            if b["highlight_active"] and timed and len(ws) == len(toks) and len(toks) > 1:
                # One event per word: the word being spoken is coloured, the rest stay white.
                for j in range(len(toks)):
                    s = a if j == 0 else min(max(a, p["out_start"] + ws[j][0]), bb)
                    e = bb if j == len(toks) - 1 else min(max(s, p["out_start"] + ws[j + 1][0]), bb)
                    if e - s < 0.01:
                        continue
                    line = " ".join((hl + t + "{\\r}") if i == j else t for i, t in enumerate(toks))
                    ev.append(f"Dialogue: 1,{ass_time(s)},{ass_time(e)},{style},,0,0,{mv},,{line}")
            else:
                ev.append(f"Dialogue: 1,{ass_time(a)},{ass_time(bb)},{style},,0,0,{mv},,{' '.join(toks)}")
            srt.append(f"{n}\n{srt_time(a)} --> {srt_time(bb)}\n{txt}\n"); n += 1
    total = plan[-1]["out_end"] if plan else 0
    shown = []
    for i, o in enumerate(overlays):
        if o["from"] not in starts:
            continue
        if o.get("style") == "Tag":
            a = starts[o["from"]]
            b = next((p["out_end"] for p in plan if p["line"] == o.get("to")), total)
            ev.append(f"Dialogue: 3,{ass_time(a)},{ass_time(b)},Tag,,0,0,0,,{o['text'].replace('{', '(').replace('}', ')')}")
            shown.append((a, b, o["text"])); continue
        a = starts[o["from"]]
        if o.get("to") and o["to"] in starts:
            b = next(p["out_end"] for p in plan if p["line"] == o["to"])
        else:
            nxt = [starts[x["from"]] for x in overlays[i + 1:] if x["from"] in starts and starts[x["from"]] > a and not x.get("to") and x.get("style") != "Tag"]
            b = min(nxt) if nxt else total
        if o.get("until_s"):
            b = min(b, a + float(o["until_s"]))
        txt = o["text"].replace("{", "(").replace("}", ")")
        ev.append(f"Dialogue: 2,{ass_time(a)},{ass_time(b)},Top,,0,0,0,,{txt}")
        shown.append((a, b, o["text"]))
    (work / name).write_text(head + "\n".join(ev) + "\n", encoding="utf8")
    (work / "captions.srt").write_text("\n".join(srt), encoding="utf8")
    return timed_lines, shown


def render(plan, overlays, words, work, broll=None, broll_lines=("L1", "L99"), layout="split", brand=None, preview=False,
           captions_split=None, graphics=None):
    """captions_split = (start, end): the picture is already stacked there, so captions go on the seam."""
    b_ = brand or BRAND
    t = timeline(plan)
    srcs = sorted({p["src"] for p in plan})
    inputs = []
    for s in srcs:
        inputs += ["-i", s]
    idx = {s: i for i, s in enumerate(srcs)}
    infos = [probe(s) for s in srcs]
    has_video = all(i["w"] for i in infos)
    fc, cat = [], []
    # Punch-in: every other LINE is framed 8% tighter. It hides the jump between takes and resets attention.
    segs = [(idx[p["src"]], a, b, li % 2 == 1 and b_["punch_in"]) for li, p in enumerate(plan) for a, b in p["pieces"]]
    z = b_["punch_zoom"]; zw, zh = int(1080 * z) // 2 * 2, int(1920 * z) // 2 * 2
    for k, (i, a, b, punch) in enumerate(segs):
        if has_video:
            zoom = f",scale={zw}:{zh},crop=1080:1920:{(zw - 1080) // 2}:{int((zh - 1920) * 0.35)}" if punch else ""
            fc.append(f"[{i}:v]trim={a}:{b},setpts=PTS-STARTPTS,{HDR_TO_SDR if infos[i]['hdr'] else ''}"
                      f"scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920{zoom},setsar=1,fps=30[v{k}]")
        fc.append(f"[{i}:a]atrim={a}:{b},asetpts=PTS-STARTPTS,"
                  f"afade=t=in:st=0:d=0.03,afade=t=out:st={max(0, b - a - 0.04):.3f}:d=0.04[a{k}]")
        cat += [f"[v{k}]", f"[a{k}]"] if has_video else [f"[a{k}]"]
    n = len(segs)
    if has_video:
        fc.append("".join(cat) + f"concat=n={n}:v=1:a=1[vc][ac]")
    else:
        fc.append(f"color=c=0x1e1e1e:s=1080x1920:r=30:d={t:.3f}[vc]")
        fc.append("".join(cat) + f"concat=n={n}:v=0:a=1[ac]")
    vlabel, rng = "vc", None
    if broll:
        a = next((p["out_start"] for p in plan if p["line"] == broll_lines[0]), 0)
        b = next((p["out_end"] for p in plan if p["line"] == broll_lines[1]), t)
        rng = (a, b); d = max(b - a, 0.5)
        bi = len(srcs); inputs += ["-i", str(broll)]
        bd = probe(broll)["duration"]
        # Stretch or squeeze the b-roll pass to fit the range exactly (it was filmed separately, not in sync).
        stretch = d / bd if bd > 0 else 1
        if layout == "split":
            fc.append(f"[{bi}:v]setpts={stretch:.5f}*(PTS-STARTPTS),scale=1080:960:force_original_aspect_ratio=increase,"
                      f"crop=1080:960,setsar=1,fps=30,trim=0:{d:.3f},setpts=PTS-STARTPTS+{a:.3f}/TB[bro]")
            fc.append("[vc]split[vfull][vt0];[vt0]crop=1080:960:0:300[vtop]")
            fc.append(f"color=c=black:s=1080x1920:r=30:d={t:.3f}[bg];[bg][vtop]overlay=0:0[t1];"
                      f"[t1][bro]overlay=0:960:eof_action=pass[splitv]")
            fc.append(f"[vfull][splitv]overlay=0:0:enable='between(t,{a:.3f},{b:.3f})'[vs]")
        else:  # pip: b-roll full width on a dark ground, round face bubble bottom-left
            fc.append(f"[{bi}:v]setpts={stretch:.5f}*(PTS-STARTPTS),scale=1040:1100:force_original_aspect_ratio=decrease,"
                      f"setsar=1,fps=30,trim=0:{d:.3f},setpts=PTS-STARTPTS+{a:.3f}/TB[bro]")
            fc.append("[vc]split[vfull][vb0];[vb0]crop=1080:1080:0:200,scale=400:400,format=yuva444p,"
                      "geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='if(lt(hypot(X-200,Y-200),196),255,0)'[bub]")
            fc.append(f"color=c=0x15181d:s=1080x1920:r=30:d={t:.3f}[bg];[bg][bro]overlay=(W-w)/2:330:eof_action=pass[p1];"
                      f"[p1][bub]overlay=50:1440[pipv]")
            fc.append(f"[vfull][pipv]overlay=0:0:enable='between(t,{a:.3f},{b:.3f})'[vs]")
        vlabel = "vs"
    lay = layout if broll else "face"
    if captions_split and not broll:
        rng, lay = captions_split, "split"
    timed_lines, shown = build_ass(plan, overlays, words, work, rng, lay, brand=b_)
    # Two passes: clean.mp4 (no text, kept for platform versions) then edit.mp4 (captions burned in).
    fc.append(f"[{vlabel}]null[vout]")
    fc.append("[ac]aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]")
    (work / "filter.txt").write_text(";\n".join(fc), encoding="utf8")
    enc = ["-preset", "ultrafast", "-crf", "28"] if preview else ["-preset", "medium", "-crf", "17"]
    spans = gfx.resolve(graphics, plan, words, b_) if graphics else []
    is_studio = b_.get("engine") == "studio"
    first = "base.mp4" if spans or is_studio else "clean.mp4"
    run([FFMPEG, "-y", "-v", "error"] + inputs + ["-/filter_complex", "filter.txt", "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264"] + (["-preset", "fast", "-crf", "11"] if first == "base.mp4" and not preview else enc) + ["-pix_fmt", "yuv420p"] + BT709
        + ["-c:a", "aac", "-b:a", "192k", first], cwd=str(work))
    cap_spans, gnotes = [], []
    if is_studio:
        (work / "wide.mp4").unlink(missing_ok=True)
        if has_video and all(i["w"] > i["h"] for i in infos):  # filmed landscape: keep the whole width for the speaker's card
            wf = [f"[{i}:v]trim={a}:{b},setpts=PTS-STARTPTS,{HDR_TO_SDR if infos[i]['hdr'] else ''}scale=-2:1080,setsar=1,fps=30[w{k}]" for k, (i, a, b, _) in enumerate(segs)]
            wf.append("".join(f"[w{k}]" for k in range(n)) + f"concat=n={n}:v=1:a=0[wo]")
            (work / "wide.txt").write_text(";\n".join(wf), encoding="utf8")
            run([FFMPEG, "-y", "-v", "error"] + inputs + ["-/filter_complex", "wide.txt", "-map", "[wo]", "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "12", "-pix_fmt", "yuv420p"] + BT709 + ["wide.mp4"], cwd=str(work))
        gnotes = studio.apply(work, first, "clean.mp4", spans, plan, words, overlays, b_, preview, enc, BT709, FFMPEG, run, probe, HDR_TO_SDR)
        lay = "studio"  # words and titles are already in the picture: only EXAMPLE tags are still to burn on
        ass = (work / "subs.ass").read_text(encoding="utf8").splitlines()
        (work / "subs.ass").write_text("\n".join(x for x in ass if not x.startswith("Dialogue:") or ",Tag," in x) + "\n", encoding="utf8")
    elif spans:
        cap_spans, gnotes = gfx.apply(work, first, "clean.mp4", spans, b_, enc, BT709, FFMPEG, run, probe, HDR_TO_SDR)
        build_ass(plan, overlays, words, work, rng, lay, brand=b_, cap_spans=cap_spans)
        lay = "graphics" if lay == "face" else lay
    out = "edit_preview.mp4" if preview else "edit.mp4"
    burn(work, "clean.mp4", "subs.ass", out, b_, scale="540:960" if preview else None, preview=preview)
    (work / "meta.json").write_text(json.dumps({"layout": lay, "broll_range": rng, "total": t, "cap_spans": cap_spans, "style": b_.get("style"),
         "graphics": [{"n": s["n"], "a": s["a"], "b": s["b"], "layout": s["layout"], "what": Path(s["g"]["file"]).name if s["g"].get("file") else s["g"].get("type") or s["g"]["back"]} for s in spans],
         "graphic_notes": gnotes}), encoding="utf8")
    board(plan, spans, work, out)
    if has_video and not preview:
        cut_sheet(plan, work)
    return t, timed_lines, shown


def burn(work, src, ass, out, brand, scale=None, pre=None, preview=False):
    """Burn an ASS file onto a video. pre = filters applied before the captions (e.g. crop/pad for 4:5)."""
    vf = ",".join(x for x in [pre, "subtitles=" + ass + (f":fontsdir='{brand['fontsdir']}'" if brand.get("fontsdir") else ""),
                              f"scale={scale}" if scale else None] if x)
    enc = ["-preset", "ultrafast", "-crf", "28"] if preview else ["-preset", "medium", "-crf", "19"]
    run([FFMPEG, "-y", "-v", "error", "-i", src, "-vf", vf, "-c:v", "libx264"] + enc +
        ["-pix_fmt", "yuv420p"] + BT709 + ["-c:a", "copy", "-movflags", "+faststart", out], cwd=str(work))


def board(plan, spans, work, video):
    """board.jpg: one frame per line and one per graphic, in order. The quick look before anyone watches the video."""
    marks = sorted([((p["out_start"] + p["out_end"]) / 2, p["line"]) for p in plan if not any(s["a"] <= (p["out_start"] + p["out_end"]) / 2 < s["b"] for s in spans)]
                   + [(max(s["b"] - 0.35, s["a"]) if s["layout"] == "studio" else min(s["a"] + 0.6, (s["a"] + s["b"]) / 2 + 0.1), f"graphic {s['n']}") for s in spans])[:40]
    d = work / "board"; d.mkdir(exist_ok=True)
    for f in d.glob("*.jpg"):
        f.unlink()
    for i, (t, name) in enumerate(marks, 1):
        run([FFMPEG, "-y", "-v", "error", "-ss", f"{t:.3f}", "-i", str(work / video), "-frames:v", "1", "-vf",
             f"scale=270:480,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='{t:.1f}s  {name}':x=6:y=6:fontcolor=white:fontsize=20:box=1:boxcolor=black@0.7:boxborderw=4", str(d / f"{i:03d}.jpg")])
    if marks:
        cols = min(len(marks), 6)
        run([FFMPEG, "-y", "-v", "error", "-i", str(d / "%03d.jpg"), "-vf", f"tile={cols}x{-(-len(marks) // cols)}:padding=6", "-frames:v", "1", str(work / "board.jpg")])


def keep_version(work):
    """review/v1.mp4, v2.mp4...: every finished render, so notes always belong to the version they were made on."""
    d = work / "review"; d.mkdir(exist_ok=True)
    log = d / "versions.json"
    seen = json.loads(log.read_text(encoding="utf8")) if log.exists() else []
    h = hashlib.sha256((work / "edit.mp4").read_bytes()).hexdigest()
    if not seen or seen[-1]["sha"] != h:
        n = len(seen) + 1
        shutil.copy(work / "edit.mp4", d / f"v{n}.mp4")
        lines = [{"line": p["line"], "a": p["out_start"], "b": p["out_end"], "text": p["spoken"]} for p in json.loads((work / "edl.json").read_text(encoding="utf8"))]
        seen.append({"v": n, "sha": h, "made": time.strftime("%Y-%m-%d %H:%M"), "lines": lines, "graphics": json.loads((work / "meta.json").read_text(encoding="utf8"))["graphics"]})
        log.write_text(json.dumps(seen, indent=1, ensure_ascii=False), encoding="utf8")
    return seen[-1]["v"]


def cut_sheet(plan, work):
    """A frame either side of every line change (cuts.jpg): check for jumps, blinks and mid-word cuts at a glance."""
    d = work / "cuts"; d.mkdir(exist_ok=True)
    for f in d.glob("*.jpg"):
        f.unlink()
    n = 0
    for p in plan[1:]:
        for dt in (-0.07, 0.07):
            n += 1
            run([FFMPEG, "-y", "-v", "error", "-ss", f"{max(0, p['out_start'] + dt):.3f}", "-i", str(work / "clean.mp4"),
                 "-frames:v", "1", "-vf", f"scale=216:384,drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':"
                 f"text='{('start ' if dt > 0 else 'before ') + p['line']}':x=6:y=6:fontcolor=white:fontsize=22:box=1:boxcolor=black@0.6", str(d / f"{n:03d}.jpg")])
    if n:
        cols = min(n, 8)
        run([FFMPEG, "-y", "-v", "error", "-i", str(d / "%03d.jpg"), "-vf", f"tile={cols}x{-(-n // cols)}", "-frames:v", "1",
             str(work / "cuts.jpg")])


# ---------- 6. auto-QA ----------
def auto_qa(plan, missing, work, total, timed_lines, shown):
    out = work / "edit.mp4"
    rows = []
    info = probe(out)
    rows.append(("11 Destination", info["w"] == 1080 and info["h"] == 1920 and info["vcodec"] == "h264" and info["pix"] == "yuv420p",
                 f"{info['w']}x{info['h']} {info['vcodec']} {info['pix']}, {info['duration']:.1f} s"))
    r = subprocess.run([FFMPEG, "-hide_banner", "-i", str(out), "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf8", errors="replace").stderr
    I = re.findall(r"I:\s+(-?[\d.]+) LUFS", r); TP = re.findall(r"Peak:\s+(-?[\d.]+) dBFS", r)
    li = float(I[-1]) if I else None; tp = float(TP[-1]) if TP else None
    rows.append(("7 Audio level", li is not None and -16.5 <= li <= -12.5 and (tp is None or tp <= -0.5),
                 f"integrated {li} LUFS (target -14), true peak {tp} dBFS"))
    dead = [(a, b) for a, b in silences(out, noise="-38dB", dur=0.7) if a > 0.3 and b < total - 0.3]
    rows.append(("5 No dead air", not dead, "none over 0.7 s" if not dead else "; ".join(f"{a:.1f}–{b:.1f} s" for a, b in dead)))
    first = plan[0]["out_start"] if plan else 0
    rows.append(("4 Starts straight in", first < 0.5 and not missing, f"first word at about {first:.2f} s; missing lines: {missing or 'none'}"))
    unclean = [p["line"] for p in plan if not p["clean"] or not p["complete"]]
    rows.append(("1 All lines clean and complete", not unclean and not missing, "unclean or incomplete: " + (", ".join(unclean) or "none")))
    changed = []
    for p in plan:
        a, b = (re.sub(r"[^a-z0-9 ]", "", re.sub(r"[-–/]", " ", x.lower())).split() for x in (p["script"], p["spoken"]))
        if a != b:
            changed.append(p["line"])
    rows.append(("2 Words match the script", not changed, "lines worded differently (check facts and meaning): " + (", ".join(changed) or "none")))
    text = " ".join(p["spoken"] for p in plan) + " " + " ".join(s for _, _, s in shown)
    hits = sorted({w for w in BANNED if re.search(rf"\b{re.escape(w)}\b", text, re.I)})
    rows.append(("3 Banned words / claims scan", not hits, "found: " + (", ".join(hits) or "none") + " (a human still checks claims)"))
    rows.append(("8 Captions word-timed", timed_lines == len(plan), f"{timed_lines}/{len(plan)} lines timed from the audio; the rest by syllable"))
    wpm = sum(len(p["spoken"].split()) for p in plan) / max(total, 1) * 60
    rows.append(("6 Pace", 130 <= wpm <= 200, f"{wpm:.0f} words per minute (aim 150–180)"))
    return rows


# ---------- 7. report ----------
def report(script, takes, plan, missing, total, elapsed, cost, work, qa, look=()):
    L = [f"# Edit report: {Path(script).name}", "",
         f"- Takes: {len(takes)} · output {total:.1f} s · Gemini ${cost:.3f} · processing {elapsed:.0f} s",
         f"- Missing lines: {', '.join(missing) if missing else 'none'}", ""]
    L += [f"- Look at: {x}" for x in look] + ([""] if look else [])
    if qa:
        L += ["## Auto-QA (measurable parts of the 12-point standard)", "| Check | Result | Detail |", "|---|---|---|"]
        L += [f"| {k} | {'PASS' if ok else 'CHECK'} | {d} |" for k, ok, d in qa]
        L += ["", "Still human-only: 1 meaning, 2 facts, 3 claims and permissions, 4 hook quality, 9 framing, 10 brand and voice, 12 sign-off.", ""]
    L += ["## Lines used", "| Line | Take | In→out (s) | Pauses cut | Clean | Complete | Delivery | Alts | Issues |",
          "|---|---|---|---|---|---|---|---|---|"]
    for p in plan:
        L.append(f"| {p['line']} | {p['take']} | {p['start']:.2f}→{p['end']:.2f} | {len(p['pieces']) - 1} | {p['clean']} | "
                 f"{p['complete']} | {p['delivery']} | {p['alternatives']} | {p['issues']} |")
    L += ["", "## Take notes (for the next recording)"]
    for t in takes:
        n = t["gemini"].get("take_notes", {})
        L.append(f"- **Take {t['index']}** ({Path(t['path']).name}, {t['info']['duration']:.0f} s): energy {n.get('energy')}, "
                 f"pace {n.get('pace_wpm')} wpm. {n.get('eye_line_or_tone_notes', '')} **Next take:** {n.get('top_fix_for_next_take', '')}")
    L += ["", "## Changing the edit",
          "- Look at `board.jpg` first: a frame for every line and graphic.",
          "- Leave notes on the video itself: `python -I scripts/editor/review.py <this folder>`.",
          "- Look at `cuts.jpg` too: one frame either side of every line change. Jumps, blinks and mid-word cuts show there.",
          "- Notes in plain English to Claude work best (\"L4 from take 1\", \"leave more air after L6\"); Claude edits the files below.",
          "- Platform versions (4:5 LinkedIn, 1:1, 16:9): `python -I scripts/editor/versions.py <this folder>`.",
          "- Cut points: edit `edl.json` (start/end/pieces per line) and re-run; Gemini results are cached, so re-runs are free.",
          "- On-screen text: edit `overlays.json` and re-run with `--overlays`.",
          "- Final polish: open `edit.mp4` in CapCut, or import `captions.srt`."]
    (work / "REPORT.md").write_text("\n".join(L) + "\n", encoding="utf8")


def write_plan(plan, missing, work, brand=None, graphics=None):
    """PLAN.md: what the edit will use, in plain words, before anything is rendered (approve or redirect)."""
    L = ["# Edit plan (approve before rendering)", "", f"Missing lines: {', '.join(missing) or 'none'}", "",
         "| Line | Take | Source in→out (s) | Pauses cut | Words that will be heard | Flags |", "|---|---|---|---|---|---|"]
    for p in plan:
        flags = ", ".join(x for x in ["not clean" if not p["clean"] else "", "incomplete" if not p["complete"] else "",
                                      p.get("issues") or ""] if x)
        L.append(f"| {p['line']} | {p['take']} | {p['start']:.2f}→{p['end']:.2f} | {len(p['pieces']) - 1} | {p['spoken']} | {flags} |")
    if brand and brand.get("style"):
        L += ["", f"**Style:** {brand['style']}{'' if brand.get('locked') else ' (draft, not locked yet)'}. {brand.get('about', '')}"]
    L += ["", "**Sound:** the voice at -14 LUFS" + (", with quiet effects on what moves (cue_sheet.md after a draft). No music." if (brand or {}).get("engine") == "studio" and brand.get("sfx", True) else ". No music, no effects.")]
    if graphics:
        L += ["", "## Graphics", "| # | Comes in on | What | Layout | Source | Rights |", "|---|---|---|---|---|---|"]
        for n, g in enumerate(graphics, 1):
            what = Path(g["file"]).name if g.get("file") else f"{g.get('type') or 'back to ' + g['back']}: {g.get('title') or g.get('text') or g.get('label') or ', '.join(i if isinstance(i, str) else str(i.get('label', '')) for i in g.get('items', []))}".replace("|", "/")
            on = f"{g['line']}, \"{g['word']}\"" if g.get("word") else f"{g['line']}" + (f" + {g['at']} s" if g.get("at") else "")
            L.append(f"| {n} | {on} | {what} | {'studio' if (brand or {}).get('engine') == 'studio' else g.get('layout') or (brand or {}).get('graphic_layout', 'card')} | "
                     f"{g.get('source') or ('made by us' if not g.get('file') else 'MISSING')} | {g.get('rights') or ('own' if not g.get('file') else 'MISSING')} |")
        L += ["", "Run with `--mockup` for `board.jpg`, a picture of every line and graphic, before the full render."]
    L += ["", "To change it, tell Claude in plain English (\"use take 1 for L4\", \"start L2 on 'most founders'\"), or edit",
          "`edl.json` and re-run with `--plan edl.json`. Re-runs are free: the analysis is cached."]
    (work / "PLAN.md").write_text("\n".join(L) + "\n", encoding="utf8")


def note(work, text):
    """NOTES.md: running project log, so any session (or a VA) can pick up where the last one stopped."""
    with (work / "NOTES.md").open("a", encoding="utf8") as f:
        f.write(f"- {time.strftime('%Y-%m-%d %H:%M')} {text}\n")


def edit(script, take_paths, out, overlays_path=None, broll=None, broll_lines="L1-L99", layout="split", review_only=False,
         plan_path=None, brand_path=None, preview=False, style=None, graphics_path=None):
    t0 = time.time(); load_env(); brand = load_brand(brand_path, style)
    work = Path(out); work.mkdir(parents=True, exist_ok=True)
    sibling = Path(script).with_suffix(".graphics.json")  # M3.md + M3.graphics.json
    graphics_path = graphics_path or (sibling if sibling.exists() else None)
    graphics = gfx.load(graphics_path, brand.get("engine") == "studio") if graphics_path else []
    lines, overlays = parse_script(script)
    if not lines:
        raise SystemExit("no script lines found (expected a table with | L1 | ... | rows)")
    if overlays_path:
        overlays = json.loads(Path(overlays_path).read_text(encoding="utf8"))
        (work / "overlays.json").write_text(json.dumps(overlays, indent=1, ensure_ascii=False), encoding="utf8")  # versions.py reads this
    elif not (work / "overlays.json").exists():
        (work / "overlays.json").write_text(json.dumps(overlays, indent=1, ensure_ascii=False), encoding="utf8")
    try:
        takes = [analyse_take(i + 1, Path(p).resolve(), lines, work) for i, p in enumerate(take_paths)]
        cost = sum(t["cost"] for t in takes)
        plan, missing = choose(lines, takes)
        if plan_path:  # hand-edited cut list
            plan = json.loads(Path(plan_path).read_text(encoding="utf8"))
        (work / "edl.json").write_text(json.dumps(plan, indent=1, ensure_ascii=False), encoding="utf8")
        write_plan(plan, missing, work, brand, graphics)
        (work / "brand.json").write_text(json.dumps(brand, indent=1), encoding="utf8")  # versions.py uses the same look
        total, qa = 0.0, []
        if not review_only and plan:
            timeline(plan)
            words, c2 = word_times(plan, work); cost += c2
            bl = tuple(broll_lines.split("-"))
            bl = (bl[0], bl[1] if bl[1].startswith("L") else "L" + bl[1])
            total, timed_lines, shown = render(plan, overlays, words, work, broll and str(Path(broll).resolve()), bl, layout,
                                               brand, preview, graphics=graphics)
            (work / "edl.json").write_text(json.dumps(plan, indent=1, ensure_ascii=False), encoding="utf8")
            if not preview:
                qa = auto_qa(plan, missing, work, total, timed_lines, shown)
                qa += gfx.checks(gfx.resolve(graphics, plan, words, brand) if graphics else [], plan, total, brand)
                version = keep_version(work)
    finally:
        gem.cleanup()
    look = json.loads((work / "meta.json").read_text(encoding="utf8")).get("graphic_notes", []) if total else []
    report(script, takes, plan, missing, total, time.time() - t0, cost, work, qa, look)
    outfile = "PLAN.md" if review_only else ("edit_preview.mp4" if preview else "edit.mp4")
    fails = [k for k, ok, _ in qa if not ok]
    note(work, f"{'plan only' if review_only else 'preview' if preview else 'render'} of {Path(script).name} from "
               f"{len(take_paths)} take(s): {total:.1f} s, missing {missing or 'none'}, QA to check: {fails or 'none'}, ${cost:.3f}")
    return {"out": str(work / outfile), "seconds": round(total, 1), "missing": missing,
            "cost": round(cost, 4), "qa_checks": len(fails), "version": version if qa else None}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("script"); ap.add_argument("takes", nargs="+"); ap.add_argument("--out", required=True)
    ap.add_argument("--overlays"); ap.add_argument("--broll"); ap.add_argument("--broll-lines", default="L1-L99")
    ap.add_argument("--layout", choices=["split", "pip"], default="split"); ap.add_argument("--plan")
    ap.add_argument("--review-only", "--plan-only", action="store_true", dest="review_only",
                    help="analyse and write PLAN.md, render nothing")
    ap.add_argument("--brand", help="brand.json (font, colours, caption style, punch-in)")
    ap.add_argument("--preview", action="store_true", help="fast 540x960 draft, no auto-QA")
    ap.add_argument("--mockup", action="store_true", help="quick draft plus board.jpg, a picture of every line and graphic")
    ap.add_argument("--style", help="a saved style from scripts/editor/styles, like simple or explainer")
    ap.add_argument("--graphics", help="graphics.json (see graphics.py). Found by itself when it sits next to the script as NAME.graphics.json")
    a = ap.parse_args()
    r = edit(a.script, a.takes, a.out, a.overlays, a.broll, a.broll_lines, a.layout, a.review_only, a.plan, a.brand, a.preview or a.mockup,
             a.style, a.graphics)
    print(json.dumps(r))


if __name__ == "__main__":
    main()
