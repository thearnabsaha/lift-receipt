"""YouTube's public results page with the Shorts filter (sp=EgIQCQ==) — read ytInitialData's shortsLockupViewModel items.
(yt-dlp's ytsearch drops Shorts lockups, so this is the Shorts search source.) → .work/shorts_search.json"""
import json, os, re, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
from gather import q, state, W  # noqa: E402  (gather only runs its search under __main__)
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36", "Accept-Language": "en-US,en"}
def views(s):
    m = re.match(r"([\d.,]+)\s*([KMB]?)", s or ""); 
    if not m: return 0
    return int(float(m.group(1).replace(",", "")) * {"": 1, "K": 1e3, "M": 1e6, "B": 1e9}[m.group(2)])
def search(term):
    url = "https://www.youtube.com/results?" + urllib.parse.urlencode({"search_query": term, "sp": "EgIQCQ=="})
    for _ in range(3):
        try:
            h = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read().decode("utf-8", "ignore"); break
        except Exception: time.sleep(2)
    else: return []
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", h)
    if not m: return []
    out = []
    def walk(o):
        if isinstance(o, dict):
            s = o.get("shortsLockupViewModel")
            if s:
                vid = s.get("onTap", {}).get("innertubeCommand", {}).get("reelWatchEndpoint", {}).get("videoId")
                md = s.get("overlayMetadata", {})
                if vid: out.append({"id": vid, "title": md.get("primaryText", {}).get("content", ""), "views": views(md.get("secondaryText", {}).get("content", "")), "duration": None, "channel": ""})
            for x in o.values(): walk(x)
        elif isinstance(o, list):
            for x in o: walk(x)
    walk(json.loads(m.group(1))); return out
SQ = {"Bent Over Row (Barbell)": "barbell row form", "Bent Over Row (Dumbbell)": "dumbbell row form", "Landmine Press": "landmine press shoulders",
      "Snatch": "barbell snatch technique tips", "Handstand Push Up": "hspu tutorial"}
def run(e):
    t = SQ.get(e["n"]) or q(e["n"]); res = {}
    for term in (t, f"{t} form", f"how to {t}", f"{t} tutorial", f"{t} tips", f"{t} mistakes"):
        for v in search(term): res.setdefault(v["id"], v)
        if len(res) >= 90: break
    return e["id"], list(res.values())
if __name__ == "__main__":
    only = set(sys.argv[1:]); P = os.path.join(W, "shorts_search.json")
    R = json.load(open(P)) if os.path.exists(P) else {}
    with ThreadPoolExecutor(6) as p:
        for k, vs in p.map(run, [e for e in state["ex"] if not only or e["id"] in only]): R[k] = vs; print(k, len(vs), flush=True)
    json.dump(R, open(P, "w"))
