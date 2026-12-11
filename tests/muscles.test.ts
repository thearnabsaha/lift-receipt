import { test } from "node:test";
import assert from "node:assert/strict";
import { regionsFor, muscleBalance, level } from "../lib/muscles";
test("mapping", () => {
  assert.deepEqual(regionsFor("Leg Extension", "Quads").primary, ["quadriceps"]);
  assert.deepEqual(regionsFor("Shrug (Barbell)", "Back").primary, ["trapezius"]);
  assert.deepEqual(regionsFor("Bench Press (Barbell)", "Chest").secondary, ["triceps", "deltoids"]);
  assert.deepEqual(regionsFor("Mystery", undefined).primary, ["quadriceps", "gluteal", "deltoids"]); // unknown name: full-body fallback
});
test("balance excludes warmups, halves secondaries", () => {
  const s = (type: "warmup" | "normal") => ({ type, weight: 50, reps: 10, done: true });
  const r = muscleBalance([{ startedAt: new Date(), exercises: [{ exerciseId: "x", name: "Bench Press (Barbell)", sets: [s("warmup"), s("normal"), s("normal")] }] }], () => "Chest");
  const by = Object.fromEntries(r.map((x) => [x.region, x]));
  assert.equal(by.chest.sets, 2); assert.equal(by.chest.volume, 1000); assert.equal(by.triceps.sets, 1); assert.equal(by.calves.sets, 0);
  assert.equal(level(1, 4), 1); assert.equal(level(4, 4), 4); assert.equal(level(0, 4), 0);
});

// Coverage: every built-in exercise must shade at least one muscle the body map renders, using only known region keys.
import { BUILTIN_EXERCISES } from "../lib/data/exercises";
import { REGIONS } from "../lib/muscles";
test("every built-in exercise maps to >=1 renderable muscle and only known region keys", () => {
  const known = new Set<string>(REGIONS);
  assert.equal(BUILTIN_EXERCISES.length, 171);
  const zero: string[] = [], unknown: string[] = [];
  for (const [name, muscle] of BUILTIN_EXERCISES) {
    const { primary, secondary } = regionsFor(name, muscle);
    if (!primary.length) zero.push(`${name} (${muscle})`);
    for (const r of [...primary, ...secondary]) if (!known.has(r)) unknown.push(`${name}: ${r}`);
  }
  assert.deepEqual(zero, [], "built-ins mapping to no muscle");
  assert.deepEqual(unknown, [], "unknown muscle keys");
});
test("custom / imported exercises saved as Other are inferred from the name", () => {
  // owner's custom "Squat (Bodyweight)": quads primary, glutes + adductors secondary (same as Air Squat)
  assert.deepEqual(regionsFor("Squat (Bodyweight)", "Other"), regionsFor("Air Squat", "Quads"));
  assert.deepEqual(regionsFor("Squat (Bodyweight)", "Other").primary, ["quadriceps"]);
  assert.deepEqual(regionsFor("Squat (Bodyweight)", undefined).primary, ["quadriceps"]);
  assert.deepEqual(regionsFor("Captain's Chair Leg Raise", "Other").primary, ["abs"]);
  assert.deepEqual(regionsFor("Smith Machine Shoulder Press", "Other").primary, ["deltoids"]);
  assert.deepEqual(regionsFor("Wrist Curl (Machine)", "Other").primary, ["forearm"]);
  assert.deepEqual(regionsFor("Chest Press (Machine)", "Other").primary, ["chest"]);
  // a real muscle field is never overridden by the fallback patterns
  assert.deepEqual(regionsFor("Squat (Barbell)", "Quads").primary, ["quadriceps"]);
  // unknown names still count somewhere, and never produce an unknown key
  const known = new Set<string>(REGIONS);
  for (const n of ["Mystery move", "", "Zzz"]) for (const mu of ["Other", "Cardio", undefined, "Weird"]) {
    const { primary, secondary } = regionsFor(n, mu);
    assert.ok(primary.length >= 1, `${n}/${mu}`);
    for (const r of [...primary, ...secondary]) assert.ok(known.has(r));
  }
});
