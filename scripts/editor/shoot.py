"""Process a whole shoot folder in one go (9 Dec 2026).

  python -I scripts/editor/shoot.py "D:/footage/2026-12-10" --out runs/shoot-2026-12-10 [--only M3,M7] [--dry-run]
         [--styles simple,explainer] [--scripts FOLDER]

--styles makes every script once per style, from the same filming and the same analysis, so a second style costs nothing extra.
--scripts uses a client's own scripts (every .md in the folder with an L1, L2... table) in place of ours. NAME.graphics.json next to
a script brings its graphics. STATUS.md shows progress; review.py on the output folder opens them all for notes.

1. Sorts every video file by listening to it (Gemini, audio only): which script (M9/M1/M3/M7), which take, and
   what kind of pass it is (face / sheet = top-down tally sheet / screen = screen recording / unscripted / test).
   It uses the spoken slate ("M3, take 2") when there is one, and the words themselves when there isn't.
2. Runs edit.py for each script with all its face takes, plus its b-roll pass in the right layout:
   M3 sheet -> split screen L4-L9; M7 screen -> picture-in-picture L2-L9.
3. Writes SHOOT_REPORT.md: the file sort, recording times from file timestamps, each edit's auto-QA, the spend.
   The unscripted block goes to clips.py, the test take to review_take.py.

Sorting costs about $0.002 per minute of footage. Everything stays in runs/ (untracked).
"""
import argparse, json, re, shutil, subprocess, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gem  # noqa: E402
from status import Status  # noqa: E402
from edit import FFMPEG, FFPROBE, ROOT, load_env, load_brand, parse_script, run, edit, log_spend  # noqa: E402

LIB = ROOT / "research/sops/script-library/phase4"
SCRIPTS = {  # id: (script file, b-roll kind, layout, b-roll lines)
    "M9": ("M9_v3.2.md", None, None, None),
    "M1": ("M1_v3.2.md", None, None, None),
    "M3": ("M3_v3.1.md", "sheet", "split", "L4-L9"),
    "M7": ("M7_v3.2.md", "screen", "pip", "L2-L9"),
}
VIDEO = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm"}

SORT_PROMPT = """You are sorting raw footage from a filming session. The founder films these scripts (id: opening lines):
{scripts}
Other kinds of recording in the session: a top-down pass of a paper tally sheet for M3 ("sheet", may be silent or just
pen noise), a screen recording for M7 ("screen", may be silent or typing), a 10-minute unscripted talk answering questions
("unscripted"), a short test take to check the camera ("test").
Listen to this file. A spoken slate like "M3, take 2" or "M3 sheet" at the start is the strongest clue; otherwise use the words.
Return JSON only: {{"script": "{ids}|none", "kind": "face|sheet|screen|unscripted|test|unknown", "take": number or null,
"also_contains": ["other script ids also spoken in this file"], "confidence": 0-1, "why": "short"}}"""


def creation_time(path):
    r = subprocess.run([FFPROBE, "-v", "error", "-show_entries", "format=duration:format_tags=creation_time",
                        "-of", "json", str(path)], capture_output=True, text=True, encoding="utf8", errors="replace")
    d = json.loads(r.stdout or "{}").get("format", {})
    return d.get("tags", {}).get("creation_time"), float(d.get("duration", 0) or 0)


def has_audio(path):
    r = subprocess.run([FFPROBE, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True)
    return bool(r.stdout.strip())


def sort_file(path, work, scripts_txt):
    cache = work / "sort" / (path.stem + ".json")
    if cache.exists():
        return json.loads(cache.read_text(encoding="utf8")), 0.0
    cache.parent.mkdir(parents=True, exist_ok=True)
    if not has_audio(path):
        res = {"script": "none", "kind": "unknown", "take": None, "also_contains": [], "confidence": 0, "why": "no audio track"}
        cache.write_text(json.dumps(res), encoding="utf8"); return res, 0.0
    audio = work / "sort" / (path.stem + ".mp3")
    run([FFMPEG, "-y", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", "-t", "900", str(audio)])
    res, cost = gem.call([gem.media_part(audio, "audio/mp3"), {"text": SORT_PROMPT.format(scripts=scripts_txt, ids="|".join(SCRIPTS))}])
    cache.write_text(json.dumps(res, indent=1), encoding="utf8")
    log_spend(work, f"sort {path.name}", cost)
    return res, cost


LOOK_PROMPT = """These are 3 frames from one file of a filming session. Classify it. Return JSON only:
{"kind": "sheet|screen|face|other", "script": "M3|M7|none", "why": "short"}
sheet = the M3 tally sheet: a page headed "Last 5 calls / proposal emails" listing buyer questions with tally marks, usually
paper filmed from above (it may also be a digital page); screen = the M7 notes document with numbered steps ("One sentence",
"Their questions = your videos" ...), usually a landscape computer screen recording; face = a person talking to camera;
other = anything else. Decide by what the text is about first, by the medium second. The frame size is {w}x{h}."""


def look(path, work, dur):
    """Visual fallback for files sound can't place (silent b-roll passes)."""
    parts = []
    for i, frac in enumerate((0.2, 0.5, 0.8)):
        jpg = work / "sort" / f"{path.stem}_{i}.jpg"
        run([FFMPEG, "-y", "-v", "error", "-ss", f"{dur * frac:.2f}", "-i", str(path), "-frames:v", "1", "-vf", "scale=480:-2", str(jpg)])
        parts.append(gem.media_part(jpg, "image/jpeg"))
    from edit import probe
    info = probe(path)
    res, cost = gem.call(parts + [{"text": LOOK_PROMPT.replace("{w}", str(info["w"])).replace("{h}", str(info["h"]))}])
    log_spend(work, f"look {path.name}", cost)
    return res, cost


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("folder"); ap.add_argument("--out", required=True)
    ap.add_argument("--only"); ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--styles", help="saved styles, like simple,explainer"); ap.add_argument("--scripts", help="folder of a client's scripts")
    a = ap.parse_args(); load_env(); t0 = time.time()
    work = Path(a.out); work.mkdir(parents=True, exist_ok=True)
    styles = [s.strip() for s in a.styles.split(",")] if a.styles else [None]
    for s in styles:
        load_brand(style=s)  # a wrong name stops here, not halfway through the batch
    if a.scripts:
        own = {p.stem: (p.resolve(), None, None, None) for p in sorted(Path(a.scripts).glob("*.md")) if parse_script(p)[0]}
        if not own:
            sys.exit(f"no scripts with an L1, L2... table in {a.scripts}")
        SCRIPTS.clear(); SCRIPTS.update(own)
    files = sorted(p for p in Path(a.folder).iterdir() if p.suffix.lower() in VIDEO)
    if not files:
        sys.exit(f"no video files in {a.folder}")
    scripts_txt = "\n".join(f"{k}: " + " ".join(l["text"] for l in parse_script(LIB / v[0])[0][:2]) for k, v in SCRIPTS.items())
    rows, spend = [], 0.0
    try:
        for f in files:
            res, c = sort_file(f, work, scripts_txt); spend += c
            ct, dur = creation_time(f)
            if res.get("kind") in ("unknown", None) or res.get("script") in ("none", None):
                seen, c2 = look(f, work, dur); spend += c2
                if seen.get("kind") in ("sheet", "screen", "face") and seen.get("script") in SCRIPTS:
                    res = {**res, "kind": seen["kind"], "script": seen["script"], "why": f"by picture: {seen.get('why', '')}"}
                    (work / "sort" / (f.stem + ".json")).write_text(json.dumps(res, indent=1), encoding="utf8")
            rows.append({"file": str(f), "name": f.name, "created": ct, "duration": round(dur, 1), **res})
            print(f"{f.name}: {res.get('script')} {res.get('kind')} take {res.get('take')} ({res.get('confidence')})")
    finally:
        gem.cleanup()
    (work / "manifest.json").write_text(json.dumps(rows, indent=1, ensure_ascii=False), encoding="utf8")

    results = {}
    only = set(a.only.split(",")) if a.only else set(SCRIPTS)
    todo = {}
    if not a.dry_run:
        for sid, (sfile, bkind, layout, blines) in SCRIPTS.items():
            if sid not in only:
                continue
            face = [r["file"] for r in rows if (r["script"] == sid and r["kind"] == "face") or sid in (r.get("also_contains") or [])]
            face = sorted(set(face), key=lambda x: next(r["created"] or r["name"] for r in rows if r["file"] == x))
            if not face:
                continue
            broll = next((r["file"] for r in rows if r["script"] == sid and r["kind"] == bkind), None) if bkind else None
            # A silent b-roll pass can't be sorted by sound: fall back to the file name.
            if bkind and not broll:
                broll = next((r["file"] for r in rows if bkind in r["name"].lower() and sid.lower() in r["name"].lower()), None)
            for s in styles:
                todo[f"{sid}-{s}" if s else sid] = (sid, s, sfile, face, broll, blines, layout)
        status = Status(work, todo); first = {}
        for job, (sid, s, sfile, face, broll, blines, layout) in todo.items():
            print(f"editing {job}: {len(face)} takes" + (" + b-roll" if broll else "")); status.start(job)
            try:
                if sid in first:  # same takes: reuse what was already listened to
                    (work / job).mkdir(exist_ok=True)
                    for f in [*first[sid].glob("take*.gemini.json"), *first[sid].glob("words.json")]:
                        shutil.copy(f, work / job / f.name)
                r = results[job] = edit(str(LIB / sfile), face, str(work / job), broll=broll, broll_lines=blines or "L1-L99",
                                        layout=layout or "split", style=s)
                first.setdefault(sid, work / job)
                status.done(job, f"{r['seconds']} s long", "; ".join(x for x in [f"film again: {', '.join(r['missing'])}" if r["missing"] else "",
                            f"{r['qa_checks']} checks to look at in {job}/REPORT.md" if r["qa_checks"] else ""] if x))
            except (Exception, SystemExit) as e:  # keep going; one bad file shouldn't stop the batch
                results[job] = {"error": str(e)[:500]}; status.done(job, needs=str(e)[:200], failed=True)
            spend += results[job].get("cost", 0)
            results[job]["used"] = face + ([broll] if broll else [])

    L = [f"# Shoot report: {Path(a.folder).name}", "", f"- Files: {len(rows)} · processing {time.time() - t0:.0f} s · Gemini ${spend:.3f}", "",
         "## Files sorted", "| File | Created | Length (s) | Script | Kind | Take | Confidence | Why |", "|---|---|---|---|---|---|---|---|"]
    for r in rows:
        L.append(f"| {r['name']} | {r['created'] or '?'} | {r['duration']} | {r.get('script')} | {r.get('kind')} | {r.get('take')} | "
                 f"{r.get('confidence')} | {r.get('why', '')} |")
    times = sorted(r["created"] for r in rows if r["created"])
    if times:
        L += ["", f"Recording window from file timestamps: {times[0]} → {times[-1]} (the last file's length isn't included)."]
    L += ["", "## Edits"]
    for sid, r in results.items():
        if "error" in r:
            L.append(f"- **{sid}:** FAILED: {r['error']}")
        else:
            L.append(f"- **{sid}:** `{r['out']}`, {r['seconds']} s, missing lines {r['missing'] or 'none'}, "
                     f"auto-QA items to check {r['qa_checks']} (see `{sid}/REPORT.md`)")
    used = {x for v in results.values() for x in v.get("used", [])}
    left = [r for r in rows if r["file"] not in used and (r.get("kind") in ("unscripted", "test", "unknown") or r.get("script") == "none")]
    if left:
        L += ["", "## Not edited here"]
        for r in left:
            hint = {"unscripted": "run clips.py on it", "test": "run review_take.py on it"}.get(r.get("kind"), "check by hand")
            L.append(f"- {r['name']} ({r.get('kind')}): {hint}")
    (work / "SHOOT_REPORT.md").write_text("\n".join(L) + "\n", encoding="utf8")
    print(f"-> {work / 'SHOOT_REPORT.md'}")


if __name__ == "__main__":
    main()
