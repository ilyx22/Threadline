# What goes on screen, and why
Read this before planning any video. The styles decide how it looks. This decides whether it makes sense.

**The one rule: a picture has to do something the words can't.** If it only repeats the sentence or decorates it, leave the speaker on screen.

Where this comes from: 125 beats across five reels in the look we're matching (25 Dec 2026), sorted by what each picture does. Timings and descriptions were read by Gemini and spot-checked by eye.

| What the picture does | Share of beats |
|---|---|
| Nothing: the speaker carries it | 24% |
| Names the points, one at a time | 19% |
| Gives an example | 14% |
| Shows how things relate | 14% |
| Shows the thing itself | 9% |
| Proves it | 6% |
| Keeps your place | 5% |
| Shows change over time | 4% |
| Shows an amount | 4% |

## 1. Understand the argument first
Write these before thinking about pictures:
- **Takeaway:** the one sentence they'd repeat to a friend.
- **Before and after:** what the viewer believes at the start, and at the end.
- **Shape:** what kind of argument is it? This picks the board.

| The argument is... | Board |
|---|---|
| Something rises, falls, or should go differently | `arc` |
| Do these things in order (up to 5) | `steps` |
| Many ways or reasons (5 to 10) | `timeline` |
| A cycle that feeds itself | `loop` |
| The answer is hidden in something you already have | that thing: `tally`, `page`, `grid` |
| A test they'd fail, or answers that are missing | `checks` |
| This works, that doesn't | `pair` |
| They expect one thing, it's another | `fork` |
| Somebody has to learn or believe something | `figure` |

## 2. Choose one board and stay with it
The biggest difference between his videos and a slideshow: **one picture carries the whole argument, and it changes as he talks.** The old story arc is drawn, then viewers are seen leaving it, then the new arc replaces it, then the camera goes into its first five seconds.
- Return to the board at least twice in anything over 25 seconds. It comes back exactly as it was left.
- New ideas should *change* the board, not replace it. Ask: "what moves on the picture we already have?"
- Leave it only for a real example or for the speaker.
- Never two boards for the same idea.

## 3. Go through it beat by beat
A beat is one thought. It's often shorter than a line. For each one, answer in order:
1. **What does this mean?** In plain words, not the script's words.
2. **What's missing if you only hear it?** Which one, how much, what it looks like, how they connect, or nothing.
3. **Nothing missing? Speaker full screen.** So is any turn ("but", "so", "instead"), feeling, opinion or direct advice. A face does those better.
4. **Something missing? Show exactly that:**

| What's missing | Show |
|---|---|
| "What does that look like?" | The real thing: their screen, their page, a clip |
| "Which one do you mean?" | The camera goes to it, the rest dims |
| "How does it change?" | The line moves, on the word |
| "How are they connected?" | A line drawn between them |
| "How much?" | The amount next to something familiar |
| "Is that true?" | The evidence, with its source |
| "Where are we?" | The board, with this point lit and later ones still blurred |

5. **What stays, and what changes?** One new thing at a time.
6. **Which word brings it in?** The exact word that names it. Never before it's said.

## 4. Make it literal
- Show the sentence, not its topic. "People leave before it gets good" is a line of viewers dropping off *under the part that gets good*. It isn't a sad face or a phone.
- A symbol only works if it was explained or everyone knows it.
- One colour, one meaning, for the whole video. Red is the problem or the point being made, green is what worked, faded is not now.
- An absence has to be drawn. Nobody can see "no answer", but everybody can see an empty box where one should be.
- If two pictures in a row are only words in a box, stop. Give the words something to happen to.
- Unfinished is good. Blur what's coming, so they wait for it.
- Every rule gets an example straight after it, as real as you can get.
- Labels use words that are being said. If the viewer has to read one sentence while hearing another, they do neither.

## 5. Five tests. One fail means change it
1. **Mute:** with the sound off, could a stranger say roughly what the point is?
2. **Swap:** would this picture fit a different sentence just as well? Then it's decoration.
3. **Glance:** is it clear in one second?
4. **Missing:** if you took it away, would the viewer understand less? If not, take it away.
5. **True:** nothing on it is invented. Figures, quotes and logos are real, or it says "example".

## 6. How we run it
1. The **visual-director** agent reads the script and writes `storyboard.json`: the thinking for every beat, then the picture.
2. `director.py check FOLDER` refuses a plan that skips the thinking or breaks a rule.
3. `director.py build FOLDER` turns it into `graphics.json`. Render a draft with `--mockup`.
4. `director.py blind FOLDER` shows the pictures to a viewer who has never seen the script and asks what they mean. A second one compares that with what was said.
5. Anything that fails gets a better picture or goes back to the speaker. **Never fix a failed picture by adding words to it.**
6. A person watches it. The blind viewer catches confusion, not taste.
