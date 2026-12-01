import { test } from "node:test";
import assert from "node:assert/strict";
import demos from "../lib/data/demos.json" with { type: "json" };
import { MUSCLE_PLAIN, plainMuscle, plainMuscles } from "../lib/demos";

test("every Everkinetic muscle string has a plain-English name", () => {
  const all = new Set<string>();
  const authored = new Set<string>();
  for (const d of Object.values(demos as Record<string, { src: string; primary: string[]; secondary: string[] }>)) [...d.primary, ...d.secondary].forEach((m) => (d.src === "fortis" ? authored : all).add(m));
  const missing = [...all].filter((m) => !(m in MUSCLE_PLAIN));
  assert.deepEqual(missing, []);
  // our own written entries already use plain names: either one the mapping produces, or a small extra set
  const plain = new Set([...Object.values(MUSCLE_PLAIN), "Full body", "Hip flexors", "Inner thighs", "Rear delts", "Cardio"]);
  assert.deepEqual([...authored].filter((m) => !plain.has(m)), []);
});
test("mapping + fallback", () => {
  assert.equal(plainMuscle("Pectoralis major"), "Chest");
  assert.equal(plainMuscle("Latissimus dorsi"), "Lats");
  assert.equal(plainMuscle("teres major"), "Teres Major");
  assert.deepEqual(plainMuscles(["Deltoid", "Deltoid"]), ["Shoulders"]);
});
