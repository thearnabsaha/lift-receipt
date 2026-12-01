"""oEmbed (exists + embeddable) and Shorts (vertical) checks, cached in .work/verify.json."""
import json, os, sys, urllib.request, urllib.error, http.client
from concurrent.futures import ThreadPoolExecutor
W = os.path.join(os.path.dirname(__file__), ".work"); os.makedirs(W, exist_ok=True)
CP = os.path.join(W, "verify.json")
cache = json.load(open(CP)) if os.path.exists(CP) else {}
UA = {"User-Agent": "Mozilla/5.0", "Accept-Language": "en"}
def oembed(i):
    try:
        with urllib.request.urlopen(urllib.request.Request(f"https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v={i}", headers=UA), timeout=20) as r:
            d = json.load(r); return 200, d.get("title"), d.get("author_name")
    except urllib.error.HTTPError as e: return e.code, None, None
    except Exception: return 0, None, None
def is_short(i):
    for _ in range(2):
        try:
            c = http.client.HTTPSConnection("www.youtube.com", timeout=20); c.request("HEAD", f"/shorts/{i}", headers=UA)
            s = c.getresponse().status; c.close(); return s == 200
        except Exception: pass
    return None
def check(i, fresh=False):
    if not fresh and i in cache and cache[i]["oembed"] in (200, 401, 403, 404): return cache[i]
    code, title, author = oembed(i)
    cache[i] = {"oembed": code, "title": title, "author": author, "short": is_short(i) if code == 200 else None}
    return cache[i]
def check_all(ids, fresh=False):
    with ThreadPoolExecutor(16) as p: list(p.map(lambda i: check(i, fresh), ids))
    json.dump(cache, open(CP, "w")); return {i: cache[i] for i in ids}
if __name__ == "__main__":
    for i, r in check_all(sys.argv[1:], fresh=True).items(): print(i, r)

DP = os.path.join(W, "durations.json")
dcache = json.load(open(DP)) if os.path.exists(DP) else {}
def duration(i):
    if i in dcache: return dcache[i]
    import subprocess
    r = subprocess.run(["yt-dlp", "--skip-download", "--print", "%(duration)s|%(width)s|%(height)s|%(playable_in_embed)s", f"https://www.youtube.com/watch?v={i}"], capture_output=True, text=True, timeout=120)
    try:
        d, w, h, emb = r.stdout.strip().split("|"); dcache[i] = {"duration": float(d), "w": int(w) if w != "NA" else None, "h": int(h) if h != "NA" else None, "embed": emb == "True"}
    except Exception: dcache[i] = None
    return dcache[i]
def durations(ids):
    with ThreadPoolExecutor(8) as p: list(p.map(duration, [i for i in ids if i not in dcache]))
    json.dump(dcache, open(DP, "w")); return {i: dcache.get(i) for i in ids}
