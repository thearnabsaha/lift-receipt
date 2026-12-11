import { cache } from "react";
import "server-only";
import { and, asc, desc, eq, gte, ilike, isNull, lte, or, sql } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "crypto";
import { z } from "zod";
import { db, schema } from "./db";
import type { WorkoutExercise } from "./db/schema";
import { prsAgainst, prTimeline } from "./prs";
import { bestOf, e1rm, round, workoutReps, workoutSetCount, workoutVolume, countsForStats, setVolume } from "./calc";
import { muscleBalance, periodStart, type Period } from "./muscles";
import { BUILTIN_EXERCISES, builtinId } from "./data/exercises";
import { mondayOf, summarizeWeek, offsetToTz } from "./weekly";
import { addWeeks, defaultTz, isValidTz, localDateKey, mondayOfTz } from "./tz";
import { suggestNext, type Session } from "./coach";
import { planRoutine, normalizeConfig, describeConfig, type Plan, type ProgressionConfig } from "./progression";
import { buildCalendar } from "./calendar";
import { NOTE_MAX, validateStored } from "./measure";
import { normalizeExerciseInput } from "./exercise-input";

const { exercise, routine, workout, measurement, settings, apiKey, favoriteExercise, routineShare } = schema;
const id = () => randomUUID();

// ---------- zod shapes (shared by UI actions + MCP) ----------
export const setSchema = z.object({
  type: z.enum(["warmup", "normal", "drop", "failure"]).default("normal"),
  weight: z.number().min(0, "Weight can't be negative").max(1000, "Weight over 1000 kg looks like a typo").nullable().default(null),
  reps: z.number().int().min(0, "Reps can't be negative").max(1000, "Reps over 1000 looks like a typo").nullable().default(null),
  rpe: z.number().min(1).max(10).nullable().optional(),
  done: z.boolean().default(true),
});
export const workoutExerciseSchema = z.object({
  exerciseId: z.string(),
  name: z.string().default(""),
  notes: z.string().optional(),
  supersetId: z.string().nullable().optional(),
  restSec: z.number().int().nullable().optional(),
  sets: z.array(setSchema).default([]),
  progression: z.object({
    mode: z.enum(["off", "double", "linear"]),
    repMin: z.number().int().min(1).max(50).optional(), repMax: z.number().int().min(1).max(50).optional(),
    reps: z.number().int().min(1).max(50).optional(), increment: z.number().positive().max(50).optional(),
    unit: z.enum(["kg", "lb"]).optional(), deloadAfter: z.number().int().min(0).max(10).optional(), deloadPct: z.number().min(1).max(50).optional(),
  }).optional().catch(undefined),
});
export const workoutInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(120),
  notes: z.string().nullable().optional(),
  routineId: z.string().nullable().optional(),
  startedAt: z.coerce.date(),
  endedAt: z.coerce.date().nullable().optional(),
  exercises: z.array(workoutExerciseSchema),
});
export type WorkoutInput = z.infer<typeof workoutInputSchema>;
export const routineInputSchema = z.object({
  name: z.string().min(1).max(120),
  folder: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  exercises: z.array(workoutExerciseSchema),
});

// ---------- settings ----------
/** Deduped per request: the app layout and the page both need it. */
export const getSettings = cache(async (userId: string) => {
  const [s] = await db.select().from(settings).where(eq(settings.userId, userId));
  return s ?? { userId, unit: "kg", lengthUnit: "cm", restSec: 120, autoRest: true, timezone: null as string | null, timezoneOverride: null as string | null };
});
export async function updateSettings(userId: string, patch: Partial<{ unit: string; lengthUnit: string; restSec: number; autoRest: boolean; timezone: string | null; timezoneOverride: string | null }>) {
  for (const k of ["timezone", "timezoneOverride"] as const) if (patch[k] != null && !isValidTz(patch[k])) throw new Error("Invalid time zone");
  if (patch.unit !== undefined && patch.unit !== "kg" && patch.unit !== "lb") throw new Error("Unit must be kg or lb");
  if (patch.lengthUnit !== undefined && patch.lengthUnit !== "cm" && patch.lengthUnit !== "in") throw new Error("Length unit must be cm or in");
  const cur = await getSettings(userId);
  const next = { ...cur, ...patch, userId };
  // Only the patched columns are written on conflict: two quick toggles (e.g. kg then cm) can't overwrite each other with stale reads.
  const set = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && ["unit", "lengthUnit", "restSec", "autoRest", "timezone", "timezoneOverride"].includes(k)));
  const ins = db.insert(settings).values(next);
  await (Object.keys(set).length ? ins.onConflictDoUpdate({ target: settings.userId, set }) : ins.onConflictDoNothing());
  return next;
}
/** Store the device's detected IANA zone if it changed (silent background sync). */
export async function syncTimezone(userId: string, tz: string) {
  const cur = await getSettings(userId);
  if (cur.timezone !== tz) await updateSettings(userId, { timezone: tz });
}
/** The zone to bucket weeks/days in: manual override → given (device cookie / MCP param) → last detected device zone → default (Asia/Kolkata). */
export async function userTz(userId: string, given?: string | null) {
  const s = await getSettings(userId);
  if (isValidTz(s.timezoneOverride)) return s.timezoneOverride;
  if (isValidTz(given)) return given;
  if (given === undefined) {
    try { const { cookies } = await import("next/headers"); const c = decodeURIComponent((await cookies()).get("tz")?.value ?? ""); if (isValidTz(c)) return c; } catch { /* outside a request */ }
  }
  if (isValidTz(s.timezone)) return s.timezone;
  return defaultTz();
}

// ---------- exercises ----------
const visible = (userId: string) => or(isNull(exercise.userId), eq(exercise.userId, userId));

export async function listExercises(userId: string, f: { q?: string; muscle?: string; equipment?: string } = {}) {
  const conds = [visible(userId)];
  if (f.q) conds.push(ilike(exercise.name, `%${f.q}%`));
  if (f.muscle) conds.push(eq(exercise.muscle, f.muscle));
  if (f.equipment) conds.push(eq(exercise.equipment, f.equipment));
  return db.select().from(exercise).where(and(...conds)).orderBy(asc(exercise.name));
}
export async function getExercise(userId: string, exerciseId: string) {
  const [e] = await db.select().from(exercise).where(and(eq(exercise.id, exerciseId), visible(userId)));
  return e ?? null;
}
async function nameTaken(userId: string, name: string, exceptId?: string) {
  const rows = await db.select({ id: exercise.id }).from(exercise).where(and(visible(userId), ilike(exercise.name, name.replace(/[\\%_]/g, (c) => "\\" + c))));
  return rows.some((r) => r.id !== exceptId);
}
export async function createExercise(userId: string, d: { name: string; muscle: string; equipment: string; instructions?: string | null }) {
  const n = normalizeExerciseInput(d);
  if (!n.ok) throw new Error(n.error);
  if (await nameTaken(userId, n.data.name)) throw new Error(`"${n.data.name}" already exists in your library`);
  const row = { id: id(), userId, ...n.data };
  await db.insert(exercise).values(row);
  return row;
}
/** Edit a custom exercise; a rename is copied into past workouts and routines so history reads the same everywhere. */
export async function updateExercise(userId: string, exerciseId: string, d: { name: string; muscle: string; equipment: string; instructions?: string | null }) {
  const n = normalizeExerciseInput(d);
  if (!n.ok) throw new Error(n.error);
  const [cur] = await db.select().from(exercise).where(and(eq(exercise.id, exerciseId), eq(exercise.userId, userId)));
  if (!cur) throw new Error("Only your own custom exercises can be edited");
  if (cur.name !== n.data.name && await nameTaken(userId, n.data.name, exerciseId)) throw new Error(`"${n.data.name}" already exists in your library`);
  await db.update(exercise).set(n.data).where(eq(exercise.id, exerciseId));
  if (cur.name !== n.data.name) {
    const has = sql`${workout.exercises} @> ${JSON.stringify([{ exerciseId }])}::jsonb`;
    const rn = (exs: WorkoutExercise[]) => exs.map((e) => (e.exerciseId === exerciseId ? { ...e, name: n.data.name } : e));
    for (const w of await db.select({ id: workout.id, exercises: workout.exercises }).from(workout).where(and(eq(workout.userId, userId), has)))
      await db.update(workout).set({ exercises: rn(w.exercises) }).where(eq(workout.id, w.id));
    const rhas = sql`${routine.exercises} @> ${JSON.stringify([{ exerciseId }])}::jsonb`;
    for (const r of await db.select({ id: routine.id, exercises: routine.exercises }).from(routine).where(and(eq(routine.userId, userId), rhas)))
      await db.update(routine).set({ exercises: rn(r.exercises) }).where(eq(routine.id, r.id));
  }
  return { ...cur, ...n.data };
}
export async function deleteExercise(userId: string, exerciseId: string) {
  await db.delete(exercise).where(and(eq(exercise.id, exerciseId), eq(exercise.userId, userId)));
  await db.delete(favoriteExercise).where(and(eq(favoriteExercise.userId, userId), eq(favoriteExercise.exerciseId, exerciseId)));
}
/** Resolve by id, or by (case-insensitive) name; optionally create a custom exercise. */
export async function resolveExercise(userId: string, ref: { exerciseId?: string; name?: string }, create = true) {
  if (ref.exerciseId) {
    const e = await getExercise(userId, ref.exerciseId);
    if (e) return e;
  }
  if (ref.name) {
    const [e] = await db.select().from(exercise).where(and(visible(userId), ilike(exercise.name, ref.name.trim()))).limit(1);
    if (e) return e;
    const [fuzzy] = await db.select().from(exercise).where(and(visible(userId), ilike(exercise.name, `${ref.name.trim()}%`))).orderBy(asc(sql`length(${exercise.name})`)).limit(1);
    if (fuzzy) return fuzzy;
    if (create) return createExercise(userId, { name: ref.name.slice(0, 80), muscle: "Other", equipment: "Other" });
  }
  throw new Error(`Exercise not found: ${ref.exerciseId ?? ref.name}`);
}

async function normalizeExercises(userId: string, exs: WorkoutExercise[]) {
  const out: WorkoutExercise[] = [];
  for (const e of exs) {
    const ex = await resolveExercise(userId, { exerciseId: e.exerciseId, name: e.name }, true);
    out.push({ ...e, exerciseId: ex.id, name: ex.name });
  }
  return out;
}

// ---------- routines ----------
export async function listRoutines(userId: string) {
  return db.select().from(routine).where(eq(routine.userId, userId)).orderBy(asc(routine.folder), asc(routine.name));
}
export async function getRoutine(userId: string, routineId: string) {
  const [r] = await db.select().from(routine).where(and(eq(routine.id, routineId), eq(routine.userId, userId)));
  return r ?? null;
}
export async function createRoutine(userId: string, input: z.input<typeof routineInputSchema>) {
  const d = routineInputSchema.parse(input);
  const row = { id: id(), userId, name: d.name, folder: d.folder ?? null, notes: d.notes ?? null, exercises: await normalizeExercises(userId, d.exercises as WorkoutExercise[]) };
  await db.insert(routine).values(row);
  return row;
}
export async function updateRoutine(userId: string, routineId: string, input: z.input<typeof routineInputSchema>) {
  const d = routineInputSchema.parse(input);
  await db.update(routine).set({ name: d.name, folder: d.folder ?? null, notes: d.notes ?? null, exercises: await normalizeExercises(userId, d.exercises as WorkoutExercise[]), updatedAt: new Date() })
    .where(and(eq(routine.id, routineId), eq(routine.userId, userId)));
  return getRoutine(userId, routineId);
}
/** Routine behind the most recent workout that came from one (for /workout?routine=last). */
export async function lastRoutineId(userId: string) {
  const [r] = await db.select({ id: workout.routineId }).from(workout).innerJoin(routine, eq(routine.id, workout.routineId)).where(eq(workout.userId, userId)).orderBy(desc(workout.startedAt)).limit(1);
  return r?.id ?? null;
}
export async function deleteRoutine(userId: string, routineId: string) {
  await db.delete(routine).where(and(eq(routine.id, routineId), eq(routine.userId, userId)));
}

// ---------- workouts ----------
export async function listWorkouts(userId: string, f: { from?: Date; to?: Date; limit?: number } = {}) {
  const conds = [eq(workout.userId, userId)];
  if (f.from) conds.push(gte(workout.startedAt, f.from));
  if (f.to) conds.push(lte(workout.startedAt, f.to));
  return db.select().from(workout).where(and(...conds)).orderBy(desc(workout.startedAt)).limit(f.limit ?? 500);
}
export async function getWorkout(userId: string, workoutId: string) {
  const [w] = await db.select().from(workout).where(and(eq(workout.id, workoutId), eq(workout.userId, userId)));
  return w ?? null;
}
/** Create or replace a workout (idempotent on id, used by offline sync). */
export async function saveWorkout(userId: string, input: z.input<typeof workoutInputSchema>) {
  const d = workoutInputSchema.parse(input);
  const exs = await normalizeExercises(userId, d.exercises as WorkoutExercise[]);
  const row = { id: d.id ?? id(), userId, name: d.name, notes: d.notes ?? null, routineId: d.routineId ?? null, startedAt: d.startedAt, endedAt: d.endedAt ?? null, exercises: exs };
  if (d.id) {
    const existing = await db.select({ userId: workout.userId }).from(workout).where(eq(workout.id, d.id));
    if (existing[0] && existing[0].userId !== userId) throw new Error("Not found");
  }
  await db.insert(workout).values(row).onConflictDoUpdate({
    target: workout.id,
    set: { name: row.name, notes: row.notes, routineId: row.routineId, startedAt: row.startedAt, endedAt: row.endedAt, exercises: row.exercises },
  });
  return row;
}
export async function deleteWorkout(userId: string, workoutId: string) {
  const r = await db.delete(workout).where(and(eq(workout.id, workoutId), eq(workout.userId, userId))).returning({ id: workout.id });
  return r.length > 0;
}
export async function addSet(userId: string, workoutId: string, ref: { exerciseId?: string; name?: string }, set: z.input<typeof setSchema>) {
  const w = await getWorkout(userId, workoutId);
  if (!w) throw new Error("Workout not found");
  const ex = await resolveExercise(userId, ref, true);
  const exs = [...w.exercises];
  let we = exs.find((e) => e.exerciseId === ex.id);
  if (!we) { we = { exerciseId: ex.id, name: ex.name, sets: [] }; exs.push(we); }
  we.sets.push(setSchema.parse(set));
  await db.update(workout).set({ exercises: exs }).where(eq(workout.id, workoutId));
  return { ...w, exercises: exs };
}
export async function finishWorkout(userId: string, workoutId: string, endedAt = new Date()) {
  await db.update(workout).set({ endedAt }).where(and(eq(workout.id, workoutId), eq(workout.userId, userId)));
  return getWorkout(userId, workoutId);
}

/** PR badges for a workout compared with everything before it. */
export async function workoutPRs(userId: string, w: { id: string; startedAt: Date; exercises: WorkoutExercise[] }) {
  const prior = await db.select().from(workout).where(and(eq(workout.userId, userId), sql`${workout.startedAt} < ${w.startedAt.toISOString()}`));
  return prsAgainst(prior, w);
}

export function summarizeWorkout(w: typeof workout.$inferSelect) {
  return {
    id: w.id, name: w.name, startedAt: w.startedAt, endedAt: w.endedAt,
    durationMin: w.endedAt ? Math.round((+w.endedAt - +w.startedAt) / 60000) : null,
    exercises: w.exercises.map((e) => ({ name: e.name, sets: e.sets.filter(countsForStats).length })),
    volumeKg: round(workoutVolume(w.exercises), 1), sets: workoutSetCount(w.exercises), reps: workoutReps(w.exercises),
  };
}

// ---------- analytics ----------
export async function exerciseHistory(userId: string, exerciseId: string) {
  const all = await db.select().from(workout).where(and(eq(workout.userId, userId), sql`${workout.exercises} @> ${JSON.stringify([{ exerciseId }])}::jsonb`)).orderBy(asc(workout.startedAt));
  return all.map((w) => {
    const sets = w.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets);
    const b = bestOf(sets);
    return {
      workoutId: w.id, workoutName: w.name, date: w.startedAt, sets,
      maxWeight: b.maxWeight, bestE1rm: round(b.bestE1rm, 1),
      volume: round(sets.filter(countsForStats).reduce((a, s) => a + setVolume(s), 0), 1), maxReps: b.maxReps,
      reps: sets.filter(countsForStats).reduce((a, s) => a + Math.max(0, s.reps ?? 0), 0),
    };
  });
}

export async function personalRecords(userId: string, exerciseId?: string) {
  const all = await db.select().from(workout).where(eq(workout.userId, userId)).orderBy(asc(workout.startedAt));
  const recs = new Map<string, { exerciseId: string; name: string; maxWeight: number; maxWeightDate?: Date; bestE1rm: number; bestE1rmDate?: Date; bestSetVolume: number; maxReps: number; maxBwReps: number; repMaxes: Record<number, number> }>();
  for (const w of all) for (const e of w.exercises) {
    if (exerciseId && e.exerciseId !== exerciseId) continue;
    const r = recs.get(e.exerciseId) ?? { exerciseId: e.exerciseId, name: e.name, maxWeight: 0, bestE1rm: 0, bestSetVolume: 0, maxReps: 0, maxBwReps: 0, repMaxes: {} };
    r.name = e.name || r.name; // latest name wins
    for (const s of e.sets.filter(countsForStats)) {
      const wt = s.weight ?? 0, reps = s.reps ?? 0;
      if (wt > r.maxWeight) { r.maxWeight = wt; r.maxWeightDate = w.startedAt; }
      const est = e1rm(wt, reps);
      if (est > r.bestE1rm + 1e-9) { r.bestE1rm = est; r.bestE1rmDate = w.startedAt; }
      r.bestSetVolume = Math.max(r.bestSetVolume, wt * reps);
      r.maxReps = Math.max(r.maxReps, reps);
      if (wt <= 0) r.maxBwReps = Math.max(r.maxBwReps, reps);
      else if (reps >= 1 && reps <= 12) r.repMaxes[reps] = Math.max(r.repMaxes[reps] ?? 0, wt);
    }
    recs.set(e.exerciseId, r);
  }
  return [...recs.values()].map((r) => ({ ...r, bestE1rm: round(r.bestE1rm, 1) })).sort((a, b) => b.bestE1rm - a.bestE1rm || b.maxBwReps - a.maxBwReps);
}

/** Chronological PR feed (newest first) + current records, one pass over all workouts. */
export async function prHistory(userId: string) {
  const all = await db.select({ id: workout.id, name: workout.name, startedAt: workout.startedAt, exercises: workout.exercises }).from(workout).where(eq(workout.userId, userId)).orderBy(asc(workout.startedAt));
  return prTimeline(all);
}

export async function progressSummary(userId: string, weeks = 12, tzIn?: string | null) {
  const tz = await userTz(userId, tzIn);
  const from = addWeeks(mondayOfTz(new Date(), tz), -(weeks - 1), tz);
  const all = await listWorkouts(userId, { from, limit: 2000 });
  const buckets = new Map<string, { week: string; workouts: number; volumeKg: number; sets: number; durationMin: number }>();
  for (let i = 0; i < weeks; i++) { const k = localDateKey(addWeeks(from, i, tz), tz); buckets.set(k, { week: k, workouts: 0, volumeKg: 0, sets: 0, durationMin: 0 }); }
  for (const w of all) {
    const b = buckets.get(localDateKey(mondayOfTz(w.startedAt, tz), tz)); if (!b) continue;
    b.workouts++; b.volumeKg = round(b.volumeKg + workoutVolume(w.exercises), 1); b.sets += workoutSetCount(w.exercises);
    if (w.endedAt) b.durationMin += Math.round((+w.endedAt - +w.startedAt) / 60000);
  }
  return [...buckets.values()];
}

export async function workoutCount(userId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(workout).where(eq(workout.userId, userId));
  return Number(r?.n ?? 0);
}

export async function getStats(userId: string, tzIn?: string | null) {
  const tz = await userTz(userId, tzIn);
  const weekStart = (d: Date) => mondayOfTz(d, tz);
  const all = await listWorkouts(userId, { limit: 5000 });
  const totalVolume = all.reduce((a, w) => a + workoutVolume(w.exercises), 0);
  const totalSets = all.reduce((a, w) => a + workoutSetCount(w.exercises), 0);
  const totalReps = all.reduce((a, w) => a + workoutReps(w.exercises), 0);
  const totalMin = all.reduce((a, w) => a + (w.endedAt ? (+w.endedAt - +w.startedAt) / 60000 : 0), 0);
  const freq = new Map<string, { name: string; count: number }>();
  for (const w of all) for (const e of w.exercises) { const f = freq.get(e.exerciseId) ?? { name: e.name, count: 0 }; f.count++; freq.set(e.exerciseId, f); }
  // weekly streak: consecutive weeks (ending this or last week) with >= 1 workout
  const weeksSet = new Set(all.map((w) => weekStart(w.startedAt).getTime()));
  let streak = 0; let cur = weekStart(new Date());
  if (!weeksSet.has(+cur)) cur = addWeeks(cur, -1, tz);
  while (weeksSet.has(+cur)) { streak++; cur = addWeeks(cur, -1, tz); }
  const thisWeek = all.filter((w) => weekStart(w.startedAt).getTime() === weekStart(new Date()).getTime()).length;
  return {
    totalWorkouts: all.length, totalVolumeKg: Math.round(totalVolume), totalSets, totalReps, totalHours: round(totalMin / 60, 1),
    weekStreak: streak, workoutsThisWeek: thisWeek, lastWorkout: all[0] ? { id: all[0].id, name: all[0].name, date: all[0].startedAt } : null,
    topExercises: [...freq.values()].sort((a, b) => b.count - a.count).slice(0, 5),
  };
}

// ---------- measurements ----------
export { MEASUREMENT_KINDS } from "./measure";
export type MeasurementInput = { id?: string; kind: string; value: number; date?: Date; note?: string | null };
function checkMeasurement(d: MeasurementInput) {
  const err = validateStored(d.kind, d.value);
  if (err) throw new Error(err);
  if (d.date && (isNaN(+d.date) || +d.date > Date.now() + 36 * 3600e3 || d.date.getUTCFullYear() < 1950)) throw new Error("Pick a date that isn't in the future");
  const note = d.note?.trim() || null;
  if (note && note.length > NOTE_MAX) throw new Error(`Note is too long (max ${NOTE_MAX} characters)`);
  return note;
}
/** Create (or, with a client id, idempotently upsert: safe for offline retries). */
export async function logMeasurement(userId: string, d: MeasurementInput) {
  const note = checkMeasurement(d);
  const row = { id: d.id && /^[\w-]{8,64}$/.test(d.id) ? d.id : id(), userId, kind: d.kind, value: d.value, date: d.date ?? new Date(), note };
  const existing = await db.select({ userId: measurement.userId }).from(measurement).where(eq(measurement.id, row.id));
  if (existing[0] && existing[0].userId !== userId) throw new Error("Not found");
  await db.insert(measurement).values(row).onConflictDoUpdate({ target: measurement.id, set: { kind: row.kind, value: row.value, date: row.date, note: row.note } });
  return row;
}
export async function updateMeasurement(userId: string, mid: string, d: Omit<MeasurementInput, "id">) {
  const note = checkMeasurement(d);
  const r = await db.update(measurement).set({ kind: d.kind, value: d.value, ...(d.date ? { date: d.date } : {}), note })
    .where(and(eq(measurement.id, mid), eq(measurement.userId, userId))).returning();
  if (!r[0]) throw new Error("Measurement not found");
  return r[0];
}
export async function listMeasurements(userId: string, kind?: string) {
  const conds = [eq(measurement.userId, userId)];
  if (kind) conds.push(eq(measurement.kind, kind));
  return db.select().from(measurement).where(and(...conds)).orderBy(desc(measurement.date));
}
export async function deleteMeasurement(userId: string, mid: string) {
  const r = await db.delete(measurement).where(and(eq(measurement.id, mid), eq(measurement.userId, userId))).returning({ id: measurement.id });
  return r.length > 0;
}

// ---------- API keys ----------
const hashKey = (raw: string) => createHash("sha256").update(raw).digest("hex");
export async function createApiKey(userId: string, name: string) {
  const raw = "lr_" + randomBytes(24).toString("base64url");
  const row = { id: id(), userId, name: name || "Grok Bot", prefix: raw.slice(0, 8), hash: hashKey(raw) };
  await db.insert(apiKey).values(row);
  return { ...row, key: raw };
}
export async function listApiKeys(userId: string) {
  return db.select({ id: apiKey.id, name: apiKey.name, prefix: apiKey.prefix, createdAt: apiKey.createdAt, lastUsedAt: apiKey.lastUsedAt, revokedAt: apiKey.revokedAt })
    .from(apiKey).where(eq(apiKey.userId, userId)).orderBy(desc(apiKey.createdAt));
}
export async function revokeApiKey(userId: string, keyId: string) {
  await db.update(apiKey).set({ revokedAt: new Date() }).where(and(eq(apiKey.id, keyId), eq(apiKey.userId, userId)));
}
export async function verifyApiKey(raw: string) {
  const [k] = await db.select().from(apiKey).where(and(eq(apiKey.hash, hashKey(raw)), isNull(apiKey.revokedAt)));
  if (!k) return null;
  await db.update(apiKey).set({ lastUsedAt: new Date() }).where(eq(apiKey.id, k.id));
  return k.userId;
}

/** Most recent completed sets per exercise ("Previous" column). */
export async function lastPerformance(userId: string) {
  const recent = await listWorkouts(userId, { limit: 150 });
  const map: Record<string, { weight: number | null; reps: number | null; type: WorkoutExercise["sets"][number]["type"] }[]> = {};
  for (const w of recent) for (const e of w.exercises) {
    if (map[e.exerciseId]) continue;
    const sets = e.sets.filter((s) => s.done).map((s) => ({ weight: s.weight, reps: s.reps, type: s.type }));
    if (sets.length) map[e.exerciseId] = sets;
  }
  return map;
}

export async function exerciseLite(userId: string) {
  const [list, favs] = await Promise.all([listExercises(userId), favoriteIds(userId)]);
  const f = new Set(favs);
  return list.map((e) => ({ id: e.id, name: e.name, muscle: e.muscle, equipment: e.equipment, userId: e.userId, fav: f.has(e.id) }));
}

// ---------- favourites ----------
export async function favoriteIds(userId: string) {
  return (await db.select({ id: favoriteExercise.exerciseId }).from(favoriteExercise).where(eq(favoriteExercise.userId, userId))).map((r) => r.id);
}
export async function setFavorite(userId: string, exerciseId: string, fav: boolean) {
  if (fav) {
    if (!(await getExercise(userId, exerciseId))) throw new Error("Exercise not found");
    await db.insert(favoriteExercise).values({ userId, exerciseId }).onConflictDoNothing();
  } else await db.delete(favoriteExercise).where(and(eq(favoriteExercise.userId, userId), eq(favoriteExercise.exerciseId, exerciseId)));
  return { exerciseId, favorite: fav };
}
export async function listFavorites(userId: string) {
  const ids = new Set(await favoriteIds(userId));
  return (await listExercises(userId)).filter((e) => ids.has(e.id)).map((e) => ({ id: e.id, name: e.name, muscle: e.muscle, equipment: e.equipment }));
}

// ---------- routine sharing ----------
export async function getShareFor(userId: string, routineId: string) {
  const [r] = await db.select().from(routineShare).where(and(eq(routineShare.routineId, routineId), eq(routineShare.userId, userId), isNull(routineShare.revokedAt))).limit(1);
  return r ?? null;
}
/** Returns the active share token for a routine, creating one if needed. */
export async function shareRoutine(userId: string, routineId: string) {
  if (!(await getRoutine(userId, routineId))) throw new Error("Routine not found");
  const cur = await getShareFor(userId, routineId);
  if (cur) return cur;
  const row = { token: randomBytes(18).toString("base64url"), routineId, userId, createdAt: new Date(), revokedAt: null };
  await db.insert(routineShare).values(row);
  return row;
}
export async function unshareRoutine(userId: string, routineId: string) {
  const r = await db.update(routineShare).set({ revokedAt: new Date() }).where(and(eq(routineShare.routineId, routineId), eq(routineShare.userId, userId), isNull(routineShare.revokedAt))).returning({ token: routineShare.token });
  return r.length;
}
export async function sharedRoutineIds(userId: string) {
  return (await db.select({ id: routineShare.routineId }).from(routineShare).where(and(eq(routineShare.userId, userId), isNull(routineShare.revokedAt)))).map((r) => r.id);
}
/** Public, read-only view of a shared routine. No owner history or ids are exposed. */
export async function getSharedRoutine(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [r] = await db.select({ name: routine.name, notes: routine.notes, exercises: routine.exercises, createdAt: routineShare.createdAt, owner: schema.user.name, unit: settings.unit })
    .from(routineShare).innerJoin(routine, eq(routine.id, routineShare.routineId)).innerJoin(schema.user, eq(schema.user.id, routineShare.userId)).leftJoin(settings, eq(settings.userId, routineShare.userId))
    .where(and(eq(routineShare.token, token), isNull(routineShare.revokedAt)));
  if (!r) return null;
  return { name: r.name, notes: r.notes, sharedAt: r.createdAt, owner: r.owner?.split(" ")[0] || null, unit: (r.unit === "lb" ? "lb" : "kg") as "kg" | "lb",
    exercises: r.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, notes: e.notes, supersetId: e.supersetId ?? null, ...(e.progression ? { progression: e.progression } : {}), sets: e.sets.map((x) => ({ type: x.type, weight: x.weight, reps: x.reps, rpe: null, done: false })) })) };
}
/** Copy a shared routine into the user's routines (always a new routine; nothing is overwritten). */
export async function importSharedRoutine(userId: string, token: string) {
  const r = await getSharedRoutine(token);
  if (!r) throw new Error("This share link is no longer active");
  const names = new Set((await listRoutines(userId)).map((x) => x.name));
  let name = r.name; for (let i = 2; names.has(name); i++) name = `${r.name} (${i})`;
  return createRoutine(userId, { name, folder: "Imported", notes: r.notes, exercises: r.exercises });
}

// ---------- weekly summary ----------
/** `timezone` (IANA) wins over the deprecated `tzOffsetMin`; otherwise the user's own zone (override → device → default). */
export async function getWeeklySummary(userId: string, opts: { weekStart?: Date; timezone?: string | null; tzOffsetMin?: number } = {}) {
  const tz = isValidTz(opts.timezone) ? opts.timezone : opts.tzOffsetMin != null ? offsetToTz(opts.tzOffsetMin) : await userTz(userId);
  const thisMon = mondayOf(new Date(), tz);
  const start = opts.weekStart ? mondayOf(opts.weekStart, tz) : addWeeks(thisMon, -1, tz);
  const [all, lookup, st] = await Promise.all([
    db.select().from(workout).where(and(eq(workout.userId, userId), lte(workout.startedAt, addWeeks(start, 1, tz)))).orderBy(asc(workout.startedAt)),
    muscleLookup(userId), getSettings(userId),
  ]);
  return summarizeWeek(all, start, (id) => lookup.get(id), new Date(), { tz, unit: st.unit === "lb" ? "lb" : "kg" });
}

// ---------- coaching ----------
async function sessionsByExercise(userId: string, from?: Date) {
  const conds = [eq(workout.userId, userId)];
  if (from) conds.push(gte(workout.startedAt, from));
  const rows = await db.select().from(workout).where(and(...conds)).orderBy(asc(workout.startedAt));
  const m = new Map<string, { name: string; sessions: Session[] }>();
  for (const w of rows) for (const e of w.exercises) {
    const x = m.get(e.exerciseId) ?? { name: e.name, sessions: [] };
    x.sessions.push({ date: w.startedAt, sets: e.sets }); m.set(e.exerciseId, x);
  }
  return { rows, m };
}
const dispW = (kg: number | null, unit: "kg" | "lb") => (kg == null ? null : unit === "kg" ? round(kg, 2) : round(kg / 0.45359237, 1));

export async function suggestProgression(userId: string, opts: { routineId?: string; repMin?: number; repMax?: number } = {}) {
  const unit = (await getSettings(userId)).unit as "kg" | "lb";
  const { m } = await sessionsByExercise(userId, new Date(Date.now() - 120 * 864e5));
  let targets: { exerciseId: string; name: string; repMax?: number }[];
  let routineName: string | null = null;
  if (opts.routineId) {
    const r = await getRoutine(userId, opts.routineId);
    if (!r) throw new Error("Routine not found");
    routineName = r.name;
    targets = r.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, repMax: Math.max(0, ...e.sets.map((s) => s.reps ?? 0)) || undefined }));
  } else {
    targets = [...m.entries()].sort((a, b) => +b[1].sessions.at(-1)!.date - +a[1].sessions.at(-1)!.date).slice(0, 15).map(([id, v]) => ({ exerciseId: id, name: v.name }));
  }
  return {
    unit, routine: routineName, rule: "Double progression: all working sets at the top weight reach the top of the rep range → add the smallest increment and restart at the bottom; otherwise same weight, +1 rep. No progress in 3+ sessions → deload ~10%.",
    note: "Exercises with a progression setting on the routine (set_exercise_progression) follow that setting instead — see get_progression_suggestions.",
    suggestions: targets.map((t) => {
      const ss = m.get(t.exerciseId)?.sessions ?? [];
      const s = suggestNext(t.name, ss, { unit, repMax: opts.repMax ?? t.repMax, repMin: opts.repMin });
      return { exerciseId: t.exerciseId, exercise: t.name, action: s.action, nextWeight: dispW(s.weightKg, unit), nextReps: s.reps, sets: s.sets,
        lastWeight: dispW(s.lastWeightKg, unit), lastReps: s.lastReps, stalled: s.stalled, sessionsLogged: ss.length, lastDone: ss.at(-1)?.date ?? null, reason: s.reason };
    }),
  };
}

// ---------- auto progression (config on routine exercise JSON; see lib/progression.ts) ----------
async function progressionHistory(userId: string) {
  return db.select({ routineId: workout.routineId, startedAt: workout.startedAt, endedAt: workout.endedAt, exercises: workout.exercises })
    .from(workout).where(eq(workout.userId, userId)).orderBy(desc(workout.startedAt)).limit(200);
}
async function equipmentMap(userId: string) {
  return Object.fromEntries((await listExercises(userId)).map((e) => [e.id, e.equipment]));
}
/** Suggestions per routine id for every progression-enabled exercise (used to pre-fill on start). */
export async function routinePlans(userId: string, routines: { id: string; exercises: WorkoutExercise[] }[], unit: "kg" | "lb") {
  const withProg = routines.filter((r) => r.exercises.some((e) => normalizeConfig(e.progression)));
  if (!withProg.length) return {} as Record<string, Plan[]>;
  const [hist, equipment] = await Promise.all([progressionHistory(userId), equipmentMap(userId)]);
  return Object.fromEntries(withProg.map((r) => [r.id, planRoutine(r, hist, { unit, equipment })])) as Record<string, Plan[]>;
}
export async function getProgressionSuggestions(userId: string, routineId?: string) {
  const unit = (await getSettings(userId)).unit as "kg" | "lb";
  const rs = routineId ? [await getRoutine(userId, routineId)].filter(Boolean) as Awaited<ReturnType<typeof listRoutines>> : await listRoutines(userId);
  if (routineId && !rs.length) throw new Error("Routine not found");
  const [hist, equipment] = await Promise.all([progressionHistory(userId), equipmentMap(userId)]);
  return { unit, routines: rs.map((r) => {
    const plans = planRoutine(r, hist, { unit, equipment });
    return { routineId: r.id, routine: r.name, exercises: r.exercises.map((e, slot) => {
      const p = plans.find((x) => x.slot === slot)?.suggestion;
      return { slot, exerciseId: e.exerciseId, exercise: e.name, progression: describeConfig(e.progression, equipment[e.exerciseId], unit),
        ...(p ? { outcome: p.outcome, nextWeight: dispW(p.weightKg, unit), nextReps: p.reps, lastWeight: dispW(p.lastWeightKg, unit), lastReps: p.lastReps, label: p.label, reason: p.reason } : { outcome: "off" }) };
    }) };
  }).filter((r) => !routineId ? r.exercises.some((e) => e.outcome !== "off") : true) };
}
/** Set (or turn off) progression on one routine exercise, matched by slot index, exercise id or name. */
export async function setExerciseProgression(userId: string, routineId: string, exercise: string | number, cfg: ProgressionConfig) {
  const r = await getRoutine(userId, routineId);
  if (!r) throw new Error("Routine not found");
  const q = String(exercise).toLowerCase();
  let slot = typeof exercise === "number" ? exercise : r.exercises.findIndex((e) => e.exerciseId === exercise);
  if (slot < 0) slot = r.exercises.findIndex((e) => e.name.toLowerCase() === q);
  if (slot < 0) slot = r.exercises.findIndex((e) => e.name.toLowerCase().includes(q));
  if (slot < 0 || !r.exercises[slot]) throw new Error(`Exercise "${exercise}" not in this routine`);
  const unit = (await getSettings(userId)).unit as "kg" | "lb";
  const eq_ = (await equipmentMap(userId))[r.exercises[slot].exerciseId];
  const n = cfg.mode === "off" ? null : normalizeConfig({ unit, ...cfg }, eq_, unit);
  const exercises = r.exercises.map((e, i) => { if (i !== slot) return e; const { progression: _p, ...rest } = e; return n ? { ...rest, progression: n } : rest; });
  await db.update(routine).set({ exercises, updatedAt: new Date() }).where(and(eq(routine.id, routineId), eq(routine.userId, userId)));
  return { routineId, slot, exercise: r.exercises[slot].name, progression: n ?? { mode: "off" }, summary: describeConfig(n, eq_, unit) };
}

export async function getCoachingContext(userId: string) {
  const sixW = new Date(Date.now() - 42 * 864e5);
  const [st, { rows, m }, balance, prs, routines, meas, favs, weekly] = await Promise.all([
    getSettings(userId), sessionsByExercise(userId, sixW), getMuscleBalance(userId, "30d"), personalRecords(userId), listRoutines(userId), listMeasurements(userId), listFavorites(userId), progressSummary(userId, 6),
  ]);
  const unit = st.unit as "kg" | "lb";
  const tz = await userTz(userId);
  const day = (d: Date) => localDateKey(d, tz); // the user's local calendar date, not the UTC one
  const latest: Record<string, { value: number; date: string }> = {};
  for (const x of meas) if (!latest[x.kind]) latest[x.kind] = { value: round(x.value, 2), date: day(x.date) };
  const exercises = [...m.entries()].map(([id, v]) => ({
    exerciseId: id, name: v.name, sessions: v.sessions.length, lastDone: day(v.sessions.at(-1)!.date),
    trend: v.sessions.map((s) => { const b = bestOf(s.sets); const top = s.sets.filter(countsForStats).reduce<typeof s.sets[number] | null>((a, x) => (!a || e1rm(x.weight, x.reps) > e1rm(a.weight, a.reps) ? x : a), null);
      return { date: day(s.date), bestSet: top ? `${top.weight ? dispW(top.weight, unit) : "BW"}x${top.reps ?? 0}` : null, e1rm: dispW(round(b.bestE1rm, 1), unit) }; }),
  })).sort((a, b) => b.sessions - a.sessions);
  return {
    unit, weightsIn: unit, timezone: tz, generatedAt: new Date().toISOString(),
    lastWorkouts: rows.slice(-5).reverse().map((w) => ({ name: w.name, date: day(w.startedAt), sets: workoutSetCount(w.exercises), reps: workoutReps(w.exercises) })),
    weeklyVolume: weekly.map((w) => ({ week: w.week, workouts: w.workouts, sets: w.sets, volume: dispW(w.volumeKg, unit), minutes: w.durationMin })),
    exercises,
    muscleBalance30d: balance.muscles.map((x) => ({ muscle: x.name, sets: x.sets, lastTrained: x.lastTrained ? day(new Date(x.lastTrained)) : null })),
    personalRecords: prs.slice(0, 15).map((p) => ({ exercise: p.name, maxWeight: dispW(p.maxWeight, unit), bestE1rm: dispW(p.bestE1rm, unit), maxBodyweightReps: p.maxBwReps || undefined, date: p.bestE1rmDate ? day(p.bestE1rmDate) : null })),
    routines: routines.map((r) => ({ id: r.id, name: r.name, exercises: r.exercises.map((e) => `${e.name} ${e.sets.length}x${e.sets[0]?.reps ?? "?"}`) })),
    bodyLatest: latest, bodyUnits: "bodyweight kg, bodyfat %, lengths cm",
    favorites: favs.map((f) => f.name),
  };
}


// ---------- muscle balance ----------
/** exerciseId → muscle field, for built-ins (no query) plus the user's custom exercises. */
export const muscleLookup = cache(async (userId: string) => {
  const map = new Map<string, string>(BUILTIN_EXERCISES.map(([n, mu]) => [builtinId(n), mu]));
  const rows = await db.select({ id: exercise.id, muscle: exercise.muscle }).from(exercise).where(eq(exercise.userId, userId));
  for (const r of rows) map.set(r.id, r.muscle);
  return map;
});
export async function getMuscleBalance(userId: string, period: Period = "30d", tzIn?: string | null) {
  const from = periodStart(period, await userTz(userId, tzIn));
  const conds = [eq(workout.userId, userId)];
  if (from) conds.push(gte(workout.startedAt, from));
  const [rows, lookup] = await Promise.all([
    db.select({ startedAt: workout.startedAt, exercises: workout.exercises }).from(workout).where(and(...conds)),
    muscleLookup(userId),
  ]);
  return { period, workouts: rows.length, muscles: muscleBalance(rows, (id) => lookup.get(id)) };
}

/** Training calendar + weekly streaks in the user's tz. One query (all workouts, only start time + exercises). Optional month window (YYYY-MM) trims `days`; streaks always use full history. */
export async function trainingCalendar(userId: string, f: { from?: string; to?: string } = {}) {
  const [rows, tz] = await Promise.all([
    db.select({ startedAt: workout.startedAt, exercises: workout.exercises }).from(workout).where(eq(workout.userId, userId)),
    userTz(userId),
  ]);
  const cal = buildCalendar(rows.map((r) => ({ startedAt: r.startedAt, volume: workoutVolume(r.exercises), sets: workoutSetCount(r.exercises) })), tz);
  const days = Object.fromEntries(Object.entries(cal.days).filter(([k]) => (!f.from || k.slice(0, 7) >= f.from) && (!f.to || k.slice(0, 7) <= f.to)).sort(([a], [b]) => a.localeCompare(b)));
  return { tz, weekStartsOn: "Monday", ...cal, days };
}
