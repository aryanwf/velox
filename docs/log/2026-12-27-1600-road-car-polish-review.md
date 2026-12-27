# Review of the second pass on the #07 (PR #107)

Independent agent review. The fix for the left wheels and the maths for slope and banking are right. Merged main; typecheck and `npm run play` pass, 228 tests pass together with #110. The garage opens and closes during a drive without errors, and the car holds still meanwhile.

**Triangles.** The city was reported at 2.04 M triangles and 325 draw calls. Most of the rise is in how it was measured: a frozen still draws all six faces of the reflection cube at once, live driving one per frame.

| City, `high`, t = 12 s | Draw calls | Triangles |
|---|---|---|
| Frozen still | 311 | 1.79 M |
| Driving | 191 | 1.13 M |

So driving is within the budget of 1.5 M. Use `__game.bench()` before reading the counters.

**Open:** 13.5 ms mean and 18.5 ms p95 per frame in this run, on a busy laptop. The car is not drawn in stage 0, which only development builds can show.
