"""Manual curation helper: python3 look.py out.json 'exid=query1|query2' ... → candidate Shorts (verified, ≤60s, embeddable) per exercise."""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
import verify, shorts_search
def run(arg):
    k, qs = arg.split("=", 1); res = {}
    for q in qs.split("|"):
        for v in shorts_search.search(q): res.setdefault(v["id"], v)
    return k, list(res.values())
out = {}
with ThreadPoolExecutor(6) as p:
    for k, vs in p.map(run, sys.argv[2:]): out[k] = vs
ids = sorted({v["id"] for vs in out.values() for v in vs})
ver = verify.check_all(ids)
ok = [i for i in ids if ver[i]["oembed"] == 200 and ver[i]["short"]]
du = verify.durations(ok)
res = {}
for k, vs in out.items():
    res[k] = []
    for v in sorted(vs, key=lambda v: -v["views"]):
        r = ver[v["id"]]; d = du.get(v["id"])
        if r["oembed"] != 200 or not r["short"] or not d or not d["embed"] or d["duration"] > 60: continue
        res[k].append({"id": v["id"], "title": r["title"], "channel": r["author"], "views": v["views"], "dur": d["duration"]})
json.dump(res, open(sys.argv[1], "w"), indent=1)
for k, vs in res.items():
    print("##", k)
    for v in vs[:14]: print(f"  {v['id']} {v['views']//1000:>6}k {int(v['dur']):>2}s {v['channel'][:22]:22} | {v['title'][:70]}")
