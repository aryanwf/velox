# Review of the racing UI contract (PR #61)

Independent agent review. Merged main, then typecheck, build, 146 tests and `npm run play` pass. No screenshot: nothing on screen changes.

**Fits the other contracts:** `TrackShape` uses the plan axes of `Track.sample`, tyres come in the order of `VehicleSpec.wheels`, and map markers are `track.wrap(s) / track.length`. Upgrades and tuning are plain ids and numbers, so Gameplay decides what each one changes in the physics.

**Decided:** assists, camera view and vibration live in `src/core/preferences.ts` as defined here. The physics branch has its own draft (`automatic`, `rumble`), which should give way to `gearbox` and `vibration`.

**Note:** saved key bindings are reset once. Boost moves to D-pad up and the handbrake to the lower face button.
