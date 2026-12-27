# City: the street loads without a jolt

Every 64 m a new chunk of street replaces the one left behind. All of that used to happen in one frame.

- **Planned ahead.** `planSteps` is `planChunk` cut into steps. One spare slot holds the next chunk, which is planned one step per frame before it is needed.
- **Refilled in turns.** The instance pools are refilled eight per frame. A chunk comes in behind the haze and leaves behind the player.
- **An origin shift moves the pools** and uploads nothing.
- After a restart, a jump or `stepTo` over more than 0.1 s, everything is still built at once.

## Measured

1920x1080, `high`, RTX 4070 laptop, 900 frames per run, one run per version, first 60 frames left out. "Extra" is CPU time in the frame where a chunk starts, above the median of the frames around it.

| | Ringway at 130 km/h, old | new | Copperyard, old | new |
|---|---|---|---|---|
| Extra, mean | 5.0 ms | 2.0 ms | 7.2 ms | 1.6 ms |
| Extra, worst | 13.2 ms | 4.2 ms | 11.2 ms | 3.9 ms |
| Chunk starts | 8 | 8 | 4 | 4 |
| Frame, average | 9.7 ms | 9.8 ms | 8.6 ms | 8.7 ms |
| Frame, p95 | 12.3 ms | 12.6 ms | 11.4 ms | 11.6 ms |
| Longest frame | 21.8 ms | 14.3 ms | 19.6 ms | 29.4 ms |

- The work does not come back in the 15 frames that follow.
- **Average and p95 do not change.**
- Copperyard's longest frame with the new code used 1.7 ms of CPU and was not at a chunk start. Its cause is unknown.
- The p95 of 31 ms once seen in Copperyard's tightest corner did not come back with either version, so this does not claim to fix it.
- An earlier comparison, before planning ahead was added and on a busy laptop, showed no gain: two runs of the old code differed more than old and new.
- The first three or four frames after loading take 40 to 120 ms in both versions. Not looked into.

## Checks

- Typecheck and the city tests. One compares a street planned in steps with one planned in one go.
- Ringway after 360 frames of driving at 200 km/h, next to the same moment loaded at once: the same street. Above the car (the top 380 of 900 rows) the pictures differ by 0.012 of 255 on average. All differences above 32 lie in the area of the car and its spray. The pictures were taken with the two other city branches and Graphics' weather branch merged in.
- Not run: `npm run play`, the full test suite, other quality presets.

![Left: driven there. Right: loaded at once.](images/2026-12-27-city-smooth-loading.webp)
