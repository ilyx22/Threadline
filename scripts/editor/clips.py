"""Find and cut the best short clips from an unscripted recording (9 Dec 2026).

  python -I scripts/editor/clips.py TALK.mp4 --out runs/edits/unscripted [--n 4]

The C01 comparison for Gate 1: does clipping a free conversation give pieces as good as the directed scripts?
1. Gemini listens to the whole recording and proposes the N best standalone clips (20-60 s): each opens on a line
   that works as a hook, makes one complete point, and ends cleanly. It also flags claims problems.
2. Each clip is cut with the same machinery as edit.py: boundaries snapped into silences, long pauses tightened,
   word-timed captions, a title card for the first 2.5 s, -14 LUFS, then auto-QA.
  python -I scripts/editor/clips.py INTERVIEW.mp4 --out runs/... --guest "Name, Company, what they sell" [--near 8:20]
--guest = a Dream 100 person's own interview: finds moments where THEY talk, crops a wide or two-person picture to 9:16
(reframe.py) and keeps the headline on for the whole clip (course, Opus lesson). --near searches only around that time.
Writes clipN/edit.mp4 + REPORT.md per clip, and CLIPS.md comparing them.
"""
import argparse, difflib, json, re, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import edit  # noqa: E402
import gem  # noqa: E402
from edit import FFMPEG, load_env, probe, run, silences, snap, tighten, timeline, word_times, render, auto_qa, log_spend  # noqa: E402

PROMPT = """This is an unscripted recording of a founder of a B2B short-form video service talking to camera, answering questions.
Find the {n} best standalone clips for short-form video (LinkedIn, Instagram, TikTok, Shorts) aimed at B2B founders.
A good clip: 20-60 seconds; the first sentence works as a hook on its own (specific, a claim or a question, no "so" or "um"
warm-up); it makes ONE complete point with a concrete example or specific; it ends on a full stop, not mid-thought;
it needs no context from earlier in the recording.
Flag claim problems: guarantees, promised results, invented client results, numbers with no source.
Return JSON only:
{{"clips": [{{"start": seconds, "end": seconds, "title": "on-screen title, max 6 words", "hook": "the exact first sentence",
  "point": "the one point in a sentence", "transcript": "exact words from start to end", "score": 1-10,
  "why": "why it works", "weakness": "what a scripted version would do better", "claims_flags": "or empty"}}],
 "overall": "two sentences: how usable this recording is for clipping, and the main thing that would make it better"}}
Times in seconds from the start, to 0.1 s; start = first word of the hook, end = last word. Order by score, best first."""


GUEST = """This is an interview, podcast or webinar. The person we care about is: {who}.
Find the {n} best standalone clips, for LinkedIn, Instagram, TikTok and Shorts, where THAT PERSON does the talking. Their
buyers will watch it, so pick what makes the person look like the expert to hire.
A good clip: 25-60 seconds; the first sentence works as a hook on its own (specific, a claim or a question, no "so", "um" or
"yeah" warm-up); ONE complete point with a concrete example, number or story; ends on a full stop; needs no context from
earlier. Teaching, a mistake to avoid, or a client story beats opinion or small talk. Leave out the host unless one short
question is needed. Never pick anything embarrassing, private, about a named client's problems, or that needs correcting.
Return JSON only:
{{"clips": [{{"part": number of the part where it starts, "start": seconds from the start of THAT part, "seconds": length of the clip,
  "title": "headline shown for the whole clip, max 7 words, only what they really say",
  "hook": "the exact first sentence", "point": "the one point in a sentence", "transcript": "exact words from start to end",
  "score": 1-10, "why": "why their buyers would care", "weakness": "what is weak about it",
  "claims_flags": "health, legal, money or result claims to check, or empty"}}],
 "overall": "two sentences: how usable this recording is"}}
The recording comes in parts of {part} seconds, in order, so a clip may run on into the next part. Order by score, best first."""
PART = 120


LOCATE = """This audio is a short window cut from a longer recording. Find where this passage is spoken in it.
Passage starts with: "{hook}"
Passage ends with: "{tail}"
Return JSON only: {{"found": true/false, "start": seconds from the start of THIS window when the first word begins,
"end": seconds when the last word ends}}. To 0.1 s."""


def in_parts(audio, dur, work):
    """One long file makes Gemini's times drift by minutes. Short numbered parts keep them close."""
    out = []
    for n in range(int(dur // PART) + 1):
        f = work / f"p{n + 1}.mp3"
        if dur - n * PART < 1:
            break
        run([FFMPEG, "-y", "-v", "error", "-ss", str(n * PART), "-t", str(PART), "-i", str(audio), "-b:a", "48k", str(f)])
        out += [{"text": f"Part {n + 1}:"}, {"inline_data": gem.media_part(f, "audio/mp3")["inline_data"]}]
    return out


def locate(audio, c, dur, k, work, i, pad=25):
    """Long-audio timestamps drift. Re-find the clip inside a +-25 s window, where timings are precise."""
    w0 = max(0.0, c["start"] * k - pad); w1 = min(dur, c["end"] * k + pad)
    win = work / f"win{i}.flac"
    run([FFMPEG, "-y", "-v", "error", "-ss", f"{w0:.2f}", "-to", f"{w1:.2f}", "-i", str(audio), "-c:a", "flac", str(win)])
    words = (c.get("transcript") or c.get("hook", "")).split()
    tail = " ".join(words[-8:]) if words else ""
    res, cost = gem.call([gem.media_part(win, "audio/flac"), {"text": LOCATE.format(hook=c.get("hook", ""), tail=tail)}])
    log_spend(work, f"locate clip{i}", cost)
    if res.get("found") and res.get("end", 0) > res.get("start", 0):
        return w0 + res["start"], min(dur, w0 + res["end"]), cost
    return None, None, cost


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("talk"); ap.add_argument("--out", required=True); ap.add_argument("--n", type=int, default=4)
    ap.add_argument("--guest"); ap.add_argument("--near"); ap.add_argument("--spread", type=int, default=240, help="seconds searched either side of --near")
    a = ap.parse_args(); load_env(); t0 = time.time()
    if a.guest:
        import reframe
        edit.WORDS_PROMPT += f"\nSpell names the way they are written here: {a.guest}"
    work = Path(a.out); work.mkdir(parents=True, exist_ok=True)
    src = str(Path(a.talk).resolve()); info = probe(src)
    if a.near:
        mid = 0
        for x in a.near.split(":"):
            mid = mid * 60 + float(x)
        part = work / "part.mp4"; s0 = max(0.0, mid - a.spread)
        if not part.exists():
            run([FFMPEG, "-y", "-v", "error", "-ss", f"{s0:.2f}", "-i", src, "-t", str(2 * a.spread), "-c:v", "libx264", "-preset", "veryfast",
                 "-crf", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", str(part)])
        src = str(part.resolve()); info = probe(src)
    audio = work / "talk.mp3"
    if not audio.exists():
        run([FFMPEG, "-y", "-v", "error", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", str(audio)])
    cache = work / "clips.gemini.json"; spend = 0.0
    try:
        if cache.exists():
            res = json.loads(cache.read_text(encoding="utf8"))
        else:
            res, spend = gem.call(in_parts(audio, info["duration"], work) + [{"text": GUEST.format(n=a.n, who=a.guest, part=PART)}] if a.guest
                                  else [gem.media_part(audio, "audio/mp3"), {"text": PROMPT.format(n=a.n)}])
            for c in res.get("clips", []) if a.guest else []:
                c["start"] += (c["part"] - 1) * PART; c["end"] = c["start"] + c["seconds"]
            cache.write_text(json.dumps(res, indent=1, ensure_ascii=False), encoding="utf8"); log_spend(work, "find clips", spend)
        sil = silences(src)
        rows = []
        clips = res.get("clips", [])[: a.n]
        latest = max([c.get("end", 0) for c in clips] + [info["duration"]])
        k = 1 if a.guest else info["duration"] / latest  # shrink drifted timestamps back inside the recording
        for i, c in enumerate(clips, 1):
            cw = work / f"clip{i}"; cw.mkdir(exist_ok=True)
            ls_, le_, c3 = locate(audio, c, info["duration"], k, work, i); spend += c3
            if ls_ is None:
                ls_, le_, c3 = locate(audio, c, info["duration"], k, work, i, pad=90); spend += c3
            if ls_ is None:
                print(f"clip{i}: couldn't locate '{c.get('hook', '')[:50]}', skipped"); continue
            s = max(0.0, snap(ls_, sil, "start")); e = min(info["duration"], snap(le_, sil, "end"))
            plan = [{"line": "C1", "script": c.get("transcript", ""), "take": 1, "src": src, "start": round(s, 3), "end": round(e, 3),
                     "pieces": tighten(s, e, sil), "spoken": c.get("transcript", ""), "clean": True, "complete": True,
                     "delivery": None, "issues": "", "alternatives": 0}]
            overlays = [{"from": "C1", "to": None, "text": c.get("title", ""), "until_s": 2.5}]
            notes, extra = [], {}
            if a.guest:
                w0, w1 = max(0.0, s - 0.5), min(info["duration"], e + 0.5)
                vert, shots, notes, c4 = reframe.reframe(src, w0, w1, cw, i); spend += c4
                p = plan[0]; p["src"] = str(vert.resolve())
                p["start"], p["end"] = round(p["start"] - w0, 3), round(p["end"] - w0, 3)
                p["pieces"] = [[round(x - w0, 3), round(y - w0, 3)] for x, y in p["pieces"]]
                overlays[0].pop("until_s")
                extra = {"brand": {**edit.BRAND, "top_bg": "#15181D", "top_text": "#FFFFFF", "top_size": 74, "cap_margin": 400, "seam": reframe.AREA // 2 - 60}}
                if sum(x["to"] - x["from"] for x in shots if x["layout"] == "stack") > (w1 - w0) / 2:
                    extra["captions_split"] = (0, 9999)
                notes = ["shots: " + ", ".join(f"{x['from']:.1f}-{x['to']:.1f} s {x['layout']}" for x in shots)] + notes
            timeline(plan)
            words, c2 = word_times(plan, cw); spend += c2
            if a.guest and words.get("C1"):
                heard = [w["w"] for w in words["C1"]]
                words["C1"], cut = edit.cut_fillers(plan[0], words["C1"], edit.quiet_points(plan[0]["src"])); timeline(plan)
                notes.append(f"{cut} ums and doubled words cut out: listen once for clean joins")
            total, timed, shown = render(plan, overlays, words, cw, **extra)
            (cw / "overlays.json").write_text(json.dumps(overlays, ensure_ascii=False), encoding="utf8")
            qa = auto_qa(plan, [], cw, total, timed, shown)
            # Kept so versions.py can make the other shapes, and so a cut can be changed by hand.
            (cw / "edl.json").write_text(json.dumps(plan, indent=1, ensure_ascii=False), encoding="utf8")
            (cw / "words.json").write_text(json.dumps({"key": [[p["line"], p["src"], p["pieces"]] for p in plan], "lines": words}, ensure_ascii=False), encoding="utf8")
            if a.guest:
                (cw / "brand.json").write_text(json.dumps(extra["brand"]), encoding="utf8")
                meta = json.loads((cw / "meta.json").read_text(encoding="utf8"))
                (cw / "meta.json").write_text(json.dumps({**meta, "layout": "guest"}), encoding="utf8")
                # Script checks don't apply to a conversation. What matters: did both listens hear the same words?
                plain = lambda ws: re.sub(r"[^a-z0-9 ]", "", " ".join(ws).lower()).split()  # noqa: E731
                same = difflib.SequenceMatcher(None, plain(heard), plain(c.get("transcript", "").split())).ratio() if words.get("C1") else 0
                qa = [r for r in qa if r[0][0] not in "126"] + [("Words heard the same twice", same >= 0.9, f"{same:.0%} the same: read the captions against the sound")]
            rows.append((i, c, total, qa))
            L = [f"# Clip {i}: {c.get('title')}", "", f"- Source {s:.1f}→{e:.1f} s · output {total:.1f} s · score {c.get('score')}/10",
                 f"- Hook: {c.get('hook')}", f"- Point: {c.get('point')}", f"- Why: {c.get('why')}",
                 f"- Weakness vs scripted: {c.get('weakness')}", f"- Claims flags: {c.get('claims_flags') or 'none'}"] + [f"- Look at: {x}" for x in notes] + ["",
                 "| Check | Result | Detail |", "|---|---|---|"] + [f"| {k} | {'PASS' if ok else 'CHECK'} | {d} |" for k, ok, d in qa]
            (cw / "REPORT.md").write_text("\n".join(L) + "\n", encoding="utf8")
    finally:
        gem.cleanup()
    L = [f"# Unscripted clips: {Path(a.talk).name}", "", f"- Recording {info['duration']:.0f} s · {len(rows)} clips · Gemini ${spend:.3f} · "
         f"processing {time.time() - t0:.0f} s", f"- Overall: {res.get('overall', '')}", "",
         "| Clip | Title | Length (s) | Score | Auto-QA to check | Claims flags |", "|---|---|---|---|---|---|"]
    for i, c, total, qa in rows:
        L.append(f"| clip{i} | {c.get('title')} | {total:.1f} | {c.get('score')} | {sum(1 for _, ok, _ in qa if not ok)} | {c.get('claims_flags') or 'none'} |")
    L += ["", "Compare these with the scripted edits on the Gate 1 timing sheet (C01): hook strength, one clear point, pace, and minutes to an accepted export."]
    (work / "CLIPS.md").write_text("\n".join(L) + "\n", encoding="utf8")
    print(f"-> {work / 'CLIPS.md'}")


if __name__ == "__main__":
    main()
