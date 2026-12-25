"""Turn a wide interview (one or two people, screen shares, cuts between cameras) into a 9:16 picture (24 Dec 2026).

Used by clips.py --guest. For every camera shot in the window:
  one person talking   -> crop on that person (never on whoever is only listening)
  two people talking   -> both, stacked
  nobody big enough    -> the whole picture, on a blurred copy of itself (screen shares, title cards)
The headline sits in its own band above the picture, so it never covers a face.
Faces: YuNet (MIT, models/). Who is talking: Gemini watches a small copy; mouth movement is a second opinion, and a
disagreement is reported for a human to check.
"""
import site
import subprocess
import sys
from pathlib import Path

sys.path.append(site.getusersitepackages())  # python -I leaves this out, and OpenCV lives there
import cv2  # noqa: E402
import numpy as np  # noqa: E402

import gem  # noqa: E402
from edit import BT709, FFMPEG, HDR_TO_SDR, log_spend, probe, run  # noqa: E402

W, H, BAND = 1080, 1920, 370
AREA = H - BAND
BG = (29, 24, 21)  # BGR of #15181d
FPS = 30
YUNET = Path(__file__).resolve().parent / "models" / "face_detection_yunet_2023mar.onnx"

WHO = """This is a short clip from an interview. These are its camera shots, in seconds: {shots}.
For each shot say who is TALKING (moving their mouth to the words you hear), not who is listening.
Return JSON only: {{"shots": [{{"shot": 1, "talking": [{{"face": [ymin, xmin, ymax, xmax], "tile": [ymin, xmin, ymax, xmax]}}]}}]}}
"talking" lists each visible person who says at least one full sentence in that shot; quick "yeah" or "mm-hm" doesn't count.
Boxes are 0-1000. "tile" is the video picture that person is in: the whole frame [0, 0, 1000, 1000] for a normal camera shot,
or just their own window or half when it's a video call, without its borders or buttons. Empty list if nobody talking is visible."""


def window(src, a, b, work):
    out = work / "window.mp4"
    run([FFMPEG, "-y", "-v", "error", "-ss", f"{a:.3f}", "-i", str(src), "-t", f"{b - a:.3f}", "-vf",
         f"{HDR_TO_SDR if probe(src)['hdr'] else ''}fps={FPS},setsar=1", "-c:v", "libx264", "-preset", "fast", "-crf", "10", "-pix_fmt", "yuv420p", *BT709, "-c:a", "aac", "-b:a", "192k", str(out)])
    return out


def frames(path):
    cap = cv2.VideoCapture(str(path))
    while True:
        ok, f = cap.read()
        if not ok:
            break
        yield f
    cap.release()


def find_shots(path, min_len=12):
    cuts, prev, n = [0], None, 0
    for n, f in enumerate(frames(path), 1):
        g = cv2.resize(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (64, 36), interpolation=cv2.INTER_AREA).astype(np.int16)
        if prev is not None and np.abs(g - prev).mean() > 22 and (n - 1) - cuts[-1] >= min_len:
            cuts.append(n - 1)
        prev = g
    return [(a, b) for a, b in zip(cuts, cuts[1:] + [n]) if b > a]


def track(path, shots):
    """Per shot: people as median face boxes (x, y, w, h), with how much their mouth moves."""
    det, res, i = None, [[] for _ in shots], 0
    for n, f in enumerate(frames(path)):
        while n >= shots[i][1]:
            i += 1
        if (n - shots[i][0]) % 3:
            continue
        h, w = f.shape[:2]
        if det is None:
            det = cv2.FaceDetectorYN.create(str(YUNET), "", (w, h), 0.7, 0.3, 50)
        _, faces = det.detect(f)
        g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
        for r in (faces if faces is not None else []):
            x, y, fw, fh = r[:4]
            m = (r[10:12] + r[12:14]) / 2  # middle of the mouth
            x0, x1 = int(max(0, m[0] - fw * .25)), int(m[0] + fw * .25)
            y0, y1 = int(max(0, m[1] - fh * .12)), int(m[1] + fh * .18)
            patch = g[y0:y1, x0:x1]
            patch = cv2.resize(patch, (32, 20)).astype(np.float32) if patch.size else None
            for t in res[i]:
                lx, ly, lw, lh = t["b"][-1]
                if abs(lx + lw / 2 - x - fw / 2) < max(lw, fw) * .8 and abs(ly + lh / 2 - y - fh / 2) < max(lh, fh) * .8:
                    break
            else:
                t = {"b": [], "p": None, "m": []}; res[i].append(t)
            if t["p"] is not None and patch is not None:
                t["m"].append(float(np.abs((patch - patch.mean()) - (t["p"] - t["p"].mean())).mean()))
            t["b"].append((x, y, fw, fh)); t["p"] = patch
    out = []
    for (a, b), ts in zip(shots, res):
        seen = max(1, (b - a) // 3)
        ppl = [{"box": tuple(np.median(np.array(t["b"]), axis=0)), "mouth": float(np.mean(t["m"])) if t["m"] else 0.0,
                "drift": float(np.ptp([q[0] + q[2] / 2 for q in t["b"]]))} for t in ts if len(t["b"]) >= seen * .4]
        out.append(sorted(ppl, key=lambda p: p["box"][0]))
    return out


def who_talks(path, shots, work, i):
    small = work / "small.mp4"
    run([FFMPEG, "-y", "-v", "error", "-i", str(path), "-vf", "scale=-2:360,fps=10", "-c:v", "libx264", "-crf", "28", "-c:a", "aac",
         "-b:a", "48k", str(small)])
    txt = "; ".join(f"{k}: {a / FPS:.1f}-{b / FPS:.1f}" for k, (a, b) in enumerate(shots, 1))
    res, cost = gem.call([gem.media_part(small, "video/mp4"), {"text": WHO.format(shots=txt)}])
    log_spend(work, f"who talks clip{i}", cost)
    return {s.get("shot"): s for s in res.get("shots", [])}, cost


def crop_for(face, ratio, w, h, zoom, tile=None, frame=None):
    """A crop of the given width/height ratio around a face: eyes about 40% down, never outside their own picture."""
    x, y, fw, fh = face
    x0, y0, x1, y1 = 0, 0, w, h
    if tile and len(tile) == 4:
        t = (tile[1] / 1000 * w, tile[0] / 1000 * h, tile[3] / 1000 * w, tile[2] / 1000 * h)
        if t[0] <= x and t[1] <= y + fh * .3 and t[2] >= x + fw and t[3] >= y + fh and (t[2] - t[0] < w * .97 or t[3] - t[1] < h * .97):
            m = h * .015  # step inside the edge: the box is only roughly right
            x0, y0, x1, y1 = t[0] + m, t[1] + m, t[2] - m, t[3] - m
    ch = float(min(max(fh * zoom, h * .55), y1 - y0)); cw = ch * ratio
    if cw > x1 - x0:
        cw = x1 - x0; ch = cw / ratio
    cx = float(np.clip(x + fw / 2 - cw / 2, x0, x1 - cw)); cy = float(np.clip(y + fh * .45 - ch * .40, y0, y1 - ch))
    box = (int(cx), int(cy), int(cw), int(ch))
    if frame is not None:
        top, bottom = full_edges(frame, box, face)
        if top or bottom:
            t = [(top or cy) / h * 1000, cx / w * 1000 - 1, (bottom or cy + ch) / h * 1000, (cx + cw) / w * 1000 + 1]
            if (t[2] - t[0]) * h / 1000 >= fh * 1.3:
                y0, y1 = t[0] * h / 1000, t[2] * h / 1000
                ch = min(ch, y1 - y0); cw = ch * ratio
                cx = float(np.clip(x + fw / 2 - cw / 2, x0, x1 - cw)); cy = float(np.clip(y + fh * .45 - ch * .40, y0, y1 - ch))
                box = (int(cx), int(cy), int(cw), int(ch))
    return box


def full_edges(f, box, face):
    """A line right across the crop above the head or below the chin is a window's edge: stay inside it."""
    x, y, cw, ch = box
    g = cv2.cvtColor(f[y:y + ch, x:x + cw], cv2.COLOR_BGR2GRAY).astype(np.int16)
    line = (np.abs(g[3:] - g[:-3]) > 28).mean(axis=1) > .88
    rows = np.flatnonzero(line) + y + 1
    head, chin = face[1] - face[3] * .15, face[1] + face[3] * 1.05
    top = [r for r in rows if r < head]; bottom = [r for r in rows if r > chin]
    return (max(top) + 4 if top else None), (min(bottom) - 4 if bottom else None)


def put(canvas, f, box, y, hh):
    x, yy, cw, ch = box
    canvas[y:y + hh] = cv2.resize(f[yy:yy + ch, x:x + cw], (W, hh), interpolation=cv2.INTER_CUBIC)


def plan_shots(shots, people, said, w, h, mids):
    """[(layout, boxes)] per shot, plus things a human should look at."""
    plan, notes = [], []
    for k, ((a, b), ppl) in enumerate(zip(shots, people), 1):
        big = [p for p in ppl if p["box"][3] >= h * .11]
        s = said.get(k, {})
        at = f"{a / FPS:.1f}-{b / FPS:.1f} s"
        talk = []
        for v in s.get("talking") or []:
            t = v.get("face") or []
            if len(t) == 4 and big:
                cx = (t[1] + t[3]) / 2000 * w
                p = min(big, key=lambda q: abs(q["box"][0] + q["box"][2] / 2 - cx))
                if abs(p["box"][0] + p["box"][2] / 2 - cx) < w * .15 and p not in talk:
                    p["tile"] = v.get("tile"); talk.append(p)
        if not big:
            plan.append(("fit", [])); continue
        if not talk:
            if len(big) == 1 and not s.get("talking"):
                talk = big; notes.append(f"{at}: the person on screen may only be listening")
            else:
                talk = [max(big, key=lambda p: p["mouth"])]; notes.append(f"{at}: talker picked by mouth movement only")
        elif len(big) > 1 and len(talk) == 1 and (b - a) > FPS * 3:
            m = max(big, key=lambda p: p["mouth"])
            if m is not talk[0] and m["mouth"] > talk[0]["mouth"] * 1.25:
                notes.append(f"{at}: check the right person is shown")
        talk = sorted(talk[:2], key=lambda p: p["box"][0])
        if len(talk) == 2:
            plan.append(("stack", [crop_for(p["box"], W / (AREA / 2), w, h, 2.6, p.get("tile"), mids[k - 1]) for p in talk]))
        else:
            c = crop_for(talk[0]["box"], W / AREA, w, h, 3.4, talk[0].get("tile"), mids[k - 1])
            if talk[0]["drift"] > c[2] * .35:
                notes.append(f"{at}: they move a lot, check they stay in frame")
            plan.append(("one", [c]))
    return plan, notes


def reframe(src, a, b, work, i=1):
    """Returns (path of the 9:16 window, shot layouts, notes, cost). Time 0 of the result is second `a` of the source."""
    win = window(src, a, b, work)
    shots = find_shots(win)
    people = track(win, shots)
    said, cost = who_talks(win, shots, work, i)
    want = {(s + e) // 2: k for k, (s, e) in enumerate(shots)}
    mids = [None] * len(shots)
    for n, f in enumerate(frames(win)):
        if n in want:
            mids[want[n]] = f
    h, w = mids[0].shape[:2]
    plan, notes = plan_shots(shots, people, said, w, h, mids)
    if h < 1080:
        notes.append(f"source is only {h}p, so the picture will look soft")
    out = work / "vertical.mp4"
    p = subprocess.Popen([FFMPEG, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-i", str(win), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "fast", "-crf", "10",
                          "-pix_fmt", "yuv420p", *BT709, "-c:a", "copy", str(out)], stdin=subprocess.PIPE)
    k = 0
    for n, f in enumerate(frames(win)):
        while n >= shots[k][1]:
            k += 1
        kind, boxes = plan[k]
        c = np.empty((H, W, 3), np.uint8); c[:] = BG
        if kind == "one":
            put(c, f, boxes[0], BAND, AREA)
        elif kind == "stack":
            put(c, f, boxes[0], BAND, AREA // 2); put(c, f, boxes[1], BAND + AREA // 2, AREA - AREA // 2)
        else:
            cw = int(h * W / AREA); small = cv2.resize(f[:, (w - cw) // 2:(w + cw) // 2], (108, AREA // 10))
            c[BAND:] = (cv2.resize(cv2.GaussianBlur(small, (0, 0), 6), (W, AREA)) * .45).astype(np.uint8)
            fh = int(W * h / w); y = BAND + (AREA - fh) // 3
            c[y:y + fh] = cv2.resize(f, (W, fh), interpolation=cv2.INTER_AREA)
        p.stdin.write(c.tobytes())
    p.stdin.close()
    if p.wait():
        raise RuntimeError("couldn't write the vertical video")
    return out, [{"from": s / FPS, "to": e / FPS, "layout": kind} for (s, e), (kind, _) in zip(shots, plan)], notes, cost
