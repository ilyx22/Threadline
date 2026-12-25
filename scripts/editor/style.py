"""Named editing styles, learned from examples and then locked (24 Dec 2026).

  python -I scripts/editor/style.py list
  python -I scripts/editor/style.py learn acme-simple REF1.mp4 REF2.mp4 REF3.mp4 REF4.mp4     4 or 5 examples of ONE look
  python -I scripts/editor/style.py lock acme-simple        only after a person has approved a finished video in it

learn measures the cuts and the framing itself, and asks Gemini what the examples have in common (a few cents). It writes
styles/NAME.json, which edit.py uses with --style NAME, and styles/NAME.md, what to copy and what the editor can't do yet.
One look per style. Mixing looks gives a blur of all of them. A locked style can't be overwritten: learn a new name instead.
We copy a look, never somebody's words, face, logo or footage.
"""
import argparse, json, os, re, site, statistics as st, sys, tempfile, time
from pathlib import Path

os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")
sys.path.insert(0, str(Path(__file__).resolve().parent)); sys.path.append(site.getusersitepackages())
import gem  # noqa: E402
import graphics as gfx  # noqa: E402
from edit import FFMPEG, STYLES, load_env, probe, run  # noqa: E402

HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
LOOKS = """These {n} short videos are examples of ONE editing style. Report only what at least {most} of them share. Return JSON only:
{{"about": "the look in one plain sentence", "uppercase": true/false (captions in capitals), "max_words": 1-6 (words in one caption),
"text": "#hex caption colour", "highlight_active": true/false (the word being spoken changes colour), "highlight": "#hex",
"graphic_layout": "card|explain|full" (card = graphics sit over the picture; explain = graphic on top and the speaker in the lower part; full = graphics cover the picture),
"graphic_motion": "rise|slide_left|slide_right|fade|cut", "card_bg": "#hex", "card_text": "#hex", "accent": "#hex", "top_bg": "#hex headline box", "top_text": "#hex",
"seconds_between_changes": number (typical gap between ANY visual change: cut, zoom or graphic),
"captions": "where and how, one sentence", "headline": "one sentence", "graphics": "what kinds, and what brings them in", "transitions": "", "sound": "music, effects or none",
"copy_these": ["3 to 6 specific things to copy"], "different": ["which example doesn't fit the others, and why"]}}
Leave out any field you can't see. Don't describe the topic, the words or who the person is."""


def learn(name, refs):
    from reframe import find_shots
    if not re.fullmatch(r"[a-z0-9-]{2,40}", name):
        sys.exit("use a short name with small letters, numbers and dashes, like acme-simple")
    dst = STYLES / f"{name}.json"
    if dst.exists() and json.loads(dst.read_text(encoding="utf8")).get("locked"):
        sys.exit(f"{name} is locked. Learn it under a new name.")
    if not 3 <= len(refs) <= 6:
        sys.exit("give it 4 or 5 examples (3 to 6 allowed): one video isn't a style")
    load_env(); rows, parts = [], []
    try:
        with tempfile.TemporaryDirectory() as tmp:
            for i, r in enumerate(refs, 1):
                small = Path(tmp) / f"{i}.mp4"
                run([FFMPEG, "-y", "-v", "error", "-i", str(Path(r).resolve()), "-t", "75", "-vf", "scale=360:-2,fps=15", "-c:v", "libx264", "-crf", "28", "-c:a", "aac", "-b:a", "48k", str(small)])
                dur, shots = probe(small)["duration"], find_shots(small, 5)
                rows.append({"file": Path(r).name, "seconds": round(dur, 1), "shot": round(dur / max(1, len(shots)), 1)})
                parts += [{"text": f"Example {i}:"}, gem.media_part(small, "video/mp4")]
            d, cost = gem.call(parts + [{"text": LOOKS.format(n=len(refs), most=max(2, len(refs) - 1))}])
    finally:
        gem.cleanup()
    s = {"about": str(d.get("about", ""))[:200], "locked": False}
    for k in ("text", "highlight", "card_bg", "card_text", "accent", "top_bg", "top_text"):
        if HEX.match(str(d.get(k, ""))):
            s[k] = d[k].upper()
    for k in ("uppercase", "highlight_active"):
        if isinstance(d.get(k), bool):
            s[k] = d[k]
    if isinstance(d.get("max_words"), int):
        s["max_words"] = min(6, max(1, d["max_words"]))
    if d.get("graphic_layout") in gfx.LAYOUTS:
        s["graphic_layout"] = d["graphic_layout"]
    if d.get("graphic_motion") in gfx.MOTIONS:
        s["graphic_motion"] = d["graphic_motion"]
    gap = d.get("seconds_between_changes")
    s["max_still"] = min(8.0, max(1.5, round(1.5 * float(gap), 1))) if isinstance(gap, (int, float)) else 4
    s["measured"] = {"examples": len(rows), "median_shot_seconds": st.median(r["shot"] for r in rows), "learned": time.strftime("%Y-%m-%d")}
    dst.write_text(json.dumps(s, indent=1, ensure_ascii=False), encoding="utf8")
    L = [f"# Style: {name}", "", s["about"], "", "Draft. Make one video in it, fix it until it's right, then lock it.", "",
         "## Measured from the examples", "| Example | Length | Seconds per shot |", "|---|---|---|"] + [f"| {r['file']} | {r['seconds']} s | {r['shot']} |" for r in rows]
    L += ["", "## Seen by Gemini (check against the examples)"] + [f"- **{k.capitalize()}:** {d[k]}" for k in ("captions", "headline", "graphics", "transitions", "sound") if d.get(k)]
    L += ["", "## Copy these"] + [f"- {x}" for x in d.get("copy_these", [])]
    if d.get("different"):
        L += ["", "## Examples that don't fit"] + [f"- {x}" for x in d["different"]]
    L += ["", "The editor does the captions, headline, graphics, layout and pace. Fonts, music, effects and fancy transitions still need doing by hand."]
    (STYLES / f"{name}.md").write_text("\n".join(L) + "\n", encoding="utf8")
    print(f"-> {dst} (${cost:.4f})")


def main():
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest="do", required=True); sub.add_parser("list")
    a = sub.add_parser("learn"); a.add_argument("name"); a.add_argument("refs", nargs="+"); b = sub.add_parser("lock"); b.add_argument("name"); x = ap.parse_args()
    if x.do == "learn":
        learn(x.name, x.refs)
    elif x.do == "lock":
        f = STYLES / f"{x.name}.json"
        if not f.exists():
            sys.exit(f"no style called {x.name}")
        d = json.loads(f.read_text(encoding="utf8")); d.update(locked=True, locked_on=time.strftime("%Y-%m-%d")); f.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf8"); print(f"{x.name} is locked")
    else:
        for f in sorted(STYLES.glob("*.json")):
            d = json.loads(f.read_text(encoding="utf8")); print(f"{f.stem}: {'locked' if d.get('locked') else 'draft'}. {d.get('about', '')}")


if __name__ == "__main__":
    main()
