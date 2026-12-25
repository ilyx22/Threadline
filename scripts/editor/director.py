"""The thinking behind what goes on screen (25 Dec 2026). The rules are in DIRECTOR.md.

  python -I scripts/editor/director.py lines runs/edits/NAME --script S.md     start from a script, before anything is filmed (free)
  python -I scripts/editor/director.py sketch runs/edits/NAME     draws every picture from the storyboard alone: sketch.jpg (free)
  python -I scripts/editor/director.py check runs/edits/NAME      is the storyboard thought through? (free)
  python -I scripts/editor/director.py build runs/edits/NAME      storyboard.json -> graphics.json (free, checks first)
  python -I scripts/editor/director.py blind runs/edits/NAME      a viewer who never saw the script says what each picture means (about 3 cents)

storyboard.json sits in the edit's folder, next to the edl.json that edit.py --plan-only or "lines" makes:
  {"takeaway": "", "before": "", "after": "", "shape": "", "board": "why this board carries the argument",
   "beats": [{"line": "L5", "part": "optional: the words of the line this beat covers", "role": "example",
              "means": "the thought in plain words", "missing": "what you can't get from the words alone, or nothing",
              "why": "how the picture gives them that", "stays": "", "changes": "", "mute": "what a viewer with no sound should understand",
              "show": "speaker"  or  a graphics.json item (see studio.py)}]}
"""
import argparse, json, re, subprocess, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gem  # noqa: E402
from edit import FFMPEG, load_env, log_spend, run  # noqa: E402

ROLES = ("hook", "problem", "turn", "claim", "reason", "step", "example", "proof", "aside", "feeling", "payoff", "ask")
LAZY = re.compile(r"\b(engag\w*|eye.?catching|visual interest|looks? (nice|good|cool)|dynamic|keeps? attention|more interesting|visually|illustrat\w+ the (point|topic|idea)|represents?)\b", re.I)
SMALL = set("a an the and or but so to of in on at for with is are was were be it its this that your you i we they their them our my as by from not no do does don't what how who when more than then just one".split())
words = lambda s: re.findall(r"[a-z0-9']+", str(s).lower())  # noqa: E731
NUMBER = dict(zip("0 1 2 3 4 5 6 7 8 9 10 11 12".split(), "zero one two three four five six seven eight nine ten eleven twelve".split()))
KEYS = {"items", "label", "title", "text", "lines", "left", "right", "caption", "tag", "rows", "q", "a", "b", "get", "over", "lines", "verdict", "from"}


def visible(x):
    """Every word a picture puts in front of the viewer."""
    if isinstance(x, str):
        return [x]
    if isinstance(x, list):
        return [t for i in x for t in visible(i)]
    if isinstance(x, dict):
        return [t for k, v in x.items() if k in KEYS and isinstance(v, (str, list, dict)) for t in visible(v)] + [t for a in x.get("acts", []) for t in visible({k: v for k, v in a.items() if k in ("text", "label")})]
    return []


def load(work):
    work = Path(work).resolve(); f, e = work / "storyboard.json", work / "edl.json"
    if not e.exists():
        sys.exit("no edl.json here yet: run edit.py with --plan-only first")
    if not f.exists():
        sys.exit("no storyboard.json here yet: the visual-director agent writes it, following DIRECTOR.md")
    return work, json.loads(f.read_text(encoding="utf8")), json.loads(e.read_text(encoding="utf8"))


def check(sb, plan):
    """(must fix, worth a look)"""
    bad, look = [], []
    for k in ("takeaway", "before", "after", "shape", "board"):
        if len(words(sb.get(k, ""))) < (2 if k == "shape" else 5):
            bad.append(f"say the {k} in a sentence, before any pictures")
    beats, said = sb.get("beats", []), {p["line"]: p["spoken"] for p in plan}; order = list(said)
    secs = {p["line"]: sum(b - a for a, b in p["pieces"]) for p in plan}; total = sum(secs.values())
    for ln in order:
        if not any(b.get("line") == ln for b in beats):
            bad.append(f"{ln} has no beat")
    at = [order.index(b["line"]) for b in beats if b.get("line") in said]
    if at != sorted(at):
        bad.append("the beats are out of order")
    script = " ".join(said.values()).lower(); boards, alone, spoken_only, run_ = {}, set(), 0.0, 0.0
    for n, b in enumerate(beats, 1):
        w = f"beat {n} ({b.get('line')})"
        if b.get("line") not in said:
            bad.append(f"{w}: no such line"); continue
        here = said[b["line"]]; part = b.get("part") or here
        if not re.sub(r"[^a-z0-9]", "", part.lower()) in re.sub(r"[^a-z0-9]", "", here.lower()):
            bad.append(f"{w}: \"part\" isn't in the line: {part[:50]}")
        share = secs[b["line"]] * min(1, len(words(part)) / max(1, len(words(here))))
        if b.get("role") not in ROLES:
            bad.append(f"{w}: role must be one of {', '.join(ROLES)}")
        if len(words(b.get("means", ""))) < 4:
            bad.append(f"{w}: what does it mean, in plain words?")
        elif len(set(words(b["means"])) - set(words(here))) < 2:
            bad.append(f"{w}: \"means\" just repeats the script")
        if not b.get("missing"):
            bad.append(f"{w}: what can't you get from the words alone? Write nothing if nothing")
        show = b.get("show"); nothing = str(b.get("missing", "")).strip().lower().startswith("nothing")
        if show == "speaker" or (isinstance(show, dict) and show.get("type") == "aroll"):
            spoken_only += share; run_ += share
            if run_ > 9:
                look.append(f"{w}: {run_:.0f} s of speaker in a row")
            continue
        run_ = 0
        if not isinstance(show, dict):
            bad.append(f"{w}: show is \"speaker\" or a scene"); continue
        if nothing:
            bad.append(f"{w}: nothing is missing, so it doesn't need a picture. Use the speaker")
        if b.get("role") in ("turn", "feeling", "aside"):
            look.append(f"{w}: a {b['role']} usually works better on the speaker's face")
        if len(words(b.get("why", ""))) < 6 or LAZY.search(b.get("why", "")):
            bad.append(f"{w}: the reason isn't one yet. How does this picture give the viewer what's missing?")
        if len(words(b.get("mute", ""))) < 5:
            bad.append(f"{w}: what should a viewer with no sound understand?")
        if show.get("line") != b["line"]:
            bad.append(f"{w}: the scene's line should be {b['line']}")
        if show.get("id"):
            boards[show["id"]] = 1
        elif show.get("back"):
            boards[show["back"]] = boards.get(show["back"], 0) + 1
            if not show.get("acts") and not b.get("changes"):
                bad.append(f"{w}: coming back to the board has to change something on it")
        else:
            alone.add(show.get("type") or "clip")
        near = " ".join(said[x] for x in order[max(0, order.index(b["line"]) - 1):order.index(show.get("to", b["line"])) + 2]).lower(); shown = visible(show)
        new = [x for t in shown for x in words(t) if x not in SMALL and len(x) > 2]
        if show.get("type") not in ("clip", "phone", "profile", "tally", "page") and new:
            heard = sum(any(x[:4] == y[:4] for y in words(near)) for x in new) / len(new)
            if heard < 0.4:
                look.append(f"{w}: most words on screen aren't being said ({' / '.join(shown)[:70]})")
        if len(new) > 22 and show.get("type") not in ("tally", "timeline", "steps", "page", "checks"):
            look.append(f"{w}: {len(new)} words to read. Cut it")
        for x in re.findall(r"\d[\d,.]*", " ".join(shown + [str(a.get(k, "")) for a in show.get("acts", []) for k in ("value", "text")])):
            if x.strip(".,") not in script and NUMBER.get(x.strip(".,"), "\0") not in script and not show.get("source") and not show.get("example"):
                look.append(f"{w}: {x} is on screen but not in the script. Give a source, or mark it \"example\": true")
    back = max(boards.values(), default=0)
    if total > 25 and back < 3:
        bad.append(f"no picture carries the argument: the main board appears {back} time{'s' if back != 1 else ''}. Give it an id, and come back to it")
    if len(boards) > 2:
        look.append(f"{len(boards)} boards: two is usually the most a viewer can hold")
    if len(alone) > max(2, len(beats) // 5):
        look.append(f"{len(alone)} one-off pictures ({', '.join(sorted(alone))}): could the board show some of them?")
    s = spoken_only / max(total, 1)
    if not 0.12 <= s <= 0.5:
        look.append(f"the speaker is on their own for {s:.0%}. The look we're matching sits around 20 to 34%")
    return bad, look


def from_script(work, script):
    """A stand-in cut list with guessed timing, so the pictures can be planned and judged before filming."""
    from edit import parse_script
    work = Path(work).resolve(); work.mkdir(parents=True, exist_ok=True); lines, _ = parse_script(script); t, plan = 0.0, []
    if not lines:
        sys.exit("no script lines found (a table with | L1 | ... | rows)")
    if (work / "edl.json").exists() and not json.loads((work / "edl.json").read_text(encoding="utf8"))[0].get("guess"):
        sys.exit("this folder already has a real cut")
    for l in lines:
        d = round(max(1.2, len(words(l["text"])) / 2.9), 2); plan.append({"line": l["id"], "script": l["text"], "spoken": l["text"], "take": 0, "src": "", "start": t, "end": t + d, "pieces": [[t, t + d]], "out_start": t, "out_end": t + d, "guess": True}); t = round(t + d, 2)
    (work / "edl.json").write_text(json.dumps(plan, indent=1, ensure_ascii=False), encoding="utf8"); print(f"{len(plan)} lines, about {t:.0f} s")


def sketch(work, sb, plan):
    """Every picture at the end of its beat, with no footage: grey where the speaker will be."""
    import graphics as gfx
    import studio
    from edit import load_brand, timeline as cut_times
    from PIL import Image, ImageDraw
    if "out_start" not in plan[0]:
        cut_times(plan)
    build(work, sb); brand = load_brand(style="studio"); wj = work / "words.json"; said = json.loads(wj.read_text(encoding="utf8"))["lines"] if wj.exists() else {}
    spans = gfx.resolve(gfx.load(work / "graphics.json", True), plan, said, brand); tl, _ = studio.timeline(spans, plan, said, brand); tl["under"] = 1100
    show = [s for s in spans if s["g"].get("type") != "aroll"]; d = work / "sketch"; [f.unlink() for f in d.glob("*.jpg")] if d.exists() else None; studio.capture({**tl, "captions": []}, [round(s["b"] - 0.3, 3) for s in show], d, 0.5); tiles = []
    for i, s in enumerate(show, 1):
        f = Image.open(d / f"{i:05d}.png").convert("RGBA"); bg = Image.new("RGB", f.size, "#3a4048"); bg.paste(f, (0, 0), f); bg.crop((0, 0, 540, 596)).save(d / f"{i:02d}.jpg", quality=90)
        t = bg.resize((324, 576), Image.LANCZOS); ImageDraw.Draw(t).text((8, 6), f"{i}. {s['g']['line']}  {s['b']:.0f} s", fill="#ffd400"); tiles.append(t)
        (d / f"{i:05d}.png").unlink()
    cols = min(5, len(tiles)); sheet = Image.new("RGB", (cols * 334 + 10, -(-len(tiles) // cols) * 586 + 10), "#c9c7c2")
    for i, t in enumerate(tiles):
        sheet.paste(t, (10 + i % cols * 334, 10 + i // cols * 586))
    sheet.save(work / "sketch.jpg", quality=90); print(f"-> {work / 'sketch.jpg'} ({len(tiles)} pictures)")


def tell(bad, look):
    print("\n".join([f"FIX   {x}" for x in bad] + [f"LOOK  {x}" for x in look]) or "Nothing to fix.")


def build(work, sb):
    items = [b["show"] for b in sb["beats"] if isinstance(b["show"], dict)]
    (work / "graphics.json").write_text(json.dumps(items, indent=1, ensure_ascii=False), encoding="utf8")
    print(f"-> {work / 'graphics.json'} ({len(items)} pictures over {len(sb['beats'])} beats)")


SEE = """You are scrolling on your phone with the sound off. These are {n} pictures from one short video, in the order they appear, with the speaker and subtitles hidden.
For each one say what it is telling you, using the ones before it as you would when watching. Don't be generous: if you can't tell, say so.
Return JSON only: {{"pictures": [{{"n": 1, "point": "the point being made, one plain sentence", "sure": 0-3, "confusing": "anything unclear, too small, pointless or odd, or empty"}}],
"whole": "what the whole video seems to be about, one sentence"}}"""
WORDLESS = """These are {n} pictures from one short video, in order. Imagine every word, number and label on them was blacked out, so only shapes, objects, positions, sizes, colours, lines and what changed since the picture before are left.
For each one: what would those alone still tell you? Be strict. A box, a card, a row of text or an icon next to a word tells you nothing once the words are gone.
Return JSON only: {{"pictures": [{{"n": 1, "left": "what the picture alone still says, or nothing", "carries": 0-3}}]}}
carries: 3 = the idea is clear from the picture alone, 2 = you'd see the relationship or change but not what it's about, 1 = just the topic, 0 = nothing, it's text in a box."""
JUDGE = """For each picture in a video you get what the speaker was really saying and what a stranger thought the picture meant with the sound off.
Score how close the stranger got to the MEANING, not the wording: 3 = got it, 2 = got the gist, 1 = right topic but not the point, 0 = wrong or no idea.
Use the stranger's "confusing" note. For anything under 2 say what to change in the PICTURE (never "add more text"), or "use the speaker".
Return JSON only: {"scores": [{"n": 1, "score": 0-3, "why": "under 15 words", "change": ""}], "whole": 0-3}
"""


def blind_test(shots, takeaway, work):
    """shots = [(picture path, what was said)]. Returns rows, whole, cost."""
    seen, c1 = gem.call([p for i, (f, _) in enumerate(shots, 1) for p in ({"text": f"Picture {i}:"}, gem.media_part(f, "image/jpeg"))] + [{"text": SEE.format(n=len(shots))}])
    pics = {p["n"]: p for p in seen["pictures"]}
    bare, c3 = gem.call([p for i, (f, _) in enumerate(shots, 1) for p in ({"text": f"Picture {i}:"}, gem.media_part(f, "image/jpeg"))] + [{"text": WORDLESS.format(n=len(shots))}])
    alone = {p["n"]: p for p in bare["pictures"]}; c1 += c3
    ask = {"takeaway": takeaway, "stranger_on_the_whole": seen.get("whole"), "pictures": [{"n": i, "speaker_said": s, "stranger_thought": pics.get(i, {}).get("point"), "confusing": pics.get(i, {}).get("confusing")} for i, (_, s) in enumerate(shots, 1)]}
    got, c2 = gem.call([{"text": JUDGE + json.dumps(ask, ensure_ascii=False)}]); sc = {s["n"]: s for s in got["scores"]}
    log_spend(work, "blind viewer", round(c1 + c2, 4))
    return [{"said": s, "thought": pics.get(i, {}).get("point", ""), "confusing": pics.get(i, {}).get("confusing", ""), **{k: sc.get(i, {}).get(k, "") for k in ("score", "why", "change")}, "carries": alone.get(i, {}).get("carries", 0), "left": alone.get(i, {}).get("left", "")} for i, (_, s) in enumerate(shots, 1)], {"thought": seen.get("whole"), "score": got.get("whole")}, c1 + c2


def blind(work, sb, plan):
    load_env()
    if (work / "sketch").exists() and not (work / "meta.json").exists():
        pics = [b for b in sb["beats"] if isinstance(b["show"], dict) and b["show"].get("type") != "aroll"]; files = sorted((work / "sketch").glob("*.jpg"))
        if len(files) != len(pics):
            sys.exit("the storyboard changed since the sketch: run sketch again")
        return verdict(work, sb, pics, [(f, b.get("part") or next(p["spoken"] for p in plan if p["line"] == b["line"])) for f, b in zip(files, pics)])
    video = next((work / v for v in ("edit_preview.mp4", "edit.mp4") if (work / v).exists()), None); meta = json.loads((work / "meta.json").read_text(encoding="utf8"))
    if (work / "edit.mp4").exists() and video and (work / "edit.mp4").stat().st_mtime > video.stat().st_mtime:
        video = work / "edit.mp4"
    scenes = [g for g in meta["graphics"] if g["what"] != "aroll"]; pics = [b for b in sb["beats"] if isinstance(b["show"], dict) and b["show"].get("type") != "aroll"]
    if not video or len(scenes) != len(pics):
        sys.exit("render a draft of this storyboard first: edit.py ... --mockup")
    d = work / "blind"; d.mkdir(exist_ok=True); shots = []
    for i, (g, b) in enumerate(zip(scenes, pics), 1):
        f = d / f"{i:02d}.jpg"  # the picture once it's finished building, without the words being said or the speaker
        run([FFMPEG, "-y", "-v", "error", "-ss", f"{max(g['a'], g['b'] - 0.3):.3f}", "-i", str(video), "-frames:v", "1", "-vf", "scale=540:960,crop=540:596:0:0", "-q:v", "3", str(f)]); shots.append((f, b.get("part") or next(p["spoken"] for p in plan if p["line"] == b["line"])))
    verdict(work, sb, pics, shots)


def verdict(work, sb, pics, shots):
    rows, whole, cost = blind_test(shots, sb["takeaway"], work); weak = [i for i, r in enumerate(rows, 1) if (r["score"] or 0) < 2]
    L = [f"# Blind viewer: {len(rows) - len(weak)} of {len(rows)} pictures understood", "", "They saw only the pictures. No sound, no subtitles, no script.", "", f"**What they thought the video was about:** {whole['thought']} ({whole['score']}/3)", f"**What it's meant to say:** {sb['takeaway']}", "",
         "| # | Said | They thought it meant | Score | Without its words | Change |", "|---|---|---|---|---|---|"]
    L += [f"| {i} ({b['line']}) | {r['said']} | {r['thought']}{' *' + r['confusing'] + '*' if r['confusing'] else ''} | {r['score']}/3 | {r['carries']}/3 | {r['change'] or ''} |" for i, (r, b) in enumerate(zip(rows, pics), 1)]
    empty = [i for i, r in enumerate(rows, 1) if not r["carries"]]
    L += ["", "The reels we're matching average 2.5 to 2.7 on the score, and 1.2 to 1.5 without their words. This test catches pictures that are wrong or confusing. It doesn't catch dull ones, or a video that jumps about: `check` and a person do."]
    if len(empty) > max(2, len(rows) // 3):
        L += ["", f"Pictures {', '.join(map(str, empty))} are only words in a box. Can the board show the idea instead?"]
    (work / "BLIND.md").write_text("\n".join(L) + "\n", encoding="utf8"); (work / "blind.json").write_text(json.dumps({"rows": [{**r, "line": b["line"]} for r, b in zip(rows, pics)], "whole": whole}, indent=1, ensure_ascii=False), encoding="utf8")
    print("\n".join(L)); print(f"\n${cost:.4f}" + (f". Fix pictures {', '.join(map(str, weak))}, or use the speaker" if weak else ""))


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("do", choices=["lines", "check", "build", "sketch", "blind"]); ap.add_argument("folder"); ap.add_argument("--script"); a = ap.parse_args()
    if a.do == "lines":
        return from_script(a.folder, a.script or sys.exit("add --script FILE"))
    work, sb, plan = load(a.folder); bad, look = check(sb, plan)
    if a.do != "blind":
        tell(bad, look)
    if bad:
        sys.exit(1)
    if a.do == "build":
        build(work, sb)
    if a.do == "sketch":
        sketch(work, sb, plan)
    if a.do == "blind":
        blind(work, sb, plan)


if __name__ == "__main__":
    main()
