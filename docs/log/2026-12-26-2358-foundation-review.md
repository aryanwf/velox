# 2026-12-26 23:58: independent review of PR #1

Done by an agent that did not write the code, in its own worktree with a clean `npm ci`. The final checks and the verdict are in the PR comments.

## Fixed in the PR

| Problem | How it was found | Fix |
|---|---|---|
| The street was missing after `stepTo` to an earlier time, and incomplete images were possible after a jump forward | Compared a frozen frame with a fresh start at the same time | All stale chunks are refilled at once; `npm run play` now makes this comparison |
| A side-swipe could throw the player back by up to 5.9 m in one step | Scripted hits, and 4 runs of 180 s with random steering | The shallower overlap decides between a rear-end hit and a side-swipe; 9 new tests cover hits and near misses |
| No way to add team shader code to a standard surface, which windows with content and decals need | Reading | `SurfaceExtension`, an optional third argument of `ctx.surfaces.standard` |
| `BatchedMesh` was drawn in the wrong place | Reading | The bend now applies the batching matrix; checked against a plain mesh |
| The ripple pattern was not periodic over 1024 m, against our own rule | Reading; not visible at speed | The noise repeats every 1024 cells |
| Traffic colour buffers could appear late and recompile a material | Reading | Allocated at start-up |
| The first page load in the scripts gave up after 30 s | Timeouts while other sessions kept the laptop busy | 90 s, reported as a normal error |

`docs/ARCHITECTURE.md` gained the traps found on the way: `material.clone()` loses the bend (checked), shadows, geometry below the road, the small light pool, `propDensity` and random numbers, lifetimes, and test folders.

## Measurements

RTX 4070 laptop, 1920x1080, seed 1, `high` unless noted. Other sessions were using the CPU, so times vary: stage 6 measured 4.0 to 7.9 ms mean in different runs of the same scene.

| | Result |
|---|---|
| Stage 6, quietest run | mean 4.04 ms, p95 5.40 ms, 213 draws, 64 k triangles |
| Wipe 6 over 5 | mean 6.3 to 9.2 ms, p95 9.2 to 14.7 ms, 426 draws |
| Presets at stage 6, one session | low 5.89, high 5.38, ultra 5.84 ms: no useful difference yet |
| Time in `stepTo` without waiting for the GPU, median | low 2.7, high 3.2, ultra 4.7 ms |
| 5 min live at stage 6, before the fixes | 155 to 165 fps; heap after collection 6.1 to 6.7 MB; 19 textures and 21 programs throughout |
| Frames over 20 ms in those 5 min | 0, 14, 3, 2, 2 per minute; the worst, 115 ms, fell while this review was running other commands |
| 1 hour in fast-forward, 198.6 km | picture correct, no errors, no crashes |
| First switch 0 to 1, 1 to 2, 3 to 4 | longest frame 115, 37, 36 ms, with new shader programs each time; 12 to 13 ms on later visits |
| Restart after 20 s in the menu, all chunks refilled | longest frame 12.4 ms |

## Not fixed, tracked in issues

- Lamps switch on and off abruptly when they enter or leave the light pool.
- First-time shader hitches (#8), equal cost of the presets (#17), and no traffic ahead after a long stop (#12).

## Not checked

Other GPUs and browsers, a real 10-minute live drive, gamepad, window resizing, and context loss.
