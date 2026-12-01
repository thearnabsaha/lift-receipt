import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOps, dateKeyToInstant, fmtShown, isFutureKey, mergeOp, parseDecimal, seriesDelta, seriesFor, toShown, toStored, unitLabel, validateStored, type MOp } from "../lib/measure";
import { localDateKey } from "../lib/tz";

test("parseDecimal: phone keyboards (comma) and junk", () => {
  assert.equal(parseDecimal("72,5"), 72.5);
  assert.equal(parseDecimal(" 72.5 "), 72.5);
  assert.equal(parseDecimal("80"), 80);
  assert.equal(parseDecimal("80."), 80);
  assert.equal(parseDecimal(".5"), 0.5);
  assert.equal(parseDecimal("1.234,5"), 1234.5);
  for (const bad of ["", "  ", "abc", "1.2.3", "-5", "1e3", "Infinity", "12a"]) assert.equal(parseDecimal(bad), null, bad);
});

test("unit conversion round trips", () => {
  assert.equal(toStored("bodyweight", 176.4, "lb", "cm"), 80.01);
  assert.equal(fmtShown("bodyweight", 80, "lb", "cm"), "176.4");
  assert.equal(toStored("waist", 32, "kg", "in"), 81.28);
  assert.equal(Math.round(toShown("waist", 81.28, "kg", "in") * 100) / 100, 32);
  assert.equal(toStored("bodyfat", 18.5, "lb", "in"), 18.5); // % never converts
  assert.equal(unitLabel("bodyfat", "lb", "in"), "%");
  assert.equal(unitLabel("chest", "lb", "in"), "in");
  assert.equal(unitLabel("bodyweight", "lb", "in"), "lb");
});

test("validateStored ranges and kinds", () => {
  assert.equal(validateStored("bodyweight", 80), null);
  assert.equal(validateStored("waist", 82), null);
  assert.equal(validateStored("bodyfat", 15), null);
  assert.match(validateStored("bodyweight", 0)!, /more than 0/);
  assert.match(validateStored("bodyweight", -3)!, /more than 0/);
  assert.match(validateStored("bodyweight", 7000)!, /between 20 and 400 kg/);
  assert.match(validateStored("bodyweight", 7000, "lb")!, /between 44 and 882 lb/);
  assert.match(validateStored("bodyfat", 90)!, /between/);
  assert.match(validateStored("waist", 1)!, /between 10 and 250 cm/);
  assert.match(validateStored("nope", 10)!, /Pick/);
  assert.match(validateStored("waist", null)!, /Enter/);
  assert.match(validateStored("waist", NaN)!, /Enter/);
});

test("dateKeyToInstant follows the time zone", () => {
  const now = new Date("2026-12-01T20:00:00Z"); // 01:30 on Dec 2 in Kolkata, 21:00 Dec 1 in Berlin
  assert.equal(+dateKeyToInstant("2026-12-02", "Asia/Kolkata", now)!, +now); // today keeps the time
  const past = dateKeyToInstant("2026-11-20", "Europe/Berlin", now)!;
  assert.equal(localDateKey(past, "Europe/Berlin"), "2026-11-20");
  assert.equal(past.toISOString(), "2026-11-20T11:00:00.000Z"); // local noon
  assert.equal(dateKeyToInstant("2026-02-30", "UTC", now), null);
  assert.equal(dateKeyToInstant("garbage", "UTC", now), null);
  assert.equal(isFutureKey("2026-12-02", "Europe/Berlin", now), true);
  assert.equal(isFutureKey("2026-12-02", "Asia/Kolkata", now), false);
});

test("seriesFor: per-day latest, oldest first, display units", () => {
  const rows = [
    { id: "a", kind: "bodyweight", value: 80, date: "2026-11-01T08:00:00Z" },
    { id: "b", kind: "bodyweight", value: 81, date: "2026-11-01T20:00:00Z" },
    { id: "c", kind: "bodyweight", value: 79, date: "2026-11-05T08:00:00Z" },
    { id: "d", kind: "waist", value: 80, date: "2026-11-05T08:00:00Z" },
  ];
  const s = seriesFor(rows, "bodyweight", "UTC", "kg", "cm");
  assert.deepEqual(s, [{ date: "2026-11-01", value: 81 }, { date: "2026-11-05", value: 79 }]);
  assert.equal(seriesDelta(s), -2);
  assert.equal(seriesDelta(s.slice(0, 1)), null);
  assert.deepEqual(seriesFor(rows, "waist", "UTC", "kg", "in"), [{ date: "2026-11-05", value: 31.5 }]);
});

test("offline op queue collapses per id and overlays server rows", () => {
  const d = (v: number) => ({ kind: "waist", value: v, date: "2026-11-05T08:00:00Z", note: null });
  let q: MOp[] = [];
  q = mergeOp(q, { op: "create", id: "n1", data: d(80) });
  q = mergeOp(q, { op: "update", id: "n1", data: d(81) });
  assert.deepEqual(q, [{ op: "create", id: "n1", data: d(81) }]);
  q = mergeOp(q, { op: "delete", id: "n1" });
  assert.deepEqual(q, []);
  q = mergeOp(q, { op: "update", id: "s1", data: d(70) });
  q = mergeOp(q, { op: "delete", id: "s2" });
  q = mergeOp(q, { op: "create", id: "n2", data: { ...d(90), date: "2026-11-06T08:00:00Z" } });
  const server = [{ id: "s1", ...d(60) }, { id: "s2", ...d(61) }];
  const v = applyOps(server, q);
  assert.deepEqual(v.map((r) => [r.id, r.value, !!r.pending]), [["n2", 90, true], ["s1", 70, true]]);
  // an update for a row the server no longer has is ignored
  assert.equal(applyOps([], [{ op: "update", id: "x", data: d(1) }]).length, 0);
});
