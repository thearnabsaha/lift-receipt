// Exercise demos (Everkinetic line drawings, CC BY-SA 4.0). Pure types + helpers; data lives in lib/data/demos.json
// (server import) and public/demos/index.json (lazily fetched by the client sheet). Built by scripts/build-demos.py.
/** `frames` is [start, end] for Everkinetic drawings, or [] for exercises with our own written steps only (src "fortis"). */
export type Demo = { src: string; title: string; frames: string[]; steps: string[]; primary: string[]; secondary: string[] };
export type DemoIndex = Record<string, Demo>;
export const DEMO_CREDIT = { name: "Everkinetic", url: "https://github.com/everkinetic/data", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/" };

/** Steps from Everkinetic often start with a primer sentence ("This is an exercise for…"); drop it, the muscles row says that. */
export function cleanSteps(steps: string[]) {
  const out = steps.map((s) => s.replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const kept = out.filter((s) => !/^this is an? .*exercise/i.test(s));
  return kept.length ? kept : out; // never filter a list down to nothing
}

/** Drawing carousel: a tap flips start <-> end; a horizontal swipe goes to the next (left) or previous (right) frame, wrapping. */
export const SWIPE_PX = 28;
export function nextFrame(i: number, n: number) { return n < 2 ? 0 : (i + 1) % n; }
export function swipeFrame(i: number, n: number, dx: number, dy = 0): number | null {
  if (n < 2 || Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return null; // not a horizontal swipe
  return dx < 0 ? (i + 1) % n : (i - 1 + n) % n; // wraps, so with two frames any swipe flips
}

let cache: Promise<DemoIndex> | null = null;
export function loadDemoIndex(): Promise<DemoIndex> {
  if (!cache) cache = fetch("/demos/index.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).catch((e) => { cache = null; throw e; });
  return cache;
}

/** Plain-English names for the Latin/anatomical muscle strings in the Everkinetic data. Test fails if a new one appears unmapped. */
export const MUSCLE_PLAIN: Record<string, string> = {
  "Abdominals": "Abs", "Back": "Back", "Biceps brachii": "Biceps", "Core": "Core", "Deltoid": "Shoulders",
  "Deltoideus (clavicula)": "Front delts", "Erector spinae": "Lower back", "Forearm": "Forearms", "Gastrocnemius": "Calves",
  "Glutaeus maximus": "Glutes", "Hip abductors": "Outer hips", "Ischiocrural muscles": "Hamstrings", "Latissimus dorsi": "Lats",
  "Obliques": "Obliques", "Pectoralis major": "Chest", "Quadriceps": "Quads", "Soleus": "Calves (soleus)", "Trapezius": "Traps",
  "Triceps brachii": "Triceps", "Upper back": "Upper back",
};
export function plainMuscle(m: string) {
  return MUSCLE_PLAIN[m] ?? m.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}
/** Map + de-duplicate (two Latin names can share a plain one). */
export const plainMuscles = (ms: string[]) => [...new Set(ms.map(plainMuscle))];
