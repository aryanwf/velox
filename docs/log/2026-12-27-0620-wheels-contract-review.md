# Review of the wheels contract (PR #62)

Independent agent review. Merged main, then typecheck, build, 135 tests, one stage 6 still and `npm run play`: all pass, no console errors. The hovercar still drives; its blue glow is now off, because the default underglow is black.

**Changed in review:** `WheelState` gained `load` (0 in the air), which `PodState` had. Without it a wheel in the air would still smoke, spray and leave marks. The comment on `pods` now says that the #07 differs.

**Decided:** `WheelState` in `src/core/types.ts` is the only wheel type. The physics branch has its own draft with `angle`, `speed` and `slide`; it should use `spin` and `slip`.

**Open:** the `tyres` slot in `VehicleConfig` is only a look. The compound that decides grip belongs to the upgrades, and one choice should set both.
