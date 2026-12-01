// Body measurements: kinds, units, parsing and validation. Pure, shared by UI, server actions, MCP and tests.
import { localDateKey, zonedMidnight } from "./tz";

export const MEASUREMENT_KINDS = ["bodyweight", "bodyfat", "neck", "shoulders", "chest", "waist", "hips", "left_arm", "right_arm", "left_forearm", "right_forearm", "left_thigh", "right_thigh", "calves"] as const;
export type MeasurementKind = (typeof MEASUREMENT_KINDS)[number];
export type MassUnit = "kg" | "lb";
export type LengthUnit = "cm" | "in";
export type Dim = "mass" | "percent" | "length";

export const CM_PER_IN = 2.54;
const KG_PER_LB = 0.45359237;

const LABELS: Record<MeasurementKind, string> = {
  bodyweight: "Bodyweight", bodyfat: "Body fat", neck: "Neck", shoulders: "Shoulders", chest: "Chest", waist: "Waist", hips: "Hips",
  left_arm: "Left arm", right_arm: "Right arm", left_forearm: "Left forearm", right_forearm: "Right forearm", left_thigh: "Left thigh", right_thigh: "Right thigh", calves: "Calves",
};
/** Plausible ranges in storage units (kg, %, cm): catches typos like 7000 or a lb value in a kg field. */
const RANGE: Record<Dim, [number, number]> = { mass: [20, 400], percent: [2, 75], length: [10, 250] };

export const isKind = (k: unknown): k is MeasurementKind => typeof k === "string" && (MEASUREMENT_KINDS as readonly string[]).includes(k);
export const kindLabel = (k: string) => (isKind(k) ? LABELS[k] : k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()));
export const dimOf = (k: string): Dim => (k === "bodyweight" ? "mass" : k === "bodyfat" ? "percent" : "length");
export const unitLabel = (k: string, mass: MassUnit, length: LengthUnit) => ({ mass, percent: "%", length }[dimOf(k)]);

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Stored value (kg / % / cm) → the user's display unit. */
export function toShown(k: string, v: number, mass: MassUnit, length: LengthUnit) {
  const d = dimOf(k);
  if (d === "mass" && mass === "lb") return v / KG_PER_LB;
  if (d === "length" && length === "in") return v / CM_PER_IN;
  return v;
}
/** Display unit → stored value (kg / % / cm), rounded to 0.01 so round trips are stable. */
export function toStored(k: string, v: number, mass: MassUnit, length: LengthUnit) {
  const d = dimOf(k);
  if (d === "mass" && mass === "lb") return r2(v * KG_PER_LB);
  if (d === "length" && length === "in") return r2(v * CM_PER_IN);
  return r2(v);
}
export const fmtShown = (k: string, v: number, mass: MassUnit, length: LengthUnit) => {
  const n = Math.round(toShown(k, v, mass, length) * 10) / 10;
  return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
};

/** Parse a phone-keyboard decimal: "72,5", " 72.5 ", "1.234,5" are fine; "", "abc", "1.2.3", "-5" are not. */
export function parseDecimal(raw: string): number | null {
  let t = raw.trim().replace(/\s/g, "");
  if (!t) return null;
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(",", ".");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Validate a stored-unit value for a kind. Returns an error message for the user, or null when fine. */
export function validateStored(k: string, stored: number | null, mass: MassUnit = "kg", length: LengthUnit = "cm"): string | null {
  if (!isKind(k)) return "Pick what you're measuring";
  if (stored == null || !Number.isFinite(stored)) return "Enter a number";
  if (stored <= 0) return "Must be more than 0";
  const [lo, hi] = RANGE[dimOf(k)];
  if (stored < lo || stored > hi) {
    const u = unitLabel(k, mass, length);
    const f = (x: number) => Math.round(toShown(k, x, mass, length));
    return `${kindLabel(k)} should be between ${f(lo)} and ${f(hi)} ${u}`;
  }
  return null;
}

export const NOTE_MAX = 280;

/** "YYYY-MM-DD" in tz → instant to store. Today keeps the current time (so several entries order naturally); other days use local noon. */
export function dateKeyToInstant(key: string, tz: string, now = new Date()): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (key === localDateKey(now, tz)) return now;
  const t = new Date(+zonedMidnight(y, mo, d, tz) + 12 * 3600e3);
  if (localDateKey(t, tz) !== key) return null; // e.g. Feb 30
  return t;
}
/** Is the date in the future (beyond today in tz)? */
export const isFutureKey = (key: string, tz: string, now = new Date()) => key > localDateKey(now, tz);

export type MRow = { id: string; kind: string; value: number; date: string; note?: string | null };
/** Oldest → newest series for one kind in display units, one point per local day (latest entry wins). */
export function seriesFor(rows: MRow[], k: string, tz: string, mass: MassUnit, length: LengthUnit) {
  const byDay = new Map<string, { t: number; v: number }>();
  for (const r of rows) {
    if (r.kind !== k) continue;
    const t = +new Date(r.date); const day = localDateKey(new Date(t), tz);
    const cur = byDay.get(day);
    if (!cur || t > cur.t) byDay.set(day, { t, v: r.value });
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, x]) => ({ date, value: Math.round(toShown(k, x.v, mass, length) * 10) / 10 }));
}
/** Change from the first to the last point of a series (display units), null if < 2 points. */
export function seriesDelta(s: { value: number }[]) { return s.length < 2 ? null : Math.round((s[s.length - 1].value - s[0].value) * 10) / 10; }

/* ---------- offline queue (pure parts) ---------- */
export type MData = { kind: string; value: number; date: string; note: string | null };
export type MOp = { op: "create"; id: string; data: MData } | { op: "update"; id: string; data: MData } | { op: "delete"; id: string };
/** Add an op to the queue, collapsing per id: create+update = create(new data); create+delete = nothing; update+update = last. */
export function mergeOp(q: MOp[], op: MOp): MOp[] {
  const prev = q.find((x) => x.id === op.id);
  const rest = q.filter((x) => x.id !== op.id);
  if (!prev) return [...q, op];
  if (prev.op === "create") return op.op === "delete" ? rest : [...rest, { op: "create", id: op.id, data: op.data }];
  return [...rest, op];
}
/** Server rows + pending local ops = what the user should see (newest first). */
export function applyOps(rows: MRow[], ops: MOp[]): (MRow & { pending?: boolean })[] {
  let out: (MRow & { pending?: boolean })[] = [...rows];
  for (const o of ops) {
    if (o.op === "delete") out = out.filter((r) => r.id !== o.id);
    else {
      const r = { id: o.id, ...o.data, pending: true };
      const i = out.findIndex((x) => x.id === o.id);
      if (i >= 0) out[i] = r; else if (o.op === "create") out.push(r);
    }
  }
  return out.sort((a, b) => +new Date(b.date) - +new Date(a.date));
}
