// Exercise → muscle-region mapping and per-muscle aggregation (pure; shared by UI + MCP).
import type { WorkoutExercise } from "./db/schema";
import { countsForStats, setVolume } from "./calc";
import { localDateKey, zonedMidnight } from "./tz";

export const REGIONS = [
  "chest", "deltoids", "trapezius", "upper-back", "lower-back", "biceps", "triceps", "forearm",
  "abs", "obliques", "gluteal", "quadriceps", "hamstring", "adductors", "calves",
] as const;
export type Region = (typeof REGIONS)[number];
export const REGION_NAME: Record<Region, string> = {
  chest: "Chest", deltoids: "Shoulders", trapezius: "Traps", "upper-back": "Lats / Upper back", "lower-back": "Lower back",
  biceps: "Biceps", triceps: "Triceps", forearm: "Forearms", abs: "Abs", obliques: "Obliques", gluteal: "Glutes",
  quadriceps: "Quads", hamstring: "Hamstrings", adductors: "Adductors", calves: "Calves",
};
/** Diagram paths that are drawn but never shaded. Extra diagram muscles fold into a region. */
export const PATH_ALIAS: Record<string, Region> = { serratus: "abs", "hip-flexors": "quadriceps", tibialis: "calves" };

type RMap = { primary: Region[]; secondary: Region[] };
const m = (primary: Region[], secondary: Region[] = []): RMap => ({ primary, secondary });

const BY_MUSCLE: Record<string, RMap> = {
  chest: m(["chest"], ["triceps", "deltoids"]),
  back: m(["upper-back"], ["biceps", "trapezius"]),
  shoulders: m(["deltoids"], ["triceps", "trapezius"]),
  biceps: m(["biceps"], ["forearm"]),
  triceps: m(["triceps"]),
  forearms: m(["forearm"]),
  quads: m(["quadriceps"], ["gluteal", "adductors"]),
  hamstrings: m(["hamstring"], ["gluteal", "lower-back"]),
  glutes: m(["gluteal"], ["hamstring"]),
  calves: m(["calves"]),
  core: m(["abs"], ["obliques"]),
  "full body": m(["quadriceps", "gluteal", "deltoids"], ["trapezius", "hamstring", "upper-back", "abs"]),
  cardio: m([]),
  other: m([]),
};
/** Name-based refinements, checked in order before falling back to the muscle field. */
const BY_NAME: [RegExp, RMap][] = [
  [/shrug/i, m(["trapezius"], ["forearm"])],
  [/deadlift|rack pull|good morning/i, m(["lower-back", "hamstring", "gluteal"], ["trapezius", "forearm", "quadriceps"])],
  [/back extension|hyperextension/i, m(["lower-back"], ["gluteal", "hamstring"])],
  [/face pull|reverse fly|pull apart/i, m(["deltoids"], ["trapezius", "upper-back"])],
  [/upright row/i, m(["deltoids", "trapezius"], ["biceps"])],
  [/lateral raise|front raise/i, m(["deltoids"])],
  [/adduction/i, m(["adductors"])],
  [/abduction|kickback \(?cable|cable kickback/i, m(["gluteal"])],
  [/hip thrust|glute bridge|pull through|swing/i, m(["gluteal"], ["hamstring"])],
  [/leg extension|sissy/i, m(["quadriceps"])],
  [/leg curl|nordic|glute ham/i, m(["hamstring"], ["calves"])],
  [/lunge|split squat|step up/i, m(["quadriceps", "gluteal"], ["adductors", "hamstring"])],
  [/russian twist|woodchop|side plank|bicycle|pallof/i, m(["obliques"], ["abs"])],
  [/close grip bench|dip|jm press|diamond/i, m(["triceps"], ["chest", "deltoids"])],
  [/pullover/i, m(["chest", "upper-back"], ["triceps"])],
  [/pull ?up|chin ?up|pulldown|muscle up/i, m(["upper-back"], ["biceps", "forearm"])],
  [/row/i, m(["upper-back"], ["biceps", "trapezius", "deltoids"])],
  [/hammer|reverse curl|wrist|farmer|dead hang/i, m(["forearm"], ["biceps"])],
  [/calf/i, m(["calves"])],
];
/**
 * Extra name patterns, only used when the muscle field gives nothing (custom / imported exercises saved as
 * "Other", or an exercise that no longer exists). They never override a real muscle field, so built-ins keep
 * their existing mapping.
 */
const BY_NAME_FALLBACK: [RegExp, RMap][] = [
  [/squat/i, BY_MUSCLE.quads],
  [/leg press|wall sit|quad/i, BY_MUSCLE.quads],
  [/leg raise|knee raise|sit ?up|crunch|plank|\babs?\b|core|rollout|dead bug|hollow|dragon flag|mountain climber|toe touch|flutter/i, BY_MUSCLE.core],
  [/shoulder press|overhead press|military press|arnold|\bdelt|shoulder|handstand|pike push/i, BY_MUSCLE.shoulders],
  [/bench|chest|\bflye?s?\b|pec|push ?ups?/i, BY_MUSCLE.chest],
  [/pulldown|pull-down|\blats?\b|\bchin/i, BY_MUSCLE.back],
  [/\bback\b/i, BY_MUSCLE.back],
  [/hamstring/i, BY_MUSCLE.hamstrings],
  [/glute|\bhips?\b/i, BY_MUSCLE.glutes],
  [/triceps|push ?down|skull ?crusher/i, BY_MUSCLE.triceps],
  [/biceps|curl/i, BY_MUSCLE.biceps],
  [/forearm|grip/i, BY_MUSCLE.forearms],
  [/trap/i, m(["trapezius"], ["forearm"])],
  [/rowing/i, m(["upper-back"], ["biceps", "quadriceps", "hamstring"])],
  [/burpee|clean|snatch|thruster|turkish|sled|battle rope|box jump|full body/i, BY_MUSCLE["full body"]],
  [/run|jog|treadmill|cycl|bike|spin|elliptical|stair|jump rope|swim|walk|cardio|sprint/i, BY_MUSCLE["full body"]],
];
export function regionsFor(name: string, muscle: string | null | undefined): RMap {
  const mu = (muscle ?? "").trim().toLowerCase();
  if (mu !== "cardio") for (const [re, r] of BY_NAME) if (re.test(name)) return r;
  const base = BY_MUSCLE[mu];
  if (base && base.primary.length) return base;
  // No usable muscle field (Other, missing, unknown, or Cardio): infer from the name so the exercise still counts.
  for (const [re, r] of [...(mu === "cardio" ? [] : BY_NAME), ...BY_NAME_FALLBACK]) if (re.test(name)) return r;
  // Cardio with an unrecognised name still trains the legs; anything else unknown counts as full body.
  return mu === "cardio" ? BY_MUSCLE["full body"] : m(["quadriceps", "gluteal", "deltoids"], ["trapezius", "hamstring", "upper-back", "abs"]);
}

export type MuscleStat = { region: Region; name: string; sets: number; volume: number; lastTrained: string | null; top: { name: string; sets: number }[] };
export const PERIODS = { "7d": 7, "30d": 30, "90d": 90, all: null } as const;
export type Period = keyof typeof PERIODS;
/**
 * First instant of a period in the user's zone: "7D" = today plus the 6 previous local calendar days, from local
 * midnight (not a rolling 7x24 h window, which dropped a workout done earlier in the day 7 days ago). null = all time.
 */
export function periodStart(period: Period, tz: string, now = new Date()): Date | null {
  const days = PERIODS[period];
  if (!days) return null;
  const [y, m, d] = localDateKey(now, tz).split("-").map(Number);
  const c = new Date(Date.UTC(y, m - 1, d - (days - 1)));
  return zonedMidnight(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate(), tz);
}

/** Primary muscles get 1 set per working set, secondaries 0.5. Warm-ups and unticked sets excluded. Volume in kg. */
export function muscleBalance(workouts: { startedAt: Date; exercises: WorkoutExercise[] }[], muscleOf: (exerciseId: string) => string | undefined): MuscleStat[] {
  const acc = new Map<Region, { sets: number; volume: number; last: number; ex: Map<string, number> }>();
  for (const r of REGIONS) acc.set(r, { sets: 0, volume: 0, last: 0, ex: new Map() });
  for (const w of workouts) for (const e of w.exercises) {
    const sets = e.sets.filter(countsForStats);
    if (!sets.length) continue;
    const vol = sets.reduce((a, s) => a + setVolume(s), 0);
    const { primary, secondary } = regionsFor(e.name, muscleOf(e.exerciseId));
    for (const [list, f] of [[primary, 1], [secondary, 0.5]] as const) for (const r of list) {
      const a = acc.get(r)!;
      a.sets += sets.length * f; a.volume += vol * f; a.last = Math.max(a.last, w.startedAt.getTime());
      a.ex.set(e.name, (a.ex.get(e.name) ?? 0) + sets.length * f);
    }
  }
  return REGIONS.map((region) => {
    const a = acc.get(region)!;
    return { region, name: REGION_NAME[region], sets: a.sets, volume: Math.round(a.volume), lastTrained: a.last ? new Date(a.last).toISOString() : null,
      top: [...a.ex].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([name, sets]) => ({ name, sets })) };
  }).sort((x, y) => y.sets - x.sets || y.volume - x.volume);
}

/** 0..4 shade step relative to the most-trained muscle. */
export function level(v: number, max: number) { return v <= 0 || max <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)); }
