# Threadline AI editor (v1.2, 11 Dec 2026)

**Styles, scenes and planning: [STYLES.md](STYLES.md)** (25 Dec 2026). **Start with [EDITING_KIT.md](EDITING_KIT.md)**: the operator guide (shoot day flow, notes to give Claude, branding, platform versions, fixes, VA hand-off).

Gate 1 step 1.4 (C01): can AI editing replace most manual editing, and do clips cut from a free conversation match the directed scripts? These tools are the AI half of that comparison.

## Tools
| Tool | What it does | Cost (Gemini) |
|---|---|---|
| `review_take.py TAKE [--script S.md]` | Coach-style review of one raw take: framing, light, sound, eye line, energy, pace, filler, and the 3 fixes for the next take. Run it on the first test take. | About $0.004 per 10 s |
| `shoot.py FOLDER --out runs/shoot-<date>` | **The one command for a shoot day.** Sorts every file by sound (the spoken slate or the words) and, for silent passes, by picture: script, take, and kind (face / sheet / screen / unscripted / test). Then runs `edit.py` per script with the right b-roll and layout, and writes `SHOOT_REPORT.md`. | About $0.01 per file to sort |
| `edit.py S.md TAKE… --out DIR [--broll F --broll-lines L4-L9 --layout split\|pip]` | One script from all its takes: the best clean attempt at each line, cuts snapped into silences, long pauses tightened, word-timed captions, on-screen text and EXAMPLE tags from the script, split screen (M3 sheet) or picture-in-picture with a round face bubble (M7 screen), -14 LUFS, then auto-QA. | About $0.01 per take, plus about $0.005 for word timings |
| `clips.py TALK --out DIR [--n 4]` | Unscripted recording: picks the N best standalone 20–60 s clips (hook first, one point, clean end), re-finds each one precisely, cuts it with captions and a 2.5 s title, flags claims, then auto-QA. Writes `CLIPS.md`. | About $0.03 for a 90 s test; about $0.05–0.10 expected for 10 min |
| `versions.py FOLDER [--aspects 9x16,4x5,1x1,16x9]` | Platform versions of a finished edit from its clean master: captions and on-screen text re-laid per frame; face edits re-cropped, split/pip fitted whole, 16:9 on a blurred fill. Named `<piece>-<aspect>.mp4`. | Free |
| `director.py lines\|sketch\|check\|build\|blind FOLDER` | Decides what goes on screen and why, before filming. Rules in [DIRECTOR.md](DIRECTOR.md). | Free, `blind` about $0.03 |
| `plan.py FOLDER` | Planning page: hear each line, pick a scene, write what happens, paste a screenshot. Writes `BRIEF.md`. | Free |
| `review.py FOLDER` | Review page: pause and leave notes at the exact second, see every version, approve one. | Free |
| `studio.py library` | The animated scenes behind `--style studio`, all in `studio/library.jpg`. | Free |
| `style.py learn NAME FILES` | Learn a named look from 4 or 5 examples, then `lock` it. | About $0.05 |
| `library.py add FOLDER [--describe]` | Searchable list of all footage in a folder, with picture sheets. | Free, or under $0.01 a file described |
| `gem.py` | Shared Gemini calls: small media inline, large through the Files API (deleted again after each run), retries, cost. | — |

- **ffmpeg:** 9.1 via winget (Gyan.FFmpeg).
- **Key:** read from `.env.research.local`.
- **Output:** `runs/`, which is untracked research-only data. Every Gemini spend is logged to `spend.log` in each output folder.
- **Re-runs are free:** results are cached, so after hand-editing `edl.json` or `overlays.json` a re-run costs nothing.

## Filming-day flow
1. Film a 10-second test take, then run `review_take.py` on it. Fix the 3 things it names.
2. Film each script with 2–3 takes. **Start every take with the slate** ("M3, take 2", then a clap). If you stumble, pause and say the line again; the editor keeps the clean attempt. Stop and start the recording between takes, so each take is its own file.
3. Film the separate passes: the M3 tally sheet from above, and the M7 notes screen recording. They can be silent; the picture sorts them.
4. Copy every file into one folder, then run:
   ```
   python -I scripts/editor/shoot.py "<folder>" --out runs/shoot-2026-12-10
   python -I scripts/editor/clips.py "<the unscripted file>" --out runs/shoot-2026-12-10/unscripted
   ```
5. Watch each `edit.mp4`. Read its `REPORT.md`: auto-QA, the take used for each line, and notes for the next take. Fix by hand where needed, or polish in CapCut.

## Auto-QA (in every REPORT.md)
These are the measurable checks from the 12-point standard:
- **#11:** 1080×1920, H.264, yuv420p;
- **#7:** loudness and true peak;
- **#5:** no dead air over 0.7 s;
- **#4:** starts straight in, with no lines missing;
- **#1:** every line clean and complete;
- **#2:** the words match the script (flags lines to fact-check);
- **#3:** a scan for banned words;
- **#8:** captions timed to the words;
- **#6:** pace in words per minute.

Still human-only: meaning, facts, claims and permissions, hook quality, framing, brand and voice, and sign-off.

## Tested (synthetic only; real footage on 10 Dec)
- **M3** (two TTS takes):
  - all 10 lines found;
  - a stumbled attempt skipped, with the clean retry used;
  - L1–L6 from take 1, L7–L10 from take 2;
  - split screen, EXAMPLE tag L4–L9;
  - 47.5 s output, auto-QA all pass.
- **M7** (one take plus a landscape screen pass):
  - picture-in-picture with the face bubble;
  - EXAMPLE tag to L8;
  - 52.9 s output, auto-QA all pass.
  - A first run caught 0.8 s of dead air, where Gemini had started a line inside a silence. Fixed: any point that lands inside a silence now moves to the speech edge.
- **shoot.py** (5 files, unnamed): sorted 3 face takes by sound, then the silent tally sheet (M3) and screen pass (M7) by picture, and produced both edits.
- **clips.py** (an 86 s TTS talk):
  - 3 clips found, scored 9, 8 and 8, all auto-QA passing.
  - The first version placed one clip at 106 s in an 86 s file (long-audio timestamp drift). Fixed: each clip is now re-found precisely inside a ±25 s window.
- **review_take.py:** the upload, review and delete cycle works.

## v1.2 additions (11 Dec)
- `PLAN.md` before rendering (`--plan-only`); `NOTES.md` project log; `--preview` 540x960 drafts; `--brand brand.json` per client.
- Captions highlight the word being spoken; punch-in (8%) on alternate lines hides take changes.
- `clean.mp4` (no text) kept for `versions.py`; `cuts.jpg` shows a frame either side of every line change.
- Re-tested on the synthetic M3/M7/clips sets: all auto-QA pass, $0 (cached).

## Known limits
- **Takes over about 3 minutes** may have drifting timestamps. Keep one take per file (the shoot card says so).
- **On-screen text** is parsed from the script's bold phrases. Check `overlays.json`: some visual notes, like "views struck through", come out as plain text.
- **No music.** Animation comes from the studio style (`STYLES.md`).
- **Real faces** haven't been tested: framing for the M7 bubble assumes the face sits in the upper-middle of a vertical frame.

## A clip from somebody's own interview (Dream 100)

```
python -I scripts/editor/clips.py INTERVIEW.mp4 --out runs/clips/NAME --n 3 --guest "Name, Company, what they sell" [--near 8:20]
```

- Finds moments where that person is talking, crops to whoever is speaking (or stacks two people), cuts ums, and keeps a headline on for the whole clip.
- `--near` searches 4 minutes either side of a time. Cheaper, and best when we already know the moment.
- About $0.03 to $0.10 of Gemini a run. Runs again from the cache for less.
- Read `clipN/REPORT.md`. Every "Look at" line needs a human: who is on screen, the joins, and the names in the captions.
- 1080p or better. From 720p the picture is soft.
- Other shapes: `python -I scripts/editor/versions.py runs/clips/NAME/clip1`.
- Send it privately. Posting it in public needs their yes.
- Tested on one downloaded show (video call, screen shares, two hosts side by side). The stacked two-person layout has been checked as a picture, not in a finished clip.
