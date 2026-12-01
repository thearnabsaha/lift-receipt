"""Search YouTube (via yt-dlp, no API key) for Shorts + long-form form tutorials per built-in exercise."""
import json, re, subprocess, os, sys
from concurrent.futures import ThreadPoolExecutor
W = os.path.join(os.path.dirname(__file__), ".work"); os.makedirs(W, exist_ok=True)
state = json.load(open(os.path.join(W, "state.json")))
# Search phrasing for names that are ambiguous on YouTube.
Q = {"Running": "running form", "Treadmill": "treadmill running form", "Cycling": "cycling pedaling technique",
     "Rowing (Machine)": "rowing machine erg technique", "Elliptical": "elliptical machine form", "Stair Climber": "stair climber stairmaster form",
     "Jump Rope": "jump rope technique", "Swimming": "freestyle swimming technique", "Walking": "walking posture technique",
     "Assault Bike": "assault bike technique", "Row (Machine)": "seated machine row", "Battle Ropes": "battle ropes technique",
     "Calf Press (Leg Press)": "leg press calf raise", "Front Raise (Plate)": "plate front raise", "Triceps Kickback": "dumbbell tricep kickback",
     "Cable Kickback": "cable glute kickback", "Dead Hang": "dead hang bar", "Step Up": "dumbbell step up", "Concentration Curl": "dumbbell concentration curl"}
def q(n):
    if n in Q: return Q[n]
    m = re.match(r"(.*) \((.*)\)$", n)
    return f"{m.group(2)} {m.group(1)}".lower() if m else n.lower()
def search(term, n=30):
    r = subprocess.run(["yt-dlp", f"ytsearch{n}:{term}", "--flat-playlist", "-J"], capture_output=True, text=True, timeout=120)
    try: es = json.loads(r.stdout)["entries"]
    except Exception: return []
    return [{"id": e["id"], "title": e.get("title") or "", "channel": e.get("channel") or "", "duration": e.get("duration"),
             "views": e.get("view_count") or 0, "verified": bool(e.get("channel_is_verified"))} for e in es if e.get("id")]
def run(e):
    t = q(e["n"]); out = {}
    for term in (f"{t} form #shorts", f"how to {t} shorts", f"how to {t} proper form tutorial"):
        for v in search(term): out.setdefault(v["id"], v)
    return e["id"], list(out.values())
if __name__ == "__main__":
  only = set(sys.argv[1:])
  todo = [e for e in state["ex"] if not only or e["id"] in only]
  path = os.path.join(W, "cands.json")
  res = json.load(open(path)) if os.path.exists(path) else {}
  with ThreadPoolExecutor(8) as p:
      for k, vs in p.map(run, todo):
          res[k] = vs; print(k, len(vs), flush=True)
  json.dump(res, open(path, "w"))
