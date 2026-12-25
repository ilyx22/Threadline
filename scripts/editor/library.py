"""A footage library Claude can search instead of opening every file each time (24 Dec 2026).

  python -I scripts/editor/library.py add "D:/clients/acme/footage" [--describe]   first run, and again whenever files are added
  python -I scripts/editor/library.py find "D:/clients/acme/footage" laptop office [--kind hook]

Writes a _catalog folder next to the footage: CATALOG.md (the shot list), catalog.json, and sheets/ (8 pictures from each video).
Only new or changed files are looked at. Originals are never moved, renamed or changed.
Without --describe it's free: length, size, light, sharpness, whether a face shows. With it, Gemini reads the picture sheet (not the
video) and writes what's in it, the best moments and whether one could open a video: well under a cent a file.
"""
import argparse, json, os, re, site, sys, time
from pathlib import Path

os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")
sys.path.insert(0, str(Path(__file__).resolve().parent)); sys.path.append(site.getusersitepackages())
import cv2  # noqa: E402
import numpy as np  # noqa: E402
import gem  # noqa: E402
from edit import load_env, log_spend, probe  # noqa: E402

VIDEO = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm"}; IMAGE = {".jpg", ".jpeg", ".png", ".webp"}
MODEL = Path(__file__).resolve().parent / "models/face_detection_yunet_2023mar.onnx"
PROMPT = """These {n} numbered pictures are from one file in a footage library, in order. Times in seconds: {times}.
Return JSON only: {{"what": "plain description, under 20 words", "tags": ["6 to 12 simple search words: people, objects, place, action, mood"],
"kind": "talking|broll|screen|product|other", "best": [{{"picture": 1, "why": "under 10 words"}}], "hook": true/false, "hook_why": "under 12 words",
"problems": "blur, bad light, private information on screen, other people's logos or faces, or empty"}}
"hook" is true only if a shot would make a stranger stop scrolling with no sound. Describe only what you can see. Never guess who someone is."""


def look(path):
    """8 frames (1 for a picture), as (time, frame)."""
    if path.suffix.lower() in IMAGE:
        im = cv2.imdecode(np.fromfile(str(path), np.uint8), cv2.IMREAD_COLOR)
        return [(0.0, im)] if im is not None else [], 0.0
    dur = probe(path)["duration"]; cap = cv2.VideoCapture(str(path)); out = []
    for i in range(8):
        t = dur * (i + 0.5) / 8; cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, f = cap.read()
        if ok:
            out.append((round(t, 1), f))
    cap.release()
    return out, dur


def measure(frames):
    h, w = frames[0][1].shape[:2]; k = 640 / max(w, h); size = (int(w * k), int(h * k))
    det = cv2.FaceDetectorYN.create(str(MODEL), "", size, 0.7, 0.3, 10); faces, light, sharp = 0, [], []
    for _, f in frames:
        s = cv2.resize(f, size); g = cv2.cvtColor(s, cv2.COLOR_BGR2GRAY)
        light.append(g.mean()); sharp.append(cv2.Laplacian(g, cv2.CV_64F).var()); faces += det.detect(s)[1] is not None
    return {"w": w, "h": h, "face": f"{faces} of {len(frames)}", "light": round(float(np.mean(light))), "sharpness": round(float(np.median(sharp)))}


def sheet(frames, dst):
    tiles = []
    for i, (t, f) in enumerate(frames, 1):
        k = min(300 / f.shape[1], 300 / f.shape[0]); s = cv2.resize(f, (max(1, int(f.shape[1] * k)), max(1, int(f.shape[0] * k))))
        c = np.full((330, 306, 3), 30, np.uint8); y, x = (300 - s.shape[0]) // 2, (306 - s.shape[1]) // 2; c[y:y + s.shape[0], x:x + s.shape[1]] = s
        cv2.putText(c, f"{i}   {t:.1f}s", (8, 322), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1, cv2.LINE_AA); tiles.append(c)
    while len(tiles) % 4 and len(tiles) > 1:
        tiles.append(np.full((330, 306, 3), 30, np.uint8))
    cols = min(4, len(tiles))
    cv2.imencode(".jpg", np.vstack([np.hstack(tiles[i:i + cols]) for i in range(0, len(tiles), cols)]))[1].tofile(str(dst))


def write(cat, out):
    tmp = out / "catalog.tmp"; tmp.write_text(json.dumps(cat, indent=1, ensure_ascii=False), encoding="utf8"); tmp.replace(out / "catalog.json")
    L = [f"# Footage library: {len(cat)} files", "", "| File | Length | Shape | Face shows | What's in it | Best moments | Could open a video | Watch out for |", "|---|---|---|---|---|---|---|---|"]
    cell = lambda s: str(s or "").replace("|", "/").replace("\n", " ")  # noqa: E731
    for name, c in sorted(cat.items()):
        d = c.get("seen", {}); warn = [d.get("problems")] + (["dark"] if c.get("light", 99) < 45 else []) + (["may be blurry"] if c.get("sharpness", 99) < 25 else [])
        L.append("| " + " | ".join(map(cell, [name, f"{c['seconds']} s" if c["seconds"] else "picture", f"{c.get('w')}x{c.get('h')}", c.get("face"), d.get("what") or c.get("error") or "not described yet",
                 "; ".join(f"{b['t']} s: {b['why']}" for b in d.get("best", [])), d.get("hook_why") if d.get("hook") else "", ", ".join(x for x in warn if x)])) + " |")
    (out / "CATALOG.md").write_text("\n".join(L) + "\n", encoding="utf8")


def add(folder, describe):
    root = Path(folder).resolve(); out = root / "_catalog"; (out / "sheets").mkdir(parents=True, exist_ok=True)
    f = out / "catalog.json"; cat = json.loads(f.read_text(encoding="utf8")) if f.exists() else {}
    files = {str(p.relative_to(root)).replace("\\", "/"): p for p in root.rglob("*") if p.suffix.lower() in VIDEO | IMAGE and out not in p.parents}
    gone = [k for k in cat if k not in files]
    for k in gone:
        del cat[k]
    new, told, spend = 0, 0, 0.0
    if describe:
        load_env()
    for name, p in sorted(files.items()):
        st = p.stat(); key = [st.st_size, int(st.st_mtime)]; c = cat.get(name)
        pic = out / "sheets" / (re.sub(r"[^\w.-]+", "_", name) + ".jpg")
        if not c or c["key"] != key or not pic.exists():
            try:
                frames, dur = look(p)
                if not frames:
                    raise ValueError("couldn't be opened")
                sheet(frames, pic); c = {"key": key, "seconds": round(dur, 1), "times": [t for t, _ in frames], **measure(frames), "sheet": pic.name}
            except Exception as e:  # one bad file shouldn't stop the rest
                c = {"key": key, "seconds": 0, "error": f"couldn't be read ({type(e).__name__})"}
            cat[name] = c; new += 1
        if describe and "seen" not in c and "error" not in c:
            try:
                d, cost = gem.call([gem.media_part(pic, "image/jpeg"), {"text": PROMPT.format(n=len(c["times"]), times=c["times"])}])
                d["best"] = [{"t": c["times"][b["picture"] - 1], "why": b.get("why", "")} for b in d.get("best", []) if isinstance(b.get("picture"), int) and 0 < b["picture"] <= len(c["times"])]
                c["seen"] = d; told += 1; spend += cost
            except (RuntimeError, AttributeError, TypeError) as e:
                print(f"{name}: not described ({e})")
        write(cat, out)
    write(cat, out)
    if spend:
        log_spend(out, f"described {told} files", round(spend, 4))
    print(f"{len(files)} files: {new} new or changed, {told} described, {len(gone)} no longer there. ${spend:.4f}\n-> {out / 'CATALOG.md'}")


def find(folder, words, kind):
    cat = json.loads((Path(folder).resolve() / "_catalog/catalog.json").read_text(encoding="utf8")); hits = []
    for name, c in cat.items():
        d = c.get("seen", {}); text = f"{name} {d.get('what', '')} {' '.join(d.get('tags', []))} {' '.join(b['why'] for b in d.get('best', []))}".lower()
        if (kind == "hook" and not d.get("hook")) or (kind and kind != "hook" and d.get("kind") != kind):
            continue
        n = sum(w.lower() in text for w in words)
        if n or not words:
            hits.append((n, name, c, d))
    for n, name, c, d in sorted(hits, key=lambda h: -h[0])[:15]:
        print(f"{name} | {c['seconds']} s | {d.get('what', 'not described yet')} | best: " + "; ".join(f"{b['t']} s {b['why']}" for b in d.get("best", [])))
    if not hits:
        print("nothing matches")


def main():
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest="do", required=True)
    a = sub.add_parser("add"); a.add_argument("folder"); a.add_argument("--describe", action="store_true")
    b = sub.add_parser("find"); b.add_argument("folder"); b.add_argument("words", nargs="*"); b.add_argument("--kind", choices=["hook", "talking", "broll", "screen", "product", "other"])
    x = ap.parse_args()
    add(x.folder, x.describe) if x.do == "add" else find(x.folder, x.words, x.kind)


if __name__ == "__main__":
    main()
