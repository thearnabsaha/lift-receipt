# Build the "How to" data for every built-in exercise.
#  - 80 exercises: Everkinetic line drawings + steps (CC BY-SA 4.0, https://github.com/everkinetic/data), mapped in demo-map.json
#  - the rest: our own written steps + plain muscle names from howto-steps.json (no drawing; the UI shows a form-video tile)
# Usage: python3 scripts/build-demos.py /path/to/everkinetic  -> public/demos/*.webp + index.json, lib/data/demos.json
import html, json, os, re, sys
from PIL import Image, ImageOps
src = sys.argv[1]; here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
def bid(n): return "bi_" + re.sub(r"(^-|-$)", "", re.sub(r"[^a-z0-9]+", "-", n.lower()))
m = json.load(open(os.path.join(here, "demo-map.json")))
authored = json.load(open(os.path.join(here, "howto-steps.json")))
out = os.path.join(root, "public", "demos"); os.makedirs(out, exist_ok=True)

INTRO = re.compile(r"^(name:\s*)?(this|the|along with|don't let|using the|a preacher curl)\b.*\b(exercise|version|works|isolate|variation|uses)\b", re.I)
def clean_steps(raw):
    steps = []
    for s in raw:
        s = html.unescape(re.sub(r"<h\d>.*?</h\d>|<[^>]+>", "", s)).replace("\xa0", " ")
        s = re.sub(r"\s+", " ", s).strip()
        s = re.sub(r"^Name:\s*", "", s)
        if not s: continue
        sents = re.split(r"(?<=[.!?])\s+(?=[A-Z])", s)
        steps += sents if len(sents) >= 3 else [s]  # one long paragraph -> one step per sentence
    while len(steps) > 2 and INTRO.search(steps[0]): steps.pop(0)  # descriptive primer, the muscles row covers it
    return steps

def png(ek, st):
    for p in (f"{src}/src/exercises/{ek}/{ek}-{st}.png", f"{src}/dist/png/{ek}-{st}.png"):
        if os.path.exists(p): return p
    raise FileNotFoundError(f"{ek}-{st}.png")

data = {}
for name, ek in sorted(m.items()):
    j = json.load(open(f"{src}/src/exercises/{ek}/{ek}.json"))
    frames = []
    for k, st in enumerate(["relaxation", "tension"]):
        im = Image.open(png(ek, st)).convert("RGBA")
        bg = Image.new("RGBA", im.size, "white"); bg.alpha_composite(im)
        g = ImageOps.grayscale(bg.convert("RGB"))
        g = ImageOps.pad(g, (max(g.size),) * 2, color=255)  # square, centred
        g = g.resize((480, 480), Image.LANCZOS)
        fn = f"{ek}-{k}.webp"; g.save(os.path.join(out, fn), "WEBP", quality=82, method=6)
        frames.append(f"/demos/{fn}")
    cap = lambda s: s[:1].upper() + s[1:]
    data[bid(name)] = {"src": ek, "title": j["title"], "frames": frames, "steps": clean_steps(j.get("steps", [])),
        "primary": [cap(x) for x in j.get("primary", [])], "secondary": [cap(x) for x in j.get("secondary", [])]}
for name, a in sorted(authored.items()):
    if bid(name) in data: raise SystemExit(f"{name} is both mapped and authored")
    data[bid(name)] = {"src": "fortis", "title": name, "frames": [], "steps": a["steps"], "primary": a["primary"], "secondary": a.get("secondary", [])}
data = dict(sorted(data.items()))
json.dump(data, open(os.path.join(root, "lib", "data", "demos.json"), "w"), indent=1, ensure_ascii=False)
json.dump(data, open(os.path.join(out, "index.json"), "w"), separators=(",", ":"), ensure_ascii=False)  # lazily fetched by the client sheet
print(len(data), "entries,", sum(1 for d in data.values() if d["frames"]), "with drawings")
