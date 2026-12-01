"""Pull every Short from trusted form-coaching channels' /shorts tabs (yt-dlp flat) → .work/shorts_corpus.json.
YouTube search (ytsearch) almost never returns real Shorts, so channel Shorts tabs are the Shorts source."""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
W = os.path.join(os.path.dirname(__file__), ".work"); os.makedirs(W, exist_ok=True)
CH = ["@deltabolic", "@JeffNippard", "@athleanx", "@JeremyEthier", "@RenaissancePeriodization", "@SquatUniversity", "@BuiltWithScience", "@MindPumpTV",
  "@E3Rehab", "@NASMtv", "@puregym", "@scottherman", "@AlanThrall", "@MegSquats", "@BretContreras1", "@garagestrength", "@TNation", "@HybridCalisthenics",
  "@FitnessFAQs", "@MuscleAndStrength", "@Bodybuildingcom", "@MensHealth", "@JohnRusin", "@TheMovementSystem", "@StrengthSide",
  "@BuffDudesWorkouts", "@MuscleWiki", "@musclewikiofficial", "@MaxEuceda", "@BarbellLogic", "@MyTrainingApp", "@WomensStrengthNation", "@JimStoppani",
  "@Calisthenicmovement", "@TomMorrisonBigLittle", "@SeanNalewanyj", "@MarkWildman", "@RehabMyPatient", "@ThePrehabGuys", "@OPEXFitness",
  "@GTN", "@gcn", "@DarkHorseRowing", "@Concept2Inc", "@EffortlessSwimming", "@MySwimPro", "@JumpRopeDudes", "@CrossFit", "@OnnitAcademy",
  "@catalystathletics", "@TorokhtiyOleksiy", "@mikethurston", "@kboges", "@HingeHealth", "@physiotutors", "@BarbellMedicine", "@ChrisHeria",
  "@THENX", "@JeffCavaliere", "@PeterAttiaMD", "@MovementByDavid", "@sydneycummings", "@Fitbod", "@hevyapp", "@JoeBennettHypertrophyCoach",
  "@PaulSklarXfit", "@KingOfWeighting", "@squatuniversity", "@PhysioNetworkOfficial", "@JacksonPeos", "@NippardShorts", "@DrMikeIsraetel", "@RPstrength",
  "@MarcusFilly", "@StrongFirst", "@KettlebellKings", "@MarkWildmanKettlebell", "@ElliottHulse", "@Concept2", "@pelotonfitness", "@runnersworld",
  "@TheRunExperience", "@StrengthRunning", "@Swimspire", "@GlobalTriathlonNetwork", "@AdamLawsonFitness"]
def g(c):
    r = subprocess.run(["yt-dlp", f"https://www.youtube.com/{c}/shorts", "--flat-playlist", "-J", "--playlist-end", "2000"], capture_output=True, text=True, timeout=600)
    try:
        d = json.loads(r.stdout)
        out = [{"id": e["id"], "title": e.get("title") or "", "channel": d.get("channel") or d.get("uploader") or c, "views": e.get("view_count") or 0,
                "duration": None, "trusted": True, "src": c} for e in d["entries"] if e.get("id")]
    except Exception: out = []
    print(c, len(out), flush=True); return out
seen, R = set(), []
with ThreadPoolExecutor(8) as p:
    for lst in p.map(g, CH):
        for v in lst:
            if v["id"] not in seen: seen.add(v["id"]); R.append(v)
json.dump(R, open(os.path.join(W, "shorts_corpus.json"), "w")); print("total", len(R))
