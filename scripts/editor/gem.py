"""Shared Gemini helpers for the editor tools: inline small media, Files API for large, retry, cost."""
import base64, json, mimetypes, os, time, urllib.request, urllib.error
from pathlib import Path

API = "https://generativelanguage.googleapis.com"
MODEL = "gemini-3.8-flash"
INLINE_LIMIT = 14 * 1024 * 1024  # request cap is 20 MB after base64; stay well under
IN_PRICE, OUT_PRICE = 1.0e-6, 3.0e-6  # assumed audio/video input and output prices per token; tokens are logged

_uploaded = []


def _key():
    return {"x-goog-api-key": os.environ["GEMINI_API_KEY"]}


def upload(path):
    path = Path(path); size = path.stat().st_size
    mime = mimetypes.guess_type(str(path))[0] or ("audio/mp3" if path.suffix == ".mp3" else "video/mp4")
    req = urllib.request.Request(f"{API}/upload/v1beta/files", method="POST", data=json.dumps({"file": {"display_name": path.name}}).encode(),
                                 headers={**_key(), "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start",
                                          "X-Goog-Upload-Header-Content-Length": str(size), "X-Goog-Upload-Header-Content-Type": mime,
                                          "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        url = r.headers["X-Goog-Upload-URL"]
    req = urllib.request.Request(url, method="POST", data=path.read_bytes(),
                                 headers={"X-Goog-Upload-Command": "upload, finalize", "X-Goog-Upload-Offset": "0", "Content-Length": str(size)})
    with urllib.request.urlopen(req, timeout=1800) as r:
        f = json.load(r)["file"]
    while f.get("state") == "PROCESSING":
        time.sleep(5)
        with urllib.request.urlopen(urllib.request.Request(f"{API}/v1beta/{f['name']}", headers=_key())) as r:
            f = json.load(r)
    if f.get("state") != "ACTIVE":
        raise RuntimeError(f"upload failed: {f.get('state')}")
    _uploaded.append(f)
    return f


def cleanup():
    """Delete everything this process uploaded, so footage doesn't sit on Google's side."""
    while _uploaded:
        f = _uploaded.pop()
        try:
            urllib.request.urlopen(urllib.request.Request(f"{API}/v1beta/{f['name']}", method="DELETE", headers=_key()), timeout=30)
        except Exception:
            pass


def media_part(path, mime=None):
    path = Path(path)
    mime = mime or mimetypes.guess_type(str(path))[0] or ("audio/mp3" if path.suffix == ".mp3" else "video/mp4")
    if path.stat().st_size <= INLINE_LIMIT:
        return {"inline_data": {"mime_type": mime, "data": base64.b64encode(path.read_bytes()).decode()}}
    f = upload(path)
    return {"file_data": {"file_uri": f["uri"], "mime_type": f["mimeType"]}}


def call(parts, as_json=True, temperature=0.1, timeout=600):
    """Returns (result, cost_usd). result is parsed JSON when as_json, else text."""
    cfg = {"temperature": temperature}
    if as_json:
        cfg["responseMimeType"] = "application/json"
    body = json.dumps({"contents": [{"parts": parts}], "generationConfig": cfg}).encode()
    req = urllib.request.Request(f"{API}/v1beta/models/{MODEL}:generateContent", data=body,
                                 headers={"Content-Type": "application/json", **_key()})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                resp = json.load(r)
            txt = resp["candidates"][0]["content"]["parts"][0]["text"]
            u = resp.get("usageMetadata", {})
            cost = u.get("promptTokenCount", 0) * IN_PRICE + (u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0)) * OUT_PRICE
            return (json.loads(txt) if as_json else txt), round(cost, 4)
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:300]
            if e.code in (429, 500, 503) and attempt < 2:
                time.sleep(15 * (attempt + 1)); continue
            raise RuntimeError(f"Gemini {e.code}: {msg}")
        except (KeyError, IndexError, json.JSONDecodeError) as e:
            if attempt < 2:
                continue
            raise RuntimeError(f"Gemini parse error: {e}")
