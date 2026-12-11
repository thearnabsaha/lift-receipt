import type { WorkoutExercise, WorkoutSet } from "./db/schema";

export const KG_PER_LB = 0.45359237;
export const toDisplay = (kg: number | null | undefined, unit: "kg" | "lb") =>
  kg == null ? null : unit === "kg" ? round(kg, 2) : round(kg / KG_PER_LB, 1);
export const toKg = (v: number | null | undefined, unit: "kg" | "lb") =>
  v == null || !Number.isFinite(v) ? null : unit === "kg" ? round(v, 3) : lbToKg(v);
/**
 * lb → kg that round-trips: picks the coarsest "plate-friendly" kg value (1, 0.5, 0.25, 0.1, 0.05, 0.01 steps)
 * that still displays as the same lb value. So 22.5 kg → 49.6 lb → 22.5 kg (not 22.498).
 */
export function lbToKg(lb: number) {
  const raw = lb * KG_PER_LB, shown = round(lb, 1);
  for (const step of [1, 0.5, 0.25, 0.1, 0.05, 0.01]) {
    const c = round(Math.round(raw / step) * step, 3);
    if (round(c / KG_PER_LB, 1) === shown) return c;
  }
  return round(raw, 3);
}
export const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** Epley estimated one-rep max. */
export function e1rm(weight: number | null, reps: number | null) {
  if (!weight || !reps || reps <= 0) return 0;
  if (reps === 1) return weight;
  return weight * (1 + reps / 30);
}

export const countsForStats = (s: WorkoutSet) => s.done && s.type !== "warmup";

export function setVolume(s: WorkoutSet) {
  return (s.weight ?? 0) * (s.reps ?? 0);
}

export function workoutVolume(exs: WorkoutExercise[]) {
  return exs.reduce((a, e) => a + e.sets.filter(countsForStats).reduce((b, s) => b + setVolume(s), 0), 0);
}

export function workoutSetCount(exs: WorkoutExercise[]) {
  return exs.reduce((a, e) => a + e.sets.filter(countsForStats).length, 0);
}

/** A set with no load (bodyweight / unloaded): weight empty or 0. */
export const isBodyweightSet = (s: Pick<WorkoutSet, "weight">) => !((s.weight ?? 0) > 0);

/** Working reps (warm-ups and unticked sets excluded). */
export function workoutReps(exs: WorkoutExercise[]) {
  return exs.reduce((a, e) => a + e.sets.filter(countsForStats).reduce((b, s) => b + Math.max(0, s.reps ?? 0), 0), 0);
}

/**
 * Volume for display. Bodyweight sets add 0 kg, so a bodyweight-only session would read "0 kg";
 * instead show its working reps. Mixed sessions keep the kg volume (bodyweight sets don't add load).
 */
export function volumeDisplay(volumeKg: number, reps: number, unit: "kg" | "lb") {
  if (volumeKg > 0) return { value: Math.round(unit === "kg" ? volumeKg : volumeKg / KG_PER_LB).toLocaleString("en-US"), /* round once (220.46 lb -> 220, not 220.5 -> 221) */ suffix: unit as string, bodyweight: false };
  if (reps > 0) return { value: reps.toLocaleString("en-US"), suffix: "reps", bodyweight: true };
  return { value: "0", suffix: unit as string, bodyweight: false };
}
export const workoutVolumeDisplay = (exs: WorkoutExercise[], unit: "kg" | "lb") => volumeDisplay(workoutVolume(exs), workoutReps(exs), unit);

/** Best working set: highest e1RM, then heaviest, then most reps (so bodyweight sets pick the most reps). */
export function bestSetOf<T extends Pick<WorkoutSet, "weight" | "reps" | "done" | "type">>(sets: T[]): T | null {
  let b: T | null = null;
  for (const s of sets) {
    if (!s.done || s.type === "warmup") continue;
    if (!b) { b = s; continue; }
    const k = [e1rm(s.weight, s.reps), s.weight ?? 0, s.reps ?? 0], kb = [e1rm(b.weight, b.reps), b.weight ?? 0, b.reps ?? 0];
    for (let i = 0; i < 3; i++) { if (k[i] > kb[i] + 1e-9) { b = s; break; } if (k[i] < kb[i] - 1e-9) break; }
  }
  return b;
}
/** "80 kg × 5", or "BW × 12" for an unloaded set. */
export function fmtSet(s: Pick<WorkoutSet, "weight" | "reps"> | null | undefined, unit: "kg" | "lb") {
  if (!s) return "—";
  return isBodyweightSet(s) ? `BW × ${s.reps ?? "-"}` : `${toDisplay(s.weight, unit)} ${unit} × ${s.reps ?? "-"}`;
}

/** maxReps = most reps in any working set; maxBwReps = most reps in an unloaded (bodyweight) set, the baseline for rep PRs. */
export type ExerciseBest = { maxWeight: number; bestE1rm: number; bestSetVolume: number; maxReps: number; maxBwReps: number };
export const emptyBest = (): ExerciseBest => ({ maxWeight: 0, bestE1rm: 0, bestSetVolume: 0, maxReps: 0, maxBwReps: 0 });

export function bestOf(sets: WorkoutSet[], base = emptyBest()): ExerciseBest {
  const b = { ...base };
  for (const s of sets.filter(countsForStats)) {
    b.maxWeight = Math.max(b.maxWeight, s.weight ?? 0);
    b.bestE1rm = Math.max(b.bestE1rm, e1rm(s.weight, s.reps));
    b.bestSetVolume = Math.max(b.bestSetVolume, setVolume(s));
    b.maxReps = Math.max(b.maxReps, s.reps ?? 0);
    if (isBodyweightSet(s)) b.maxBwReps = Math.max(b.maxBwReps ?? 0, s.reps ?? 0);
  }
  return b;
}

export type PRKind = "weight" | "e1rm" | "volume" | "reps";
/** Given prior best for an exercise, return PR kinds achieved per set index. */
/**
 * A kind only counts as a PR when the exercise already has a baseline for it (a first weighted session after
 * bodyweight-only history, or a first bodyweight session after weighted history, is a baseline, not a PR).
 * Rep PRs compare bodyweight sets with earlier bodyweight sets only, never with reps done under load.
 */
export function setPRs(sets: WorkoutSet[], prior: ExerciseBest): Record<number, PRKind[]> {
  const out: Record<number, PRKind[]> = {};
  const run = { ...prior, maxBwReps: prior.maxBwReps ?? 0 };
  const has = { weight: prior.maxWeight > 0, e1rm: prior.bestE1rm > 0, volume: prior.bestSetVolume > 0, reps: (prior.maxBwReps ?? 0) > 0 };
  sets.forEach((s, i) => {
    if (!countsForStats(s)) return;
    const k: PRKind[] = [];
    const w = s.weight ?? 0, r = s.reps ?? 0, e = e1rm(s.weight, s.reps), v = setVolume(s), bw = isBodyweightSet(s);
    if (has.weight && w > 0 && w > run.maxWeight) k.push("weight");
    if (has.e1rm && e > 0 && e > run.bestE1rm + 1e-9) k.push("e1rm");
    if (has.volume && v > 0 && v > run.bestSetVolume) k.push("volume");
    if (has.reps && bw && r > run.maxBwReps) k.push("reps");
    run.maxWeight = Math.max(run.maxWeight, w);
    run.bestE1rm = Math.max(run.bestE1rm, e);
    run.bestSetVolume = Math.max(run.bestSetVolume, v);
    run.maxReps = Math.max(run.maxReps, r);
    if (bw) run.maxBwReps = Math.max(run.maxBwReps, r);
    if (k.length) out[i] = k;
  });
  return out;
}

/** Plates per side for a target load. */
export function plates(target: number, bar: number, available: number[]) {
  let side = (target - bar) / 2;
  const res: number[] = [];
  if (side < 0) return { plates: res, remainder: side * 2 };
  for (const p of [...available].sort((a, b) => b - a)) {
    while (side + 1e-9 >= p) { res.push(p); side -= p; }
  }
  return { plates: res, remainder: round(side * 2, 3) };
}

export function formatDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}
