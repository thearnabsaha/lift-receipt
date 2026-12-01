import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { BUILTIN_EXERCISES, builtinId } from "../lib/data/exercises";
import { EXERCISE_VIDEOS } from "../lib/data/exercise-videos";
import demos from "../lib/data/demos.json";
import { cleanSteps, nextFrame, swipeFrame, SWIPE_PX, type DemoIndex } from "../lib/demos";

const D = demos as DemoIndex;

test("every built-in exercise has a How-to entry with steps and muscles", () => {
  const missing = BUILTIN_EXERCISES.map(([n]) => n).filter((n) => !D[builtinId(n)]);
  assert.deepEqual(missing, []);
  for (const [n] of BUILTIN_EXERCISES) {
    const d = D[builtinId(n)];
    const steps = cleanSteps(d.steps);
    assert.ok(steps.length >= 2, `${n}: needs >= 2 steps, has ${steps.length}`);
    assert.ok(d.primary.length >= 1, `${n}: no primary muscle`);
    for (const s of steps) assert.doesNotMatch(s, /<|&nbsp;|&\w+;|^Name:/, `${n}: unclean step "${s}"`);
  }
});

test("every How-to shows something visual: a 2-frame drawing (files exist) or a form video", () => {
  for (const [n] of BUILTIN_EXERCISES) {
    const id = builtinId(n), d = D[id];
    if (d.frames.length) {
      assert.equal(d.frames.length, 2, `${n}: drawing must have start + end frames`);
      assert.notEqual(d.frames[0], d.frames[1], `${n}: start and end are the same file`);
      for (const f of d.frames) {
        const p = `public${f}`;
        assert.ok(existsSync(p) && statSync(p).size > 1000, `${n}: missing/empty ${p}`);
      }
    } else {
      assert.equal(d.src, "fortis", `${n}: no drawing but not an authored entry`);
      assert.ok((EXERCISE_VIDEOS[id] ?? []).length >= 1, `${n}: no drawing and no form video`);
    }
  }
});

test("client index (public/demos/index.json) matches the server data", () => {
  assert.deepEqual(JSON.parse(readFileSync("public/demos/index.json", "utf8")), D);
});

test("frame flip: tap and swipe", () => {
  assert.equal(nextFrame(0, 2), 1); assert.equal(nextFrame(1, 2), 0); assert.equal(nextFrame(0, 1), 0); assert.equal(nextFrame(0, 0), 0);
  assert.equal(swipeFrame(0, 2, -SWIPE_PX - 5), 1); // swipe left -> end
  assert.equal(swipeFrame(1, 2, -60), 0);           // wraps: any swipe flips two frames
  assert.equal(swipeFrame(1, 2, 60), 0); assert.equal(swipeFrame(0, 2, 60), 1);
  assert.equal(swipeFrame(0, 2, 10), null);         // too short = a tap
  assert.equal(swipeFrame(0, 2, 40, 90), null);     // mostly vertical = a scroll
  assert.equal(swipeFrame(0, 1, -80), null);
});

test("cleanSteps never empties a list and strips markup", () => {
  assert.deepEqual(cleanSteps(["This is an exercise for legs."]), ["This is an exercise for legs."]);
  assert.deepEqual(cleanSteps(["&nbsp;", "<h3>Tip</h3>", "Stand  tall."]), ["Tip", "Stand tall."]);
});
