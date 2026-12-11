// Regression tests for the Dec 2026 counting/mapping audit: bodyweight sets, PR baselines, PR counts,
// period boundaries, date-only API bounds and calendar intensity.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bestSetOf, bestOf, emptyBest, fmtSet, setPRs, volumeDisplay, workoutReps, workoutSetCount, workoutVolume, workoutVolumeDisplay } from "../lib/calc";
import { prCount, prsAgainst, prTimeline } from "../lib/prs";
import { periodStart, muscleBalance } from "../lib/muscles";
import { localDateKey, parseDayBound } from "../lib/tz";
import { buildCalendar } from "../lib/calendar";
import type { WorkoutExercise, WorkoutSet } from "../lib/db/schema";

const S = (weight: number | null, reps: number, extra: Partial<WorkoutSet> = {}): WorkoutSet => ({ type: "normal", weight, reps, rpe: null, done: true, ...extra } as WorkoutSet);
const E = (exerciseId: string, name: string, sets: WorkoutSet[]): WorkoutExercise => ({ exerciseId, name, sets });
const many = (n: number, w: number | null, r: number) => Array.from({ length: n }, () => S(w, r));
// the owner's "100 Challenge": push-ups 10x10, custom bodyweight squat 10x10, crunches 20x10 (routine planned 10)
const challenge = [E("bi_push-up", "Push Up", many(10, null, 10)), E("custom-squat", "Squat (Bodyweight)", many(10, null, 10)), E("bi_crunch", "Crunch", many(20, null, 10))];

test("bodyweight session shows reps, not a misleading 0 kg; extra sets beyond the routine all count", () => {
  assert.equal(workoutVolume(challenge), 0);
  assert.equal(workoutSetCount(challenge), 40);
  assert.equal(workoutReps(challenge), 400);
  assert.deepEqual(workoutVolumeDisplay(challenge, "kg"), { value: "400", suffix: "reps", bodyweight: true });
  assert.deepEqual(volumeDisplay(1000, 50, "kg"), { value: "1,000", suffix: "kg", bodyweight: false }); // mixed keeps kg
  assert.deepEqual(volumeDisplay(0, 0, "lb"), { value: "0", suffix: "lb", bodyweight: false }); // empty workout
  assert.equal(volumeDisplay(100, 0, "lb").value, "220");
});

test("warm-ups and unticked sets never count", () => {
  const ex = [E("x", "Bench Press (Barbell)", [S(40, 10, { type: "warmup" }), S(60, 5), S(60, 5, { done: false })])];
  assert.equal(workoutSetCount(ex), 1); assert.equal(workoutReps(ex), 5); assert.equal(workoutVolume(ex), 300);
  assert.equal(bestSetOf(ex[0].sets)!.weight, 60);
});

test("best set: bodyweight picks the most reps; 0 kg reads BW", () => {
  assert.equal(bestSetOf([S(null, 8), S(null, 15), S(null, 12)])!.reps, 15);
  assert.equal(bestSetOf([S(0, 8), S(0, 11)])!.reps, 11);
  assert.equal(bestSetOf([S(null, 30), S(20, 5)])!.weight, 20); // loaded beats unloaded
  assert.equal(fmtSet(S(0, 10), "kg"), "BW × 10");
  assert.equal(fmtSet(S(null, 10), "kg"), "BW × 10");
  assert.equal(fmtSet(S(100, 5), "lb"), "220.5 lb × 5");
  assert.equal(fmtSet(null, "kg"), "—");
});

test("rep PRs compare bodyweight sets only with earlier bodyweight sets", () => {
  // earlier: weighted 100 kg x 12 and bodyweight x 10
  const prior = bestOf([S(100, 12), S(null, 10)]);
  assert.equal(prior.maxReps, 12); assert.equal(prior.maxBwReps, 10);
  assert.deepEqual(setPRs([S(null, 11)], prior), { 0: ["reps"] }); // 11 BW reps beats 10 BW reps (was hidden by 12 loaded reps)
  assert.deepEqual(setPRs([S(null, 10)], prior), {});
});

test("first loaded session after bodyweight-only history is a baseline, not a PR (and vice versa)", () => {
  const bwOnly = bestOf([S(null, 10)]);
  assert.deepEqual(setPRs([S(10, 10), S(12, 10)], bwOnly), {});
  const loadedOnly = bestOf([S(50, 8)]);
  assert.deepEqual(setPRs([S(null, 20)], loadedOnly), {});
  const d = (n: number) => new Date(Date.UTC(2026, 11, n, 10));
  const t = prTimeline([
    { id: "a", startedAt: d(1), exercises: [E("p", "Push Up", [S(null, 10)])] },
    { id: "b", startedAt: d(2), exercises: [E("p", "Push Up", [S(10, 10)])] },
    { id: "c", startedAt: d(3), exercises: [E("p", "Push Up", [S(null, 12)])] },
  ]);
  assert.deepEqual(t.events.map((e) => [e.workoutId, e.kind, e.value, e.previous]), [["c", "reps", 12, 10]]);
});

test("PR counts: distinct (exercise, kind), repeated exercise measured against its first entry", () => {
  const d = (n: number) => new Date(Date.UTC(2026, 11, n, 10));
  const a = { id: "a", startedAt: d(1), exercises: [E("b", "Bench", [S(100, 5)])] };
  // two PR sets of the same kind in one exercise = 1 weight PR (+ e1rm + volume), like the Records timeline
  const b = { id: "b", startedAt: d(2), exercises: [E("b", "Bench", [S(102.5, 5), S(105, 5)])] };
  const r = prsAgainst([a, b], b);
  assert.equal(prCount(r, b.exercises), 3);
  assert.equal(prCount(r, b.exercises), prTimeline([a, b]).events.filter((e) => e.workoutId === "b").length);
  // the same exercise added twice: second entry is not a PR unless it beats the first
  const c = { id: "c", startedAt: d(3), exercises: [E("b", "Bench", [S(110, 5)]), E("b", "Bench", [S(108, 5)])] };
  const rc = prsAgainst([a, b, c], c);
  assert.deepEqual(rc[1], {});
  assert.equal(prCount(rc, c.exercises), 3);
});

test("7D/30D ranges start at local midnight in the user's zone (Europe/Berlin)", () => {
  const now = new Date("2026-12-11T20:00:00Z"); // Fri 21:00 Berlin
  const from = periodStart("7d", "Europe/Berlin", now)!;
  assert.equal(from.toISOString(), "2026-12-04T23:00:00.000Z"); // Sat 5 Dec 00:00 Berlin
  // a workout at 05 Dec 07:00 Berlin (6 days ago, earlier time of day) is inside; the old rolling window dropped it
  assert.ok(+new Date("2026-12-05T06:00:00Z") >= +from);
  assert.ok(+new Date("2026-12-04T22:30:00Z") < +from); // 04 Dec 23:30 Berlin = 7 days ago
  assert.equal(periodStart("30d", "Europe/Berlin", now)!.toISOString(), "2026-11-11T23:00:00.000Z");
  assert.equal(periodStart("all", "Europe/Berlin", now), null);
  // owner's 11 Dec workout (19:12 UTC = 00:42 IST on the 12th, 20:12 Berlin on the 11th) lands on the 11th in Berlin
  assert.equal(localDateKey(new Date("2026-12-11T19:12:57Z"), "Europe/Berlin"), "2026-12-11");
  // measurement stored at Berlin midnight reads as that day, not the previous UTC day
  assert.equal(localDateKey(new Date("2026-08-30T22:00:00Z"), "Europe/Berlin"), "2026-08-31");
});

test("muscle map 30D counts all 20 crunch sets and the bodyweight squat", () => {
  const r = muscleBalance([{ startedAt: new Date(), exercises: challenge }], (id) => ({ "bi_push-up": "Chest", "custom-squat": "Other", bi_crunch: "Core" } as Record<string, string>)[id]);
  const by = Object.fromEntries(r.map((x) => [x.region, x.sets]));
  assert.equal(by.abs, 20); assert.equal(by.quadriceps, 10); assert.equal(by.chest, 10);
});

test("API date-only bounds are local days, upper bound inclusive", () => {
  assert.equal(parseDayBound("2026-12-11", "Europe/Berlin")!.toISOString(), "2026-12-10T23:00:00.000Z");
  assert.equal(parseDayBound("2026-12-11", "Europe/Berlin", true)!.toISOString(), "2026-12-11T22:59:59.999Z");
  assert.equal(parseDayBound("2026-12-11T10:00:00Z", "Europe/Berlin", true)!.toISOString(), "2026-12-11T10:00:00.000Z");
  assert.equal(parseDayBound("nope", "UTC"), undefined);
  assert.equal(parseDayBound(undefined, "UTC"), undefined);
});

test("calendar intensity by working sets: a 40-set bodyweight day is not the lightest", () => {
  const at = (iso: string, volume: number, sets: number) => ({ startedAt: new Date(iso), volume, sets });
  const c = buildCalendar([at("2026-12-04T06:00Z", 0, 40), at("2026-12-05T06:00Z", 900, 9), at("2026-12-06T06:00Z", 2000, 20), at("2026-12-07T06:00Z", 300, 3)], "Europe/Berlin", new Date("2026-12-08T10:00Z"));
  assert.equal(c.days["2026-12-04"].level, 3);
  assert.equal(c.days["2026-12-07"].level, 1);
  assert.equal(emptyBest().maxBwReps, 0);
});
