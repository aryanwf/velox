# Review of the collisions (PR #37)

Independent agent review: read the diff, merged main, ran typecheck, build, 88 tests and `npm run play` (14 of 14). No screenshot was viewed.

- **Sound:** contact keeps momentum and never adds energy (tested). Damage, stun and wrecks reset with the game or when a car is recycled.
- **Fixed:** the sparks were hidden until the first hit, so the start-up warm-up skipped their shader. They now stay visible with nothing to draw.
- **Unused for now:** `src/game/traffic.ts` (252 lines) is not imported. It belongs to the traffic AI PR that follows.
- **The up-arrow check:** the start of the road is now clear of cars, which removes one possible cause. The review of PR #28 found another: the gain at that speed is close to the old threshold.
