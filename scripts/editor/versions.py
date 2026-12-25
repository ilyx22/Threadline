"""Platform versions of a finished edit (11 Dec 2026).

  python -I scripts/editor/versions.py runs/shoot-2026-12-10/M3 [--aspects 9x16,4x5,1x1,16x9] [--brand brand.json]

Reads the edit folder that edit.py wrote (clean.mp4 without text, edl.json, words.json, overlays.json, meta.json) and
renders each aspect with captions and on-screen text re-laid for that frame, so nothing is cropped off:
  9x16  1080x1920  Reels, TikTok, Shorts (a copy of edit.mp4)
  4x5   1080x1350  LinkedIn and Instagram feed
  1x1   1080x1080  LinkedIn feed alternative
  16x9  1920x1080  YouTube and LinkedIn landscape, on a blurred fill
Face-only edits are re-framed (cropped around the face, which sits in the upper middle); split and pip layouts
are fitted whole on the brand ground so the sheet or screen stays readable. Files are named
<piece>-<aspect>.mp4, so a winner's format is obvious later. No Gemini calls: free to run.
"""
import argparse, json, shutil, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from edit import build_ass, burn, load_brand, timeline  # noqa: E402

SIZES = {"9x16": (1080, 1920), "4x5": (1080, 1350), "1x1": (1080, 1080), "16x9": (1920, 1080)}
FACE_Y = {"4x5": 0.25, "1x1": 0.30}  # where the crop window sits, as a share of the spare height (face is upper middle)


def frame_filter(aspect, layout, ground):
    W, H = SIZES[aspect]
    if aspect == "16x9":
        return (f"split[a][b];[a]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:2,"
                f"eq=brightness=-0.12[bg];[b]scale=-2:{H}[fg];[bg][fg]overlay=(W-w)/2:0")
    if layout == "face":
        return f"crop=1080:{H}:0:(in_h-{H})*{FACE_Y[aspect]}"
    return f"scale=-2:{H},pad={W}:{H}:(ow-iw)/2:0:color=0x{ground.lstrip('#')}"


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("folder")
    ap.add_argument("--aspects", default="9x16,4x5,1x1,16x9"); ap.add_argument("--brand")
    a = ap.parse_args()
    work = Path(a.folder).resolve(); brand = load_brand(a.brand or (work / "brand.json" if (work / "brand.json").exists() else None))
    need = ["clean.mp4", "edl.json", "meta.json"]
    if any(not (work / n).exists() for n in need):
        sys.exit(f"{work} needs {', '.join(need)}: re-run edit.py v1.2 on it first")
    plan = json.loads((work / "edl.json").read_text(encoding="utf8")); timeline(plan)
    meta = json.loads((work / "meta.json").read_text(encoding="utf8"))
    words = json.loads((work / "words.json").read_text(encoding="utf8"))["lines"] if (work / "words.json").exists() else {}
    overlays = json.loads((work / "overlays.json").read_text(encoding="utf8")) if (work / "overlays.json").exists() else []
    if meta["layout"] == "studio":  # words are already in the picture: fit the finished video whole
        plan, overlays = plan[:0], []
    rng = tuple(meta["broll_range"]) if meta.get("broll_range") else None
    out = work / "versions"; out.mkdir(exist_ok=True)
    piece = work.name
    for asp in a.aspects.split(","):
        dst = out / f"{piece}-{asp}.mp4"
        if asp == "9x16" and (work / "edit.mp4").exists():
            shutil.copy(work / "edit.mp4", dst); print(f"-> {dst}"); continue
        W, H = SIZES[asp]
        # On a fitted frame the b-roll sits inside the picture, so captions use the plain face position.
        lay = meta["layout"] if asp == "9x16" and meta["layout"] != "guest" else "face"
        lay = "face" if lay == "graphics" else lay
        ass = f"subs_{asp}.ass"
        build_ass(plan, overlays, words, work, rng, lay, res=(W, H), brand=brand, name=ass, cap_spans=meta.get("cap_spans", ()))
        burn(work, "clean.mp4", ass, str(dst), brand, pre=frame_filter(asp, meta["layout"], "#15181d"))
        print(f"-> {dst}")


if __name__ == "__main__":
    main()
