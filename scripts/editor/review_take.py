"""Camera-and-delivery review of one raw take (9 Dec 2026).

  python -I scripts/editor/review_take.py TAKE.mp4 [--script SCRIPT.md] [--out runs/edits/review]

Uploads the take to the Gemini Files API (video), asks for a coach-style review: framing, light, sound, eye line,
energy, pace, filler, and the three fixes for the next take. Prints the review and writes REVIEW_<take>.md.
Meant for the FIRST test take of a shoot: send it, fix the setup, then film the rest.
Spend: about $0.01-0.05 per minute of video. Research-only output goes in runs/ (untracked).
"""
import argparse, json, mimetypes, os, sys, time, urllib.request, urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from edit import load_env, MODEL, parse_script  # noqa: E402

API = "https://generativelanguage.googleapis.com"

PROMPT = """You are a direct, kind on-camera coach for a B2B founder filming short-form vertical video on a phone.
Watch this raw take fully (picture and sound). {script}
Return Markdown with these sections, short and specific, timestamps where useful:
## Verdict
One line: ready to film the batch / fix the setup first, and why.
## Setup (score each 1-5 with one fix)
- Framing (eyes about one-third from the top, headroom, centred, phone vertical, steady)
- Light (face evenly lit, no window behind, no harsh shadows)
- Sound (echo, room noise, mic distance, clipping)
- Background (tidy, not distracting, depth)
## Delivery (score each 1-5)
- Eye line (looking into the lens, not the screen)
- Energy (a notch above conversation)
- Pace (words per minute; aim 150-180 for short-form)
- Filler and restarts (count them)
- Opening 2 seconds (does it start strong, straight in, no "so" or "hey guys")
## Three fixes for the next take
Numbered, most important first, each one physical and doable in under a minute.
## What's already good
Two or three genuine positives (be honest, not flattering)."""


def upload(path):
    size = path.stat().st_size
    mime = mimetypes.guess_type(str(path))[0] or "video/mp4"
    req = urllib.request.Request(f"{API}/upload/v1beta/files", method="POST", data=json.dumps({"file": {"display_name": path.name}}).encode(),
                                 headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"], "X-Goog-Upload-Protocol": "resumable",
                                          "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": str(size),
                                          "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        url = r.headers["X-Goog-Upload-URL"]
    req = urllib.request.Request(url, method="POST", data=path.read_bytes(),
                                 headers={"X-Goog-Upload-Command": "upload, finalize", "X-Goog-Upload-Offset": "0", "Content-Length": str(size)})
    with urllib.request.urlopen(req, timeout=900) as r:
        f = json.load(r)["file"]
    while f.get("state") == "PROCESSING":
        time.sleep(5)
        with urllib.request.urlopen(urllib.request.Request(f"{API}/v1beta/{f['name']}", headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"]})) as r:
            f = json.load(r)
    if f.get("state") != "ACTIVE":
        raise RuntimeError(f"upload failed: {f.get('state')}")
    return f


def delete(f):
    try:
        urllib.request.urlopen(urllib.request.Request(f"{API}/v1beta/{f['name']}", method="DELETE",
                                                      headers={"x-goog-api-key": os.environ["GEMINI_API_KEY"]}), timeout=30)
    except Exception:
        pass


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("take"); ap.add_argument("--script"); ap.add_argument("--out", default="runs/edits/review")
    a = ap.parse_args(); load_env()
    take = Path(a.take).resolve()
    script = ""
    if a.script:
        lines, _ = parse_script(a.script)
        script = "The script being read is:\n" + "\n".join(f"{l['id']}: {l['text']}" for l in lines) + "\nAlso note any lines dropped or changed."
    f = upload(take)
    try:
        body = {"contents": [{"parts": [{"file_data": {"file_uri": f["uri"], "mime_type": f["mimeType"]}}, {"text": PROMPT.format(script=script)}]}],
                "generationConfig": {"temperature": 0.3}}
        req = urllib.request.Request(f"{API}/v1beta/models/{MODEL}:generateContent", data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "x-goog-api-key": os.environ["GEMINI_API_KEY"]})
        with urllib.request.urlopen(req, timeout=600) as r:
            resp = json.load(r)
    finally:
        delete(f)  # don't leave footage on Google's side longer than needed
    text = resp["candidates"][0]["content"]["parts"][0]["text"]
    u = resp.get("usageMetadata", {})
    cost = u.get("promptTokenCount", 0) * 1.0e-6 + (u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0)) * 3.0e-6
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    p = out / f"REVIEW_{take.stem}.md"
    p.write_text(f"# Take review: {take.name}\n\n_Gemini {MODEL}, ${cost:.3f}_\n\n{text}\n", encoding="utf8")
    print(text); print(f"\n-> {p} (${cost:.3f})")


if __name__ == "__main__":
    main()
