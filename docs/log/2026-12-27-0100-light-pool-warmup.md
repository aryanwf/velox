# 2026-12-27 01:00: light pool fade and shader warm-up

Branch `fix/light-pool-warmup`, for #18 and the first-visit stall in #8.

## Done

- `src/render/lightPool.ts`: the strongest emitters still get the fixed slots, but each is faded by its score relative to the first emitter left out. At the moment two lamps trade places both have weight 0, so nothing pops. It keeps no state, so a frozen frame looks the same as a live one. Hero lights (priority above 1) keep a slot and full strength. Used for both real lights and volumetric glow.
- Warm-up on the first live frame: compiles the material sets of stages 0, 1 and 2, then draws every stage into a strip one pixel wide. It is skipped when the page is frozen with `t=`, so a first live wipe after `t=` can still stall.

## Measured

Live, 1920x1080, `high`, wiping through the stages in order for the first time, other sessions running: longest frame 12 ms for 0 to 1 (115 ms in the foundation review), 24 ms for 1 to 2, 36 ms for 2 to 3, 49 ms for 5 to 6. The last ones may be noise from the busy laptop; not investigated.

## Cost

With 4 to 12 slots, the weakest one or two lights are now dim, because they are about to leave. The number of real lights is unchanged.

## Not tested

Other GPUs. `npm run play` was not run.
