# Quality presets and dynamic resolution

Branch `feat/quality-presets`, for #17.

- **Dynamic resolution** (`resolution.ts`): five steps from 100 to 56 %. It looks at the median of 45 frames, drops when that is above 17.6 ms, and tries a sharper picture after 6 s of smooth driving, waiting twice as long each time that fails. If a drop does not help, the processor is the limit, and the resolution goes back up. `ctx.settings.dynamicResolution` or `dynres=0` turns it off; frozen frames never change.
- **Presets**: `low` draws at 70 % and `medium` at 85 % of the screen's resolution, with a smaller mirror and a street cube that is updated less often. `ultra` draws at 120 % on a 1080p screen, with a mirror of 80 %, a street cube of twice the size, and sun shadows that are finer and reach a third further.
- **Pixels instead of pixel ratio.** The old cap of 1 drew `high` at 1280x720 on a 1080p laptop whose display Windows scales to 150 %. Each preset now has a number of pixels it is made for: 1080p, and 1440p for `ultra`.
- **Scripts**: `frames.mjs` times every frame of a drive, `live.mjs` drives in real time and lists changes of resolution, `passes.mjs` counts draw calls and triangles per pass. Browser scripts keep vite's cache in `shots/`, because worktrees that share `node_modules` broke each other's runs.

## Measured

Copperyard at 200 km/h, 1920x1080, RTX 4070 laptop, 150 frames in simulated time, before the merge of races and rivals. Other jobs were running, so compare the rows rather than trusting the numbers.

| | Mean | Median | p95 | Longest |
|---|---|---|---|---|
| low | 7.53 ms | 6.9 | 10.5 | 12.3 |
| medium | 9.21 ms | 8.8 | 12.5 | 13.3 |
| high | 10.62 ms | 10.1 | 13.7 | 15.0 |
| ultra | 13.46 ms | 13.2 | 16.4 | 17.6 |

In real time, `ultra` at 1080p ran at 127 fps with a p99 of 10.8 ms, and `high` at 3840x2160 at 72 fps with a p99 of 21.8 ms.

A profile of `high` put about 5.5 ms per frame on the processor and most of the rest on waiting for the graphics card. So the card is the limit there, not the processor as we had assumed.

## Not known

- The hitch when the resolution changes. Even 4K was fast enough that it never did.

## Correction for #100

Its log calls 470 and 601 draw calls and 3.12 M triangles over budget. Those were read from a frozen still, which draws all six faces of the reflection cube; driving draws one per frame. Counted while driving with `passes.mjs`, the snow map at s = 1500 needs 170 draw calls and 0.93 M triangles, well within 450 and 1.5 M:

| Pass | Draw calls | Triangles |
|---|---|---|
| Scene and post effects | 53 | 0.39 M |
| Shadow maps | 51 | 0.25 M |
| One face of the reflection cube | 17 | 0.17 M |
| Mirror | 40 | 0.12 M |

## Seen

`low` and `ultra` in a bend in Copperyard. `low` keeps the look with less haze, rain and distant detail. Its few puffs of tyre smoke looked like discs, so puffs are now thinner at the rim; that change has not been seen yet.
