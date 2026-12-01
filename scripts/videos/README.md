# Form-video pipeline (reproducible)

All steps use `yt-dlp` (no API key) and public YouTube endpoints. Work files go to `.work/` (gitignored).

1. `npx tsx scripts/videos/dump.ts > scripts/videos/.work/state.json` — built-in exercises + current EXERCISE_VIDEOS.
2. `python3 scripts/videos/gather.py` — per exercise, 3 YouTube searches (2 Shorts-oriented, 1 long-form) → `.work/cands.json`.
3. `python3 scripts/videos/verify.py <ids...>` / imported by `pick.py` — for each video id:
   - `https://www.youtube.com/oembed?url=...` must return 200 (404 = removed/private, 401/403 = embedding disabled),
   - `https://www.youtube.com/shorts/<id>` returning 200 (not a 303 to /watch) marks a real vertical Short.
4. `python3 scripts/videos/pick.py` — scores candidates (exact name/equipment token match, trusted form channels, no contradicting equipment words), writes `.work/review.txt` for a human pass.
5. Picks reviewed by hand go into `scripts/videos/curated.json` (exerciseId → [{videoId, title, channel, vertical}]).
6. `python3 scripts/videos/build.py` — re-verifies every curated id (oEmbed + Shorts check) and regenerates `lib/data/exercise-videos.ts`.

`tests/exercise-videos.test.ts` enforces coverage: every built-in ≥3 videos and ≥2 Shorts, unless listed in `SHORTS_EXCEPTIONS` with a reason.
