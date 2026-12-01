import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeExerciseInput, sameName } from "../lib/exercise-input";

test("custom exercise input is trimmed, mapped and capped", () => {
  const r = normalizeExerciseInput({ name: "  Landmine   Press ", muscle: "shoulders", equipment: "barbell", instructions: "  slow  " });
  assert.deepEqual(r, { ok: true, data: { name: "Landmine Press", muscle: "Shoulders", equipment: "Barbell", instructions: "slow" } });
  const u = normalizeExerciseInput({ name: "X", muscle: "Lats", equipment: "Rope" });
  assert.equal(u.ok && u.data.muscle, "Other"); assert.equal(u.ok && u.data.equipment, "Other"); assert.equal(u.ok && u.data.instructions, null);
  assert.deepEqual(normalizeExerciseInput({ name: "   ", muscle: "Chest", equipment: "Other" }), { ok: false, error: "Give the exercise a name" });
  assert.equal(normalizeExerciseInput({ name: "a".repeat(81), muscle: "Chest", equipment: "Other" }).ok, false);
  assert.equal(normalizeExerciseInput({ name: "a", muscle: "Chest", equipment: "Other", instructions: "x".repeat(1001) }).ok, false);
  assert.ok(sameName(" Bench  press", "bench press"));
});
