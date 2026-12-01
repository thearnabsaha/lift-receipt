// Custom exercise form validation (pure; shared by the UI, server actions and tests).
import { EQUIPMENT, MUSCLES } from "./data/exercises";

export const EX_NAME_MAX = 80;
export const EX_NOTES_MAX = 1000;
export type ExerciseInput = { name: string; muscle: string; equipment: string; instructions?: string | null };

const pick = (list: readonly string[], v: string) => list.find((x) => x.toLowerCase() === v.trim().toLowerCase()) ?? "Other";

/** Trim/collapse the name, map muscle + equipment onto the known lists (unknown → Other), cap the notes. */
export function normalizeExerciseInput(d: ExerciseInput): { ok: true; data: Required<ExerciseInput> } | { ok: false; error: string } {
  const name = (d.name ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "Give the exercise a name" };
  if (name.length > EX_NAME_MAX) return { ok: false, error: `Name is too long (max ${EX_NAME_MAX} characters)` };
  const instructions = (d.instructions ?? "").trim();
  if (instructions.length > EX_NOTES_MAX) return { ok: false, error: `Notes are too long (max ${EX_NOTES_MAX} characters)` };
  return { ok: true, data: { name, muscle: pick(MUSCLES, d.muscle ?? ""), equipment: pick(EQUIPMENT, d.equipment ?? ""), instructions: instructions || null as unknown as string } };
}
export const sameName = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
