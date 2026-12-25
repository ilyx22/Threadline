"""Puts the studio picture together, frame by frame: background, scenes, then the speaker cut out so their head and hands come
out of the card (25 Dec 2026). Used by studio.py.

The speaker looks best filmed landscape, or well back: wide in the card, close when full screen. Upright phone footage works,
but the face is as big in the card as the frame allows.
The cut-out is MODNet (Apache 2.0, models/), run on this computer. Nothing is uploaded.
"""
import os
import site
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")
sys.path.append(site.getusersitepackages())
import cv2  # noqa: E402
import numpy as np  # noqa: E402

HERE = Path(__file__).resolve().parent
W, H, ABOVE = 1080, 1920, 300


def faces(video, n=15):
    """Middle of the face across the video: (x, y, w, h) in the video's own pixels. None if there's no face."""
    cap = cv2.VideoCapture(str(video)); total = int(cap.get(7)); got = []
    for i in range(n):
        cap.set(1, int(total * (i + 0.5) / n)); ok, f = cap.read()
        if not ok:
            continue
        k = 640 / max(f.shape[:2]); s = cv2.resize(f, None, fx=k, fy=k); h, w = s.shape[:2]
        _, r = cv2.FaceDetectorYN.create(str(HERE / "models/face_detection_yunet_2023mar.onnx"), "", (w, h), 0.7, 0.3, 10).detect(s)
        if r is not None:
            got.append(np.array(max(r, key=lambda b: b[2] * b[3])[:4]) / k)
    cap.release()
    return [float(v) for v in np.median(np.array(got), axis=0)] if got else None


class CutOut:
    def __init__(self, workers):
        import onnxruntime as ort
        o = ort.SessionOptions(); o.intra_op_num_threads = max(1, (os.cpu_count() or 4) // workers)
        self.s = ort.InferenceSession(str(HERE / "models/modnet.onnx"), o, providers=["CPUExecutionProvider"])

    def __call__(self, f):
        h, w = f.shape[:2]; k = 512 / min(h, w); size = tuple(int(round(v * k / 32) * 32) for v in (w, h))
        x = cv2.cvtColor(cv2.resize(f, size, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB).astype(np.float32) / 127.5 - 1
        return self.s.run(None, {"input": x.transpose(2, 0, 1)[None]})[0][0, 0]


def reader(path, step):
    cap = cv2.VideoCapture(str(path)); i = 0
    while cap.grab():
        if i % step == 0:
            yield cap.retrieve()[1]
        i += 1
    cap.release()


def head_top(video, face, cut):
    """The real top of the hair or hat, from the cut-out itself: the highest of 7 frames, ignoring one odd one."""
    cap = cv2.VideoCapture(str(video)); total = int(cap.get(7)); tops = []
    for i in range(7):
        cap.set(1, int(total * (i + 0.5) / 7)); ok, f = cap.read()
        if not ok:
            continue
        a = cv2.resize(cut(f), (f.shape[1], f.shape[0])); x0, x1 = int(face[0] + face[2] * 0.25), int(face[0] + face[2] * 0.75)
        rows = np.flatnonzero(a[:int(face[1] + face[3] * 0.5), max(0, x0):x1].mean(axis=1) > 0.5)
        if len(rows):
            tops.append(rows[0])
    cap.release()
    return float(sorted(tops)[min(1, len(tops) - 1)]) if tops else max(0.0, face[1] - face[3] * 0.42)


def place(src_w, src_h, face, card, hair=0.0):
    """How the whole frame is scaled and moved so the speaker sits in the card: (scale, x, y)."""
    s = card["w"] / src_w
    if not face:
        return max(s, (H - card["y"]) / src_h), W / 2 - src_w * max(s, (H - card["y"]) / src_h) / 2, card["y"]
    fx, fy, fw, fh = face
    if src_w > src_h:  # room to choose: head about as big as in the look we're matching
        s = max(s, min(172 / fh, 1.7 * s))
    s = max(s, (H - card["y"] + 72) / max(src_h - hair, 1))  # big enough to reach the bottom with the hair above the card
    x = min(card["x"], max(card["x"] + card["w"] - src_w * s, W / 2 - (fx + fw / 2) * s))
    y = min(card["y"], max(H - src_h * s, card["y"] - 72 - hair * s))
    return s, x, y


def compose(source, tl, frames, step, scale, ffmpeg, enc, bt709, audio_args, out, cwd, fps=30):
    """source = the cut without text (landscape if it was filmed that way). frames = the scene pictures. Returns things to look at."""
    notes, card = [], tl["card"]; cap = cv2.VideoCapture(str(source)); sw, sh = int(cap.get(3)), int(cap.get(4)); cap.release()
    face = faces(source); wide = sw > sh
    if not face:
        notes.append("no face found: check how the speaker sits in the card")
    workers = 4; cut = CutOut(workers); prev = None
    ps, px, py = place(sw, sh, face, card, head_top(source, face, cut) if face else 0.0)
    if face and face[3] * ps > 330:
        notes.append("the speaker's face is big in the card. Film landscape, or further back, to match the look")
    if py > card["y"] - 40:
        notes.append("there's no room above the speaker's head in the footage, so it can't come out of the card. Leave space above when filming")
    ow, oh = int(W * scale), int(H * scale)
    M = np.float32([[ps * scale, 0, px * scale], [0, ps * scale, py * scale]])
    win = [(a, b) for s in tl["scenes"] for a, b in s["windows"]]
    talk, last = [], 0.0
    for a, b in sorted(win) + [(1e9, 1e9)]:
        if a - last > 0.02:
            talk.append((last, a))
        last = max(last, b)
    cy = int(card["y"] * scale); y0 = max(0, cy - int(ABOVE * scale)); c0, c1 = int(card["x"] * scale), int((card["x"] + card["w"]) * scale)
    ramp = np.clip((np.arange(oh - y0) / (60 * scale)), 0, 1).astype(np.float32)[:, None]  # hands fade at the very top of their room
    outside = np.ones((oh - y0, ow), np.float32); r = int(card["r"] * scale); m = np.zeros((oh - y0, ow), np.uint8)
    cv2.rectangle(m, (c0, cy - y0 + r), (c1 - 1, oh), 255, -1); cv2.rectangle(m, (c0 + r, cy - y0 + max(2, int(5 * scale))), (c1 - r, cy - y0 + r), 255, -1)  # the speaker covers the card's top edge
    for cx in (c0 + r, c1 - r - 1):
        cv2.circle(m, (cx, cy - y0 + r), r, 255, -1, cv2.LINE_AA)
    outside -= m.astype(np.float32) / 255  # inside the card the footage is already there
    readers = {i: None for i in range(len(tl["videos"]))}

    def view(f, t):
        """Speaker full screen, always moving a little."""
        n = next((i for i, (a, b) in enumerate(talk) if a - 0.02 <= t < b), 0); a, b = talk[n] if talk else (0, 1); b = min(b, a + 60)
        k = min(max((t - a) / max(b - a, 2.0), 0), 1); z = 1.0 + 0.07 * (k if n % 2 == 0 else 1 - k)
        s = max(W / sw, H / sh) * z
        cx = face[0] + face[2] / 2 if face and wide else sw / 2; hy = face[1] + face[3] / 2 if face else sh / 2
        x = min(0, max(W - sw * s, W / 2 - cx * s)); y = min(0, max(H - sh * s, H * (hy / sh) - hy * s))
        return cv2.warpAffine(f, np.float32([[s * scale, 0, x * scale], [0, s * scale, y * scale]]), (ow, oh), flags=cv2.INTER_LINEAR if s * scale > 0.6 else cv2.INTER_AREA)

    cmd = [ffmpeg, "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{ow}x{oh}", "-r", str(fps / step), "-i", "-", *audio_args, "-c:v", "libx264", *enc,
           "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", *bt709, "-r", str(fps), "-c:a", "aac", "-b:a", "192k", out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE, cwd=str(cwd))

    def under(f, t, clip):
        """Everything below the scene picture."""
        if not any(a - 1e-4 <= t < b - 1e-4 for a, b in win):
            return view(f, t) if clip is None or not clip[1].get("full") else clip[0]
        o = np.zeros((oh, ow, 3), np.uint8)
        cv2.warpAffine(f, M, (ow, oh), dst=o, flags=cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT)
        o[:cy] = 0
        if clip is not None:
            bx, by, bw, bh = [int(v * scale) for v in clip[1]["box"]]; o[by:by + bh, bx:bx + bw] = clip[0][:bh, :bw]
        return o

    def finish(job):
        f, t, png, clip, a = job
        o = under(f, t, clip); g = cv2.imread(str(png), cv2.IMREAD_UNCHANGED)
        if g.shape[1] != ow:
            g = cv2.resize(g, (ow, oh), interpolation=cv2.INTER_AREA)
        al = g[..., 3:].astype(np.uint16); o = ((g[..., :3].astype(np.uint16) * al + o.astype(np.uint16) * (255 - al) + 127) // 255).astype(np.uint8)
        if a is not None:
            fg = cv2.warpAffine(f, M, (ow, oh), flags=cv2.INTER_AREA)[y0:]; big = cv2.resize(a, (sw, sh), interpolation=cv2.INTER_LINEAR)
            k = cv2.warpAffine(big, M, (ow, oh))[y0:] * outside * ramp; k = np.clip((k - 0.08) / 0.84, 0, 1)[..., None]
            rows = o[y0:]; rows[:] = (fg * k + rows * (1 - k)).astype(np.uint8)
        return o

    def clip_at(t):
        for i, v in enumerate(tl["videos"]):
            if v["a"] - 1e-4 <= t < v["b"] - 1e-4:
                f = None
                if readers[i] is not None:
                    f = next(readers[i], None)
                if f is None:
                    readers[i] = reader(v["file"], max(1, round(v["fps"] / (fps / step)))); f = next(readers[i])
                bw, bh = (ow, oh) if v.get("full") else [int(q * scale) + 1 for q in v["box"][2:]]; k = max(bw / f.shape[1], bh / f.shape[0]); f = cv2.resize(f, (int(np.ceil(f.shape[1] * k)), int(np.ceil(f.shape[0] * k))), interpolation=cv2.INTER_AREA)
                x, y = (f.shape[1] - bw) // 2, (f.shape[0] - bh) // 2
                return f[y:y + bh, x:x + bw], v
        return None

    with ThreadPoolExecutor(workers) as ex:
        batch, src, n = [], reader(source, step), len(frames)

        def flush():
            nonlocal prev
            need = [any(a - 1e-4 <= t < b - 1e-4 for a, b in win) for _, t, _, _ in batch]
            alphas = list(ex.map(lambda j: cut(j[0][0]) if j[1] else None, zip(batch, need)))
            jobs = []
            for (f, t, png, clip), a in zip(batch, alphas):
                if a is not None:  # steadier edges, without a trail behind fast hands
                    if prev is not None:
                        d = np.abs(a - prev); w = np.clip(d * 3, 0.55, 1); a = a * w + prev * (1 - w)
                    prev = a
                else:
                    prev = None
                jobs.append((f, t, png, clip, a))
            for o in ex.map(finish, jobs):
                p.stdin.write(o.tobytes())
            batch.clear()
        f = None
        try:
            for i, (t, png) in enumerate(frames):
                f = next(src, f); batch.append((f, t, png, clip_at(t)))
                if len(batch) == 24 or i == n - 1:
                    flush()
            p.stdin.close()
        except OSError:
            pass
        err = p.stderr.read().decode("utf8", "replace"); p.wait()
    if p.returncode:
        raise SystemExit("studio: the video couldn't be put together\n" + err[-1200:])
    return notes
