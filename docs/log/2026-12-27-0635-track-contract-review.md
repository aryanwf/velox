# Review of the track contract (PR #63)

Independent agent review. Merged main (docs conflict: districts and tracks are separate sections, both kept). Typecheck, build, 146 tests and `npm run play` pass. No screenshot: the game does not use the tracks yet. Checked by hand: the signs of the three terms for driving on a bend agree with our axes and with `yaw` + left.

**Good enough to build on:** `s` and `x` stay, curvature, progress, corners, checkpoints, grid and free depth.

**Missing, and needed next as a small PR of its own:** climb and banking, surface kinds with snow and ice, the map a track belongs to, run-off beside the road. The author has these in progress on `feat/track-elevation`.

**Decided, because three branches define the same things differently**
- `SurfaceKind` in `src/core/track.ts` is the only list of surfaces.
- The track says what a wheel stands on and how wet it is. Friction, drag and tyre compounds live in Gameplay's table only, so `grip` should leave `SurfaceSample`.
- The physics asks `Track.surface`, once per wheel, instead of its own `Street`.
- Maps unload: `WorldModule` needs `dispose()`, which also removes its light emitters.
