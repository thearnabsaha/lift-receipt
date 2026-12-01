import { test } from "node:test";
import assert from "node:assert/strict";
import { EXERCISE_VIDEOS } from "../lib/data/exercise-videos";
import { BUILTIN_EXERCISES, builtinId } from "../lib/data/exercises";

test("exercise video data integrity", () => {
  const ids = new Set(BUILTIN_EXERCISES.map(([n]) => builtinId(n)));
  const seen = new Map<string, string>();
  for (const [k, vs] of Object.entries(EXERCISE_VIDEOS)) {
    assert.ok(ids.has(k), `unknown exercise ${k}`);
    assert.ok(vs.length >= 1 && vs.length <= 5, `${k} count`);
    assert.ok(vs.filter((v) => v.vertical).length <= 3, `${k} at most 3 Shorts`);
    for (const v of vs) {
      assert.match(v.videoId, /^[A-Za-z0-9_-]{11}$/, `${k} id`);
      assert.ok(v.title.trim() && v.channel.trim(), `${k} meta`);
      assert.ok(!seen.has(v.videoId), `${v.videoId} duplicated in ${k} and ${seen.get(v.videoId)}`);
      seen.set(v.videoId, k);
    }
  }
});

test("every built-in exercise has at least one form video", () => {
  const missing = BUILTIN_EXERCISES.map(([n]) => builtinId(n)).filter((id) => !(EXERCISE_VIDEOS[id]?.length >= 1));
  assert.deepEqual(missing, [], `exercises without videos: ${missing.join(", ")}`);
});

// Exercises where fewer than 2 real Shorts exist on YouTube for the exact movement. Each needs a reason. Currently none.
const SHORTS_EXCEPTIONS: Record<string, string> = {};

test("coverage: every built-in has >=3 videos, >=2 Shorts and a long-form tutorial", () => {
  const bad: string[] = [];
  for (const [n] of BUILTIN_EXERCISES) {
    const id = builtinId(n);
    const vs = EXERCISE_VIDEOS[id] ?? [];
    const shorts = vs.filter((v) => v.vertical).length;
    if (vs.length < 3) bad.push(`${id}: ${vs.length} videos`);
    if (shorts < 2 && !SHORTS_EXCEPTIONS[id]) bad.push(`${id}: ${shorts} Shorts`);
    if (vs.length - shorts < 1) bad.push(`${id}: no long-form video`);
  }
  assert.deepEqual(bad, []);
  for (const [id, why] of Object.entries(SHORTS_EXCEPTIONS)) assert.ok(why.trim().length > 10, `${id} exception needs a reason`);
});

test("Shorts are listed before long-form videos", () => {
  for (const [k, vs] of Object.entries(EXERCISE_VIDEOS)) {
    const firstLong = vs.findIndex((v) => !v.vertical);
    if (firstLong >= 0) assert.ok(vs.slice(firstLong).every((v) => !v.vertical), `${k} order`);
  }
});

test("custom exercises get a YouTube search link (no API key)", async () => {
  const { searchUrl } = await import("../components/form-videos");
  const u = new URL(searchUrl(" Zercher Squat "));
  assert.equal(u.origin + u.pathname, "https://www.youtube.com/results");
  assert.equal(u.searchParams.get("search_query"), "Zercher Squat exercise form shorts");
});
