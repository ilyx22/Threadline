---
name: edit-video
description: Edit a Threadline or client short-form video with our own tools. Use when asked to edit footage, make a video in a style, add graphics or scenes to a video, act on BRIEF.md or NOTES_TO_FIX.md, learn a new editing style, or catalogue footage.
---
Tools and rules live in `scripts/editor/`. Read `STYLES.md` first, then the docstring of the tool you need. Run them with `python -I`.

1. **Plan before anything is rendered.** `edit.py ... --plan-only`, then let the owner fill in `plan.py`, or suggest a full plan yourself and show it.
2. **One idea per scene.** The picture must explain the sentence being said. If it only decorates, leave the speaker on screen.
3. **Write `graphics.json`** from the scene list in `studio.py`. Cues are words that are really said: check `words.json`.
4. **Draft first.** `--mockup`, look at `board.jpg` yourself, fix it, then show the owner. Only then the full render.
5. **Read `REPORT.md`** and fix every CHECK you can. Watch the whole video before calling it done, or say that you haven't.
6. **Notes:** work through `NOTES_TO_FIX.md`, render, tell the owner what changed. If a note would apply to the next video too, add it and the reason to `styles/NAME.md`.
7. **Never** invent a figure, quote, logo or result. Never use footage from `runs/references/`. Files need `source` and `rights` (`SOURCES.md`).
8. **Never** lock or approve for the owner. Say what Gemini will cost before a big job.

## What goes on screen (do this before step 3)
Read `scripts/editor/DIRECTOR.md`. Send the script to the **visual-director** agent, which writes `storyboard.json`. Then `director.py check`, `sketch`, `blind`, and the **visual-critic** agent on `sketch.jpg` alone. This works from the script, before filming: `director.py lines FOLDER --script S.md`. Don't write `graphics.json` by hand for the studio style: `director.py build` makes it from the storyboard. Average under 2.5 in the blind test means plan again.
