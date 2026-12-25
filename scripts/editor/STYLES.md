# Choosing and making editing styles (25 Dec 2026)

## The styles
| Style | Looks like | Pick it when |
|---|---|---|
| `simple` | Speaker full screen, plain white captions, cards on top | You want volume, or it should feel made on a phone |
| `explainer` | Dark, a still graphic on top, speaker in a card underneath | One or two graphics, little planning |
| `studio` | Animated scenes, title, one or two words at a time, sound effects | You're explaining an idea and it's worth 15 minutes of planning |

All three are drafts until the owner approves a finished video in them. A client's `brand.json` changes colours and fonts in any of them.
Pictures of every studio scene: `studio/library.jpg`.

## Make a video
**The thinking comes first: read [DIRECTOR.md](DIRECTOR.md).** Steps 1 to 4 need no footage, so the pictures can be agreed before anyone films.
1. `director.py lines runs/edits/NAME --script SCRIPT.md`
2. The visual-director agent writes `storyboard.json`: what each line means, what's missing without a picture, then the picture.
3. `director.py sketch runs/edits/NAME`, and look at `sketch.jpg`.
4. `director.py blind runs/edits/NAME` (about 3 cents): does somebody who never saw the script understand the pictures?
5. Film. Then `edit.py SCRIPT.md TAKES... --out runs/edits/NAME-cut --plan-only`, copy `storyboard.json` in, and `director.py build`.
6. `edit.py ... --style studio --graphics runs/edits/NAME-cut/graphics.json --mockup`. Look at `board.jpg`.
7. The same without `--mockup`. About 5 minutes for a 45 second video.
8. `review.py`: leave notes, approve. `versions.py` makes the other shapes.

`plan.py` shows the director's reasons and the blind viewer's answers beside each line, and takes your own notes and screenshots.
For the simple and explainer styles, skip to step 5: they only need `--graphics`.

## Filming for the studio look
- **Landscape, 4K if the phone has it**, camera at eye level, sitting back so head to mid-chest shows. The editor uses the wide shot for the card and crops in for full screen.
- **Leave a hand's height of space above the head**, or it can't come out of the card.
- Use your hands. They come out of the card too.
- Plain top that isn't the colour of the wall behind, and some depth behind you.
- Upright footage works, but the face comes out bigger than in the look we're matching.

## Rules for the studio look
Read off the screen in the tutorial, then checked on five public reels.
- **Design:** near-black or off-white background. One red per scene. Title on top with the key word underlined or boxed. A literal diagram or a real thing in the middle. Speaker at the bottom. The spoken word as the caption. Never more than one idea on screen. Equal gaps, thin lines, deep glow.
- **Movement:** start fast, settle long. Overlap each move with the next. Never fully still. Blur at the cut. Parts land on their spoken word. Lines draw on, items pop in order. Things slide out, never vanish.
- **Shape of the video:** scenes for the points, speaker full screen for asides and turns. Open on a scene. Go back to an earlier scene when the point comes back.
- **Measured (5 reels):** scenes 66 to 80% of the time, average 72%. A scene lasts 3 to 12 seconds, a speaker shot 2 to 4. Nothing sits still for more than 2 to 4 seconds. The tutorial says something changes every 0.5 to 1 second: that counts parts inside a scene, not cuts.
- **Ours:** figures need a source. Lines without real data say "illustrative". No invented quotes, logos or results.

## What the tutorial does, and what we have
Source: youtube.com/watch?v=TxiP5B4TzTU (Joseph, Video Editing, 21 min). His claims are his own; we haven't tested them.
| His step | Ours |
|---|---|
| Save 20 reference videos of one creator | 5 saved in `runs/references/` (private). `style.py learn` takes 3 to 6 |
| Screenshot every scene and sort them by type (17 types) | 12 boards that change as the story is told, and 24 single scenes, in `studio.py` |
| Write down design, movement, and when and why each is used | This page, and the table in `studio.py` |
| Train a skill: rules, references, fonts, backgrounds | `styles/`, `studio/`, and the `edit-video` skill |
| Ask for a plan before any editing | `plan.py`, with play buttons and pasted references |
| Say what happens on every line, with a picture to copy | Same page, and the director's reason for every picture |
| Preview stills, approve, then render | `--mockup` and `board.jpg` |
| Cut the speaker out, so their head overlaps the card | `compose.py`, with MODNet (Apache 2.0), on this computer |
| Cue sheet, then a sound for everything that moves | `cue_sheet.md`. Sounds are made here, so nothing to license |
| Music | **Not built.** Needs a licensed track |
| A second look by a person | `review.py` |

From the other tutorial (AI editor workflow, pasted by the owner): footage library (`library.py`), 4 to 5 references per style, lock a style once it's right, graphics plan with mock-ups, notes with timestamps, a progress list, two styles from one shoot. He also says plain phone-style videos beat produced ones on Trial Reels. That's one creator's result, and it pulls against the studio look, so test both.

## Adding or improving a style
1. Save 4 or 5 videos of **one** look. `style.py learn NAME FILES...` (about 5 cents).
2. Make one video. Fix it until it's right.
3. Write what you learned in `styles/NAME.md`: what changed **and why**.
4. `style.py lock NAME`. It can't be overwritten after that.

## When a new AI model comes out
Give it the same footage twice: once with our style, once free to do what it likes. Compare time, cost and notes needed. Half an hour, then decide. Use the best model to plan, a cheaper one for the donkey work; the rendering itself uses no AI.
