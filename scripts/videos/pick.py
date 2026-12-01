"""Score search candidates per exercise, verify the best, and write .work/review.txt + .work/auto.json for a human pass."""
import json, math, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
import verify
W = os.path.join(os.path.dirname(__file__), ".work")
state = json.load(open(os.path.join(W, "state.json")))
C = json.load(open(os.path.join(W, "cands.json")))
CORPUS = json.load(open(os.path.join(W, "shorts_corpus.json")))
TRUSTED = ["renaissance periodization", "jeff nippard", "athlean", "jeremy ethier", "squat university", "buff dudes", "musclewiki", "fitnessfaqs",
  "deltabolic", "built with science", "mind pump", "e3 rehab", "national academy of sports medicine", "puregym", "testosterone nation", "opex",
  "bret contreras", "alan thrall", "garage strength", "scottherman", "scott herman", "max euceda", "barbell logic", "barbell medicine", "hybrid calisthenics",
  "calisthenicmovement", "calisthenic movement", "tom morrison", "the prehab guys", "[p]rehab", "john rusin", "meg squats", "mark wildman", "sean nalewanyj",
  "women's strength nation", "mytraining", "crossfit", "onnit", "rogue", "hinge health", "bodybuilding.com", "men's health", "menshealth", "nuffield",
  "global triathlon", "global cycling", "concept2", "dark horse rowing", "speedo", "effortless swimming", "planet fitness", "ace fitness", "livestrong",
  "dr. mike", "kboges", "stronger by science", "jordan shallow", "mike thurston", "mountaindog", "jeremy", "jim wendler", "starting strength",
  "physiotutors", "bupa", "hospital for special surgery", "strongfirst", "mark rippetoe", "catalyst athletics", "torokhtiy", "squat u", "jeff cavaliere", "chris heria", "thenx"]
STOP = {"the", "a", "of", "and", "with", "machine", "bodyweight"}
FLAGS = ["incline", "decline", "dumbbell", "barbell", "cable", "machine", "smith", "close", "wide", "single", "kettlebell", "band", "sumo", "romanian",
  "seated", "standing", "reverse", "front", "overhead", "hammer", "preacher", "trap", "ez", "assisted", "goblet", "plate", "landmine", "diamond", "rope",
  "lying", "kneeling", "walking", "hack", "bulgarian", "stiff", "hex", "chin", "snatch", "jerk", "split", "box", "deficit", "low", "high", "straight",
  "spider", "nordic", "weighted", "one", "pike", "archer", "knee", "hanging", "side", "jumping", "sissy", "pistol", "belt", "pendulum"]
EQW = {"Dumbbell": "dumbbell", "Barbell": "barbell", "Cable": "cable", "Smith Machine": "smith", "Kettlebell": "kettlebell", "Band": "band", "EZ Bar": "ez", "Trap Bar": "trap"}
import functools
@functools.lru_cache(maxsize=None)
def toks(s):
    s = s.lower().replace("’", "'").replace("-", " ")
    s = re.sub(r"\bpush ?ups?\b", "push up", s); s = re.sub(r"\bpull ?ups?\b", "pull up", s); s = re.sub(r"\bchin ?ups?\b", "chin up", s)
    s = re.sub(r"\bsit ?ups?\b", "sit up", s); s = re.sub(r"\bstep ?ups?\b", "step up", s); s = re.sub(r"\bskull ?crushers?\b", "skullcrusher", s)
    s = re.sub(r"\bpull ?downs?\b", "pulldown", s); s = re.sub(r"\bpush ?downs?\b", "pushdown", s); s = re.sub(r"\bkick ?backs?\b", "kickback", s)
    s = re.sub(r"\bface ?pulls?\b", "face pull", s); s = re.sub(r"\bt ?bar\b", "tbar", s); s = re.sub(r"\bez ?bar\b", "ez", s); s = re.sub(r"\bhex ?bar\b", "trap", s); s = re.sub(r"\bstair ?master\b", "stair climber", s)
    t = set(re.findall(r"[a-z0-9']+", s))
    for w in list(t):
        if w.endswith("es") and w[:-2] in ("press", "crunch", "lunge"): t.add(w[:-2])
        if w.endswith("s") and len(w) > 3: t.add(w[:-1])
        if w.endswith("ing") and len(w) > 5: t.add(w[:-3])
    A = {"db": "dumbbell", "bb": "barbell", "kb": "kettlebell", "rdl": "romanian", "ohp": "overhead", "flye": "fly", "flie": "fly", "flies": "fly",
         "tricep": "triceps", "bicep": "biceps", "erg": "rowing", "rower": "rowing", "skipping": "jump", "farmer's": "farmer", "farmers": "farmer", "dumbell": "dumbbell", "dumbells": "dumbbell", "inclined": "incline", "declined": "decline"}
    for a, b in A.items():
        if a in t: t.add(b)
    if "rdl" in t: t.add("deadlift")
    if "ohp" in t: t.add("press")
    return frozenset(t)
CORE_DROP = {"Bicep Curl (Dumbbell)": {"bicep", "biceps"}, "Bicep Curl (Barbell)": {"bicep", "biceps"}, "Bicep Curl (Cable)": {"bicep", "biceps"},
  "Triceps Pushdown (Cable)": {"triceps"}, "Triceps Rope Pushdown": {"triceps"}, "Treadmill": set(), "Cycling": set(), "Running": set()}
# Exercises whose names don't tokenise well: every regex listed must match the title (case-insensitive, word-bounded).
REQ = {"Running": [r"\brun(ning|ner)?\b", r"\b(form|technique|tips?|how to|cadence|posture|stride|strike|properly|correct)\b"],
  "Treadmill": [r"\btreadmill\b"], "Cycling": [r"\b(cycling|pedal\w*|bike fit|spin bike|indoor bike|cyclists?)\b"],
  "Rowing (Machine)": [r"\b(rowing machine|rower|erg|ergs|indoor rowing|rowing stroke|rowing technique|row stroke|concept ?2)\b"],
  "Elliptical": [r"\b(elliptical|cross ?trainer)\b"], "Stair Climber": [r"\b(stair ?master|stair ?climber|stair ?mill|step ?mill)\b"],
  "Jump Rope": [r"\b(jump ?rope|jumprope|skipping rope|rope skipping|jumping rope)\b"], "Swimming": [r"\b(swim\w*|freestyle|front crawl)\b"],
  "Walking": [r"\bwalk(ing)?\b", r"\b(form|posture|technique|how to|properly|correct|gait|stride)\b"],
  "Assault Bike": [r"\b(assault bike|air ?bike|airdyne|echo bike)\b"], "Row (Machine)": [r"\brow\b", r"\bmachine\b"],
  "Calf Press (Leg Press)": [r"\bcalf\b|\bcalves\b", r"\bleg press\b"], "Cable Kickback": [r"\bkick ?backs?\b", r"\b(glute|cable)\b"],
  "Farmer's Walk": [r"\bfarmer'?s?\b|\bloaded carr"], "Battle Ropes": [r"\bbattle ?ropes?\b"], "Sled Push": [r"\bsled\b", r"\bpush\w*\b"]}
NEG = {"Walking": r"farmer|lunge|meditation|handstand|duck|fight|pounds|hand ?walk", "Cable Kickback": r"tricep", "Running": r"\bfrom\b|running out|run out|treadmill"}
def core(n, eq):
    nm = re.sub(r"\(.*?\)", "", n); t = set(toks(nm)) - STOP
    t -= CORE_DROP.get(n, set())
    if eq in EQW and "(" in n: t.add(EQW[eq])
    if "triceps" in t and ({"pushdown", "extension", "kickback", "dip"} & t): t.discard("triceps")
    return {w for w in t if not (w.endswith("s") and w[:-1] in t)}
BAD = re.compile(r"\b(vs|versus|challenge|prank|reaction|funny|fail|meme|asmr|transformation|day \d+|\d+ ?days?|world record|#viral|giveaway|sale|discount|promo|review|unboxing|my (?:new|home) gym)\b", re.I)
def score(e, v, long):
    n, eq = e["n"], e["e"]; tt = toks(v["title"]); ch = (v["channel"] or "").lower()
    d = v.get("duration")
    if long and (not d or d < 45 or d > 900): return None
    if not long and d is not None and d > 60: return None
    if not long and d is None and not v.get("trusted"): return None
    if BAD.search(v["title"]): return None
    if n in REQ:
        tl = v["title"].lower()
        if not all(re.search(r, tl) for r in REQ[n]) or (n in NEG and re.search(NEG[n], tl)): return None
        if eq != "Cardio":
            nt = toks(n)
            if any(f in tt and f not in nt for f in FLAGS if f not in ("machine", "standing", "seated")): return None
    else:
        c = core(n, eq)
        if {"bench", "press"} <= c:
            if not (c - {"bench", "press", "pres"}) <= tt or not ({"bench", "press"} & tt): return None
        elif not c <= tt: return None
        nt = toks(n)
        for f in FLAGS:
            if f in tt and f not in nt and not (f == "standing" and "calf" in nt) and not (f == "machine" and eq in ("Machine", "Smith Machine")): return None
    trusted = v.get("trusted") or any(k in ch for k in TRUSTED)
    if not trusted and (v["views"] or 0) < (20000 if not long else 50000): return None
    s = math.log10((v["views"] or 0) + 10) + (3 if trusted else 0) + (1 if v.get("verified") else 0)
    if eq == "Machine" and "machine" in tt: s += 1.5
    if re.search(r"\b(form|how to|tutorial|technique|tips?|cues?|guide|properly|correct)\b", v["title"], re.I): s += 1
    if re.search(r"\b(stop|mistakes?|wrong|never|don'?t|worst|instead)\b", v["title"], re.I): s -= 1
    return s
SS = json.load(open(os.path.join(W, "shorts_search.json")))
used = {v["videoId"]: k for k, vs in state["v"].items() for v in vs}
taken = set(used)
OVR = json.load(open(os.path.join(os.path.dirname(__file__), "overrides.json"))) if os.path.exists(os.path.join(os.path.dirname(__file__), "overrides.json")) else {}
BLOCK = set(OVR.get("block", [])); PREFER = OVR.get("prefer", {})
auto, lines = {}, []
for e in state["ex"]:
    k = e["id"]; cur = state["v"].get(k, [])
    ns = sum(1 for v in cur if v.get("vertical")); nl = len(cur) - ns
    need_s = max(0, 3 - ns); need_l = 1 if nl == 0 else 0
    if need_s == 0 and need_l == 0: continue
    pool = {}
    for v in SS.get(k, []) + [x for x in C.get(k, []) if x.get("duration") and x["duration"] <= 60] + CORPUS:
        if v["id"] not in taken and v["id"] not in BLOCK: pool.setdefault(v["id"], dict(v, trusted=v.get("trusted", False)))
    # pass 1: title match only (channel unknown for Shorts-search items)
    first = [v for v in pool.values() if score(e, dict(v, trusted=True, duration=None), False) is not None]
    first.sort(key=lambda v: -(v["views"] or 0)); first = first[:40]
    for i in PREFER.get(k, []):
        if i not in taken and i not in {v["id"] for v in first}: first.insert(0, dict(pool.get(i) or {"id": i, "title": "", "views": 0, "duration": None, "channel": ""}, trusted=True, prefer=True))
    ver = verify.check_all([v["id"] for v in first])
    S = []
    for v in first:
        r = ver[v["id"]]
        if r["oembed"] != 200 or not r["short"]: continue
        v = dict(v, channel=r["author"] or v["channel"], title=r["title"] or v["title"])
        sc = 100 if v.get("prefer") or v["id"] in PREFER.get(k, []) else score(e, dict(v, duration=None, trusted=True), False)
        if sc is None: continue
        if not v["trusted"] and not any(t in v["channel"].lower() for t in TRUSTED):
            if (v["views"] or 0) < 100000 and sc < 100: continue
            sc -= 5 if sc < 100 else 0
        S.append((sc, v))
    S.sort(key=lambda x: -x[0]); S = S[:12]
    du = verify.durations([v["id"] for _, v in S])
    S = [(s_, v) for s_, v in S if du[v["id"]] and du[v["id"]]["embed"] and du[v["id"]]["duration"] <= 60]
    L = sorted([(score(e, v, True), v) for v in C.get(k, []) if v["id"] not in taken and v["id"] not in BLOCK], key=lambda x: -(x[0] or -99)); L = [x for x in L if x[0] is not None][:4]
    lv = verify.check_all([v["id"] for _, v in L]); L = [(s_, v) for s_, v in L if lv[v["id"]]["oembed"] == 200]
    pick, chs = [], [v["channel"] for v in cur]
    for s_, v in S:
        if len(pick) >= need_s: break
        if sum(1 for c in chs if c == v["channel"]) >= 3 and v["id"] not in PREFER.get(k, []): continue
        pick.append({"videoId": v["id"], "title": v["title"], "channel": v["channel"], "vertical": True}); chs.append(v["channel"]); taken.add(v["id"])
    if need_l and L:
        v = L[0][1]; pick.append({"videoId": v["id"], "title": v["title"], "channel": v["channel"]}); taken.add(v["id"])
    auto[k] = pick
    lines.append(f"## {k} | {e['n']} [{e['e']}] have S{ns} L{nl} need S{need_s} L{need_l}")
    for v in cur: lines.append(f"  = {'S' if v.get('vertical') else 'L'} {v['videoId']} {v['channel'][:28]:28} | {v['title']}")
    for p_ in pick: lines.append(f"  + {'S' if p_.get('vertical') else 'L'} {p_['videoId']} {p_['channel'][:28]:28} | {p_['title']}")
    for s_, v in [x for x in S if x[1]["id"] not in {p_['videoId'] for p_ in pick}][:4]:
        lines.append(f"    s {v['id']} {s_:.1f} {int(du[v['id']]['duration'])}s {v['channel'][:24]:24} | {v['title']}")
json.dump(auto, open(os.path.join(W, "auto.json"), "w"), indent=1)
open(os.path.join(W, "review.txt"), "w").write("\n".join(lines) + "\n")
print(sum(len(p_) for p_ in auto.values()), "picked for", len(auto), "exercises;", sum(1 for k, p_ in auto.items() if sum(1 for x in p_ if x.get("vertical")) + sum(1 for x in state["v"].get(k, []) if x.get("vertical")) < 2), "still <2 shorts")
