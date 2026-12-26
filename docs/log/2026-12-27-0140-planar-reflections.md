# 2026-12-27 01:40: planar reflections

Branch `feat/planar-reflections`, on top of `fix/light-pool-warmup`, for #4.

## Done

- The road reflects the view ray off a real water slope and follows it as far as the mirrored object is away (read from the mirror pass's depth). That gives sharp contact points and tall streaks for distant lights without tuning either one.
- `src/render/waves.ts`: tileable slope texture whose mipmaps also keep the mean square. Waves too small to see become blur, so distant road should not sparkle.
- The blur is anisotropic (`textureGrad`, 16x): long along the streak, narrow across it.
- Thin film over about two thirds of the road, damp asphalt between with a dull, wide reflection, Fresnel, and raindrop rings within about 15 m.
- The pale round patch near the car was the analytic highlight of the point lights on the road. The road no longer draws it, because the mirror already shows the lamps.
- The mirror sees 12 % more than the camera, so waves at the edge of the screen have something to look at.

## Decision

The visible film reaches further than the standing water in `ctx.wetness`. Grip and spray still use the same map, but a thinly wet spot looks wet and counts as nearly dry.

## Measured

1920x1080, `high`, s=1134, other sessions running: stage 3 3.74 ms, stage 4 4.74 ms, stage 6 4.30 ms mean. Portrait stage 6 was 3.97 ms before and 4.06 ms after, which is within the noise.

## Compared with the reference

Matches: vertical columns of horizontal glints, curls close to the camera, detached pod rings and red smear, matte patches. Differs: near ripples are larger and smoother than in the reel, and the pavement is not reflective.

## Failed on the way

- Puddle thresholds of 0.3 to 0.7 left most of the road matte.
- A missing newline before three's `#define` broke the road shader once.

## Not tested

Shimmer in motion was not judged; only stills were viewed. `npm run play` was not run.

![Stage 6](images/2026-12-27-reflections-stage6.webp)
![Stage 4](images/2026-12-27-reflections-stage4.webp)
