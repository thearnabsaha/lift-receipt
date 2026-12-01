import { EXERCISE_VIDEOS } from "../../lib/data/exercise-videos";
import { BUILTIN_EXERCISES, builtinId } from "../../lib/data/exercises";
console.log(JSON.stringify({ ex: BUILTIN_EXERCISES.map(([n, m, e]) => ({ id: builtinId(n), n, m, e })), v: EXERCISE_VIDEOS }));
