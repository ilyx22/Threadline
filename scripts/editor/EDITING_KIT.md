# Threadline editing kit (v1.2, 11 Dec 2026)

**Who it's for:** the Threadline operator, Claude Code, and later a VA.

**What it does:** you drop a shoot folder in, tell Claude what you want, approve a plan, and get back finished pieces ready for every platform. Retakes and stumbles are cut, captions are timed to the word with the spoken word highlighted, and each piece is checked against our quality standard.

**Where it came from:** this kit started from a creator's public "Claude video editing kit" (the video-use workflow). It keeps that kit's best habits:
- a plan before any cut;
- notes in plain English;
- a project log;
- fast previews;
- a check at every cut;
- one batch into many versions.

It adds what a done-for-you service needs:
- edits built from scripts, picking the best take of every line;
- per-client branding;
- platform versions;
- auto-QA against the 12-point standard;
- a claims scan;
- no new accounts.

---

## 1. What you need (already set up on the main machine)

| What | Why | Status |
|---|---|---|
| Claude Code | Runs the tools, reads the plans and reports, and turns your notes into edits | Yes |
| Python 3 | Runs `scripts/editor/*.py` | Yes |
| ffmpeg 9.1 | Cuts, renders and checks loudness | Installed via winget (Gyan.FFmpeg) |
| Gemini key | Finds every attempt at every line, gives word timings, sorts files | In `.env.research.local`; never printed |

**Cost:** about $0.01 per take, plus about $0.005 for word timings. Re-runs, previews and platform versions are free because the analysis is cached.

**Not needed:** ElevenLabs, a new account, or a subscription. See §10 for when ElevenLabs would be worth it.

### On a new Windows machine (VA or laptop)
```
winget install Gyan.FFmpeg
winget install Python.Python.3.12
```
Then:
1. Copy the repo.
2. The owner types the Gemini key into `.env.research.local` themselves.
3. Test it with `python -I scripts/editor/edit.py --help`.

The key is never pasted into a chat or a message.

---

## 2. Shoot day to finished pieces

1. **Test take (10 s):**
   ```
   python -I scripts/editor/review_take.py TEST.mp4
   ```
   Fix the 3 things it names: framing, light, sound or eye line.
2. **Film.** Use the shoot card and the teleprompter.
   - Slate every take ("M3, take 2", then a clap).
   - Use one file per take.
   - Stumbled? Pause and say the line again.
3. **One folder.** Copy everything in without renaming.
4. **Sort and plan:**
   ```
   python -I scripts/editor/shoot.py "<folder>" --out runs/shoot-<date>
   ```
   Each piece gets `PLAN.md`, `edit.mp4` and `REPORT.md`. For plan-only on one piece, use `edit.py … --plan-only`.
5. **Read `PLAN.md`** (30 seconds): which take each line comes from, and the exact words. Redirect now. It saves a re-render.
6. **Preview, if you're unsure:**
   ```
   edit.py … --preview
   ```
   This makes a 540×960 draft in seconds.
7. **Look at `cuts.jpg`.** It shows a frame either side of every line change. Jumps, blinks and mid-word cuts show up at a glance.
8. **Watch `edit.mp4` once, then give notes in plain English** (§5). Claude edits `edl.json`, `overlays.json` or `brand.json` and re-renders for free.
9. **Platform versions:**
   ```
   python -I scripts/editor/versions.py runs/shoot-<date>/M3
   ```
   This writes `M3-9x16`, `M3-4x5`, `M3-1x1` and `M3-16x9` (§6).
10. **Human QA** (the 12-point items auto-QA can't judge), then **client approval** of the exact file.
11. **Unscripted block:**
    ```
    python -I scripts/editor/clips.py TALK.mp4 --out runs/shoot-<date>/unscripted
    ```
    This gives the best 3–4 standalone clips.

`NOTES.md` in each folder logs every run, so "pick up where we left off" works for any session or a VA.

---

## 3. How an edit works (know this to know what to ask for)

1. **Script in.** It reads the script table (`| L1 | line |`) and the on-screen notes, including the EXAMPLE tags.
2. **Listen.** Gemini finds every attempt at every line in every take, scoring whether each is clean, complete and well delivered. ffmpeg finds the real silences.
3. **Choose.** It takes the best clean attempt of each line across all takes. Cut points snap into silences, and long pauses inside a line are tightened.
4. **Plan.** It writes `PLAN.md` and `edl.json`. Nothing has been rendered yet.
5. **Word timings.** These give captions on the exact words.
6. **Build.**
   - Face, split (sheet below) or pip (screen plus face bubble).
   - Punch-in on alternate lines, which hides the jump between takes.
   - Brand captions with the spoken word highlighted.
   - On-screen text.
   - Audio at -14 LUFS with micro-fades at every cut.
7. **Check.** Auto-QA covers format, loudness, dead air, starting straight in, clean lines, wording against the script, banned words and claims, caption timing and pace. `cuts.jpg` covers the cuts.
8. **Report.** `REPORT.md` covers the QA, the take used per line, and notes for the next recording.

**The mental model:** once the footage is a list of timed lines and words, editing is choosing lines and deciding what's on screen while they play. That's why notes work so well.

---

## 4. Branding per client (`brand.json`)

You don't need a brand guide. Give Claude the client's website and it fills this in.

Any key you leave out uses the default.
```json
{
  "font": "Arial",
  "caption_size": 74,
  "uppercase": true,
  "max_words": 3,
  "text": "#FFFFFF",
  "outline": "#000000",
  "highlight": "#F2C14E",
  "highlight_active": true,
  "punch_in": true,
  "punch_zoom": 1.08,
  "tag_bg": "#000000",
  "top_bg": "#FFFFFF",
  "top_text": "#000000",
  "fontsdir": null
}
```

**How to set it up for a client:**
- Store it as `clients/<client>/brand.json` (in `runs/`, untracked) and pass `--brand`.
- For the client's own font, put the .ttf files in a folder and set `fontsdir`. Check the font's licence first.
- **Calm look** (finance, legal): set `"uppercase": false, "max_words": 5, "punch_in": false`.

---

## 5. What to tell Claude (copy and paste; swap the [brackets])

**Process a shoot**
> Process the shoot in [folder] with the editor kit. Show me each piece's PLAN.md summary before rendering anything that has flags.

**Plan only**
> Plan [M3] from these takes, but don't render. Tell me which take each line comes from and anything flagged.

**Notes after watching.** Say it like you'd say it to an editor:

| You say | What Claude changes |
|---|---|
| "Use take 1 for L4." | `edl.json`: swap L4's source and in/out |
| "Start L2 on 'most founders'." | L2's in-point, from the word timings |
| "Leave a bit more air after L6." | Widens the pause kept after L6 |
| "The cut into L5 clips a word. Pad it." | Moves L5's in-point earlier, then checks `cuts.jpg` |
| "The EXAMPLE tag should stay until L9." | `overlays.json`: the tag's end line |
| "Captions too shouty." | `brand.json`: uppercase off, larger groups |
| "Too zoomy." | `brand.json`: punch_in off, or punch_zoom 1.04 |
| "Make it feel less rushed." | Loosens the pause-tightening (`keep` up) and re-renders |

**Clips from the unscripted block**
> Run clips.py on [file]. Give me the 3–4 best standalone clips with titles, and flag any claim that needs a source.

**Platform versions**
> Make platform versions of [M3, M1] for LinkedIn and Shorts.

**Restyle captions only (no re-cut)**
> Keep the edit. Captions in [full sentences / 2-word chunks], [brand colour] highlight, kept clear of the face and the sheet.

---

## 6. Platform versions

| File | Size | Where it goes | How it's framed |
|---|---|---|---|
| `-9x16` | 1080×1920 | Reels, TikTok, Shorts | The master edit |
| `-4x5` | 1080×1350 | LinkedIn and Instagram feed | Face edits re-cropped around the face. Split and pip fitted whole on a dark ground, so the sheet or screen stays readable |
| `-1x1` | 1080×1080 | LinkedIn alternative | As 4x5 |
| `-16x9` | 1920×1080 | YouTube and LinkedIn landscape | The vertical edit centred on a blurred fill |

Captions and on-screen text are laid out again for each frame, not cropped. File names carry the piece and the aspect, so when one performs we know exactly what to make more of.

---

## 7. One script, many versions (hooks)

This is the "ad creative" habit from the source kit, used for organic posts and later for paid amplification.

- **Keep the same:** the angle, the body and the call to action.
- **Change:** the hook. Film 3 hook variations at the start of the session, slated "M3, hook B".
- **Today:** Claude builds one `edl.json` per hook by swapping L1's source and renders each one, named `M3-hookB-4x5.mp4`.
- **Next build:** automatic pairing of every hook with every aspect.
- **Rule:** test a hook across 2–3 posts before judging it (method rule: never on one post).

---

## 8. Quality and claims (before anything reaches a client)

- **Auto-QA in `REPORT.md`:** every row PASS, or explained.
- **`cuts.jpg`:** no jump that looks like a glitch, and no blink at a cut.
- **The human-only 12-point items:**
  - meaning;
  - facts;
  - claims and permissions (no guarantees, outcomes or invented results; EXAMPLE tags on hypotheticals);
  - hook quality;
  - framing;
  - brand and voice;
  - sign-off.
- **The client approves the exact file that gets posted.**

---

## 9. Fixes

| Problem | Fix |
|---|---|
| "no script lines found" | The script needs a table with `\| L1 \| … \|` rows. Use the phase4 templates |
| A file sorted to the wrong script | Slate the next shoot. For now, run `edit.py` on the right files by hand |
| A line marked missing | Read the take notes in REPORT.md. Usually the line wasn't recorded cleanly in any take: re-film just that line (one line, one file) and re-run with it added |
| Captions drift a little | Word timings fell back to syllables (QA row 8). Re-run; if it persists on real footage, see §10 |
| Cut clips a word | Give the note "pad the cut into Lx" |
| Renders slow | Use `--preview` while iterating, and do the full render once |
| "ffmpeg not found" | `winget install Gyan.FFmpeg`, then restart the terminal |
| Footage over about 3 min per file | Timestamps can drift. Keep one take per file (it's on the shoot card) |

---

## 10. Compared with video-use, and the one open choice

- **We took:**
  - plan before cut;
  - notes in plain English;
  - a project log;
  - previews;
  - a check at every cut;
  - branding by file;
  - one batch into many versions;
  - a VA can run it.
- **We kept our own approach for:**
  - script-driven take choice (video-use edits from a transcript; we edit against an approved script, which our delivery needs);
  - auto-QA and the claims scan;
  - layouts for the tally-sheet and screen passes.
- **Not yet built:** animated motion graphics (numbers, lists, lower thirds). For now that's CapCut for the pieces that need it. Gate 1 will show whether it matters.
- **Open choice:** ElevenLabs transcription gives sharper word timestamps than our Gemini timing. It needs an ElevenLabs account and pay-as-you-go spend, so it's the **owner's decision**, and only worth it if Gate 1 shows caption timing problems on real footage.

---

## 11. Handing it to a VA

- **What they get:** this file, the footage folder, and Claude Code on a machine where the owner has typed in the key.
- **What they run:** `shoot.py`, `versions.py` and `clips.py`, plus notes through Claude.
- **What they never do:** post, message clients, approve claims, or see keys.
- **Data:** footage stays local in `runs/`. Gemini uploads are deleted automatically after each run.
