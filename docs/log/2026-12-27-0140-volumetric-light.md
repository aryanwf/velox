# 2026-12-27 01:40: volumetric light

Branch `feat/volumetric-light`, on top of `feat/bloom`, for #6.

## Done

- `src/render/volumetrics.ts` replaces the round glow. Each lamp is integrated over the angle it is seen at, where four fixed Gauss points are enough. There is no random sampling, so there should be no noise or shimmer. Lamps shine down in a soft cone, signs glow all around.
- Haze is two height layers with an exact solution: one about 9 m deep that builds the cream glow at the vanishing point, and a thin mist on the road. It starts 26 m from the camera, so that nearby walls stay dark.
- Solved at half resolution and enlarged with depth weights, which keeps car and pole edges sharp.
- The mirror image gets the same treatment, so the road reflects the glow and the cones.
- The scene's own fog is now almost off at stages 5 and 6.

## Decision

`LightEmitter` does not say whether a light is a lamp or a sign. Intensity decides: above about 200 it shines down (ARCHITECTURE.md: lamp about 300, sign about 80). A field in `src/core/lights.ts` would be cleaner and needs a small core PR.

## Measured

1920x1080, `high`, one run: stage 4 3.16 ms, stage 6 4.26 ms mean, p95 5.60 ms. Haze, cones, rain and ripples together therefore cost about 1.1 ms in this scene. 222 draw calls.

## Failed on the way

The mist overflowed on rays that leave the water more than 160 m away and turned the road white. The integration length can no longer be negative.

## Compared with the reference

Matches: cream focus at the vanishing point, two rows of cones in a V, mist hiding the end of the road. Differs: too orange and too bright on walls until the grading PR; the haze is even, the reel's has patches.

## Not tested

Shimmer in motion, wipes, and signs as emitters: the placeholder city registers lamps only. `npm test` was not rerun on this branch.

![Stage 6](images/2026-12-27-volumetric-stage6.webp)
![Stage 5](images/2026-12-27-volumetric-stage5.webp)
