"""Weekly Instagram lead sweep (posters route): niche hashtags -> post owners -> profiles -> rules -> Gemini score -> leads CSV.

Usage: python -I scripts/research/ig_sweep.py ENVFILE STATEDIR [--tags-per-run N] [--posts-per-tag N] [--budget USD] [--niche KEY] [--import DB_ENVFILE]  (niches: scripts/research/ig_niches.json)
ENVFILE needs APIFY_TOKEN and GEMINI_API_KEY. STATEDIR keeps seen.json, tag_stats.json, leads_<date>.csv (never commit it).
Most juice per squeeze:
  * pays for a profile only once (seen.json), across weeks;
  * free rules first (private, over 100k followers, no website, no post in 30 days, non-US markers) before any AI call;
  * per-hashtag yield is tracked; tags under 5% after two runs are retired, new candidate tags are trialled.
Prints counts and spend only. Uses official Apify actors; no Instagram login.
"""
import csv, datetime as dt, json, os, re, sys, time, urllib.request

ENV, STATE = sys.argv[1], sys.argv[2]
args = sys.argv[3:]
def opt(name, default):
    return type(default)(args[args.index(name) + 1]) if name in args else default
TAGS_PER_RUN, POSTS_PER_TAG, BUDGET = opt("--tags-per-run", 20), opt("--posts-per-tag", 30), opt("--budget", 3.0)

keys = {}
for line in open(ENV, encoding="utf-8-sig"):
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1); keys[k.strip()] = v.strip().strip('"')
TOK, GEM = keys["APIFY_TOKEN"], keys["GEMINI_API_KEY"]
os.makedirs(STATE, exist_ok=True)
P = lambda n: os.path.join(STATE, n)
def load(n, d):
    try: return json.load(open(P(n), encoding="utf-8"))
    except FileNotFoundError: return d
def save(n, x): json.dump(x, open(P(n), "w", encoding="utf-8"), indent=1)

NICHES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ig_niches.json"), encoding="utf-8"))
NICHE = opt("--niche", "accounting")
AUTO = NICHE == "auto"  # --niche auto: next one in _rotation; only moves on after a finished run
if AUTO: NICHE = NICHES["_rotation"][load("rotation.json", {"next": 0})["next"] % len(NICHES["_rotation"])]
print("niche:", NICHE)
if NICHE not in NICHES or NICHE.startswith("_"): sys.exit("unknown niche; choose: " + ", ".join(k for k in NICHES if not k.startswith("_")))
N = NICHES[NICHE]
CANDIDATE_TAGS = N["tags"]
NICHE_STATE = os.path.join(STATE, NICHE); os.makedirs(NICHE_STATE, exist_ok=True)
spent = 0.0

def apify(actor, payload, cap):
    global spent
    cap = min(cap, BUDGET - spent)
    if cap <= 0.05: print("budget reached, skipping", actor); return []
    url = f"https://api.apify.com/v2/acts/{actor}/runs?token={TOK}&maxTotalChargeUsd={cap:.2f}&timeout=420"
    r = json.load(urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(payload).encode(),
                  headers={"Content-Type": "application/json"}), timeout=60))["data"]
    t0 = time.time()
    while r["status"] in ("READY", "RUNNING") and time.time() - t0 < 480:
        time.sleep(10)
        r = json.load(urllib.request.urlopen(f"https://api.apify.com/v2/actor-runs/{r['id']}?token={TOK}"))["data"]
    if r["status"] in ("READY", "RUNNING"):
        urllib.request.urlopen(urllib.request.Request(f"https://api.apify.com/v2/actor-runs/{r['id']}/abort?token={TOK}", method="POST"))
    items = json.load(urllib.request.urlopen(f"https://api.apify.com/v2/datasets/{r['defaultDatasetId']}/items?token={TOK}&clean=true"))
    spent += r.get("usageTotalUsd") or 0
    print(actor.split("~")[1], r["status"], len(items), f"${r.get('usageTotalUsd') or 0:.2f}")
    return items

# 1. choose tags: keep proven ones, retire weak ones, trial new ones
stats = json.load(open(os.path.join(NICHE_STATE, "tag_stats.json"), encoding="utf-8")) if os.path.exists(os.path.join(NICHE_STATE, "tag_stats.json")) else {}
def yield_of(t): s = stats.get(t, {}); return s.get("leads", 0) / max(1, s.get("owners", 0))
retired = {t for t, s in stats.items() if s.get("runs", 0) >= 2 and yield_of(t) < 0.05}
proven = sorted([t for t in stats if t not in retired], key=yield_of, reverse=True)
fresh = [t for t in CANDIDATE_TAGS if t not in stats]
tags = (proven + fresh)[:TAGS_PER_RUN]

# 2. posts -> owners (tag remembered for yield stats)
posts = apify("apify~instagram-hashtag-scraper", {"hashtags": tags, "resultsType": "posts", "resultsLimit": POSTS_PER_TAG}, 1.2)
seen = set(load("seen.json", []))
owner_tag = {}
for p in posts:
    o = p.get("ownerUsername"); tag = next((h.lower() for h in (p.get("hashtags") or []) if h.lower() in tags), None) or (p.get("inputUrl") or "").rstrip("/").split("/")[-1].lower()
    if o and o not in seen and o not in owner_tag: owner_tag[o] = tag
print("new owners", len(owner_tag), "already seen skipped", len({p.get('ownerUsername') for p in posts} & seen))

# 3. profiles (paid once ever)
profiles = apify("apify~instagram-profile-scraper", {"usernames": list(owner_tag)}, 1.5) if owner_tag else []
seen |= set(owner_tag); save("seen.json", sorted(seen))

# 4. free rules
NONUS = re.compile(r"(\buk\b|united kingdom|london|india|australia|aussie|canada|toronto|nigeria|lagos|south africa|dubai|uae|pakistan|philippines|hmrc|gst|\bca\s*\(|chartered accountant|\.co\.uk|\.com\.au|\.ca/|\.in/|\.za|\.ng|\.pk)", re.I)
VENDOR = re.compile(r"(software|app\b|saas|we help (cpas|accountants|firms)|for accountants|for cpas|leads for|course|academy|students?|exam|study)", re.I)
if N.get("software_ok"): VENDOR = re.compile(r"(\bcourse|academy|\bstudents?\b|\bexam\b)", re.I)
cut = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=30)
def recent(x):
    ts = [q.get("timestamp") for q in (x.get("latestPosts") or []) if q.get("timestamp")]
    return any(dt.datetime.fromisoformat(t.replace("Z", "+00:00")) > cut for t in ts)
pool = []
for x in profiles:
    text = f"{x.get('fullName','')} {x.get('biography','')} {x.get('externalUrl') or ''} {x.get('businessCategoryName') or ''}"
    if (N.get("exclude") and re.search(N["exclude"], text, re.I)) or x.get("private") or (x.get("followersCount") or 0) > 100000 or not x.get("externalUrl") or not recent(x) or NONUS.search(text) or VENDOR.search(text): continue
    pool.append(x)
print("passed free rules", len(pool), "of", len(profiles))

# 5. Gemini scoring in batches of 25
def gemini(batch):
    rows = [{"u": x["username"], "name": x.get("fullName"), "bio": (x.get("biography") or "")[:300], "site": x.get("externalUrl"),
             "cat": x.get("businessCategoryName"), "followers": x.get("followersCount"),
             "recent": [(q.get("caption") or "")[:120] for q in (x.get("latestPosts") or [])[:2]]} for x in batch]
    prompt = ("You qualify Instagram accounts for a done-for-you short-form video agency selling to US B2B service founders "
              f"(this sweep's niche: {N['label']}) doing roughly $30K+/month. "
              "For each account return JSON list items {u, fit (true/false), us (true/false/unknown), role (owner|employee|vendor|student|other), "
              "firm (business name), score (1-5, 5 = clearly a US firm owner/partner with an established practice), "
              "detail (one specific, true, non-flattering observation from their bio or recent post to reference in a DM, max 15 words)}. "
              f"fit=true only if {N['who']}; not a vendor selling to that niche, not an employee, not a student. "
              "Return only JSON.\n" + json.dumps(rows))
    body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json", "temperature": 0}}
    req = urllib.request.Request("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
                                 data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "x-goog-api-key": GEM})
    out = json.load(urllib.request.urlopen(req, timeout=120))
    return json.loads(out["candidates"][0]["content"]["parts"][0]["text"])
verdict = {}
for i in range(0, len(pool), 25):
    try:
        for v in gemini(pool[i:i + 25]): verdict[v.get("u")] = v
    except Exception as e:
        print("gemini batch failed:", type(e).__name__)

# 6. leads + yield stats
leads = []
for x in pool:
    v = verdict.get(x["username"]) or {}
    if v.get("fit") and v.get("us") is not False and (v.get("score") or 0) >= 3:
        leads.append({"handle": x["username"], "url": f"https://instagram.com/{x['username']}", "name": x.get("fullName") or "",
                      "firm": v.get("firm") or "", "score": v.get("score"), "detail": v.get("detail") or "",
                      "site": x.get("externalUrl") or "", "followers": x.get("followersCount"), "tag": owner_tag.get(x["username"], "")})
leads.sort(key=lambda r: (-r["score"], -(r["followers"] or 0)))
for t in tags:
    s = stats.setdefault(t, {"runs": 0, "owners": 0, "leads": 0}); s["runs"] += 1
    s["owners"] += sum(1 for o, tt in owner_tag.items() if tt == t)
    s["leads"] += sum(1 for r in leads if r["tag"] == t)
json.dump(stats, open(os.path.join(NICHE_STATE, "tag_stats.json"), "w", encoding="utf-8"), indent=1)
fn = os.path.join(NICHE_STATE, f"leads_{dt.date.today().isoformat()}.csv")
with open(fn, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(leads[0].keys()) if leads else ["handle"]); w.writeheader(); w.writerows(leads)
print(f"LEADS {len(leads)} | spend ${spent:.2f} | file {fn}")
if AUTO and profiles and not (pool and not verdict): save("rotation.json", {"next": load("rotation.json", {"next": 0})["next"] + 1, "last": NICHE, "date": dt.date.today().isoformat()})
print("top tags:", ", ".join(f"{t} {yield_of(t):.0%}" for t in sorted(tags, key=yield_of, reverse=True)[:8]))

# 7. optional: deliver straight into backend Prospects (same logic as the admin upload)
if "--import" in args and leads:
    import subprocess
    dbenv = args[args.index("--import") + 1]
    url = next((l.split("=", 1)[1].strip().strip('"').strip("'") for l in open(dbenv, encoding="utf-8-sig") if l.startswith("DIRECT_URL=")), None)
    if not url: sys.exit("no DIRECT_URL in " + dbenv)
    repo = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    r = subprocess.run("npx tsx scripts/research/ig_import.ts " + json.dumps(os.path.abspath(fn)), cwd=repo, shell=True,
                       env={**os.environ, "DATABASE_URL": url, "DIRECT_URL": url}, capture_output=True, text=True)
    print((r.stdout or "").strip()[-300:] or ("import failed: " + (r.stderr or "").strip()[-300:]))
