# UI contract for the wheeled racer

The user wants a car with wheels and a circuit racer with the completeness of Forza Motorsport 6. This adds what the UI needs to `src/core/ui.ts` and `src/core/preferences.ts`. Nothing changes on screen.

| New | For |
|---|---|
| `events`, `tracks`, `difficulties`, `enter()`, `bonus()`, `session.grid`, `launch()` | screens before a race |
| `session.dashboard`, `timing`, `map`, `rewind`, `wrongWay` | instruments |
| `results.standings` | final order |
| `garage.rating`, `stats`, `upgrades` as kits with stats, `tuning` | garage and tuning |
| `preferences.assists`, `cameraView`, steering response, pedal dead zones, vibration, gear, clutch, camera, look back and rewind keys | settings |

- All new view parts are optional, so branches in flight keep compiling. `buyUpgrade` is replaced by `fitUpgrade`: a kit is bought when needed and fitted.
- `SHIPPED` has a flag for every assist and control. They start as false; Gameplay flips each one when it works.
- Rating classes are our own: Commuter, Street, Club, Sport, Works, Open, on a scale of 0 to 1000.
- Saved key bindings from before are dropped, because the new gear keys could collide with them. Everything else survives.
- `boost` stays until the hovercar is gone, and is hidden in the UI.

Checks: typecheck, 135 tests, merges with `feat/street-race` without conflicts except as noted in the PR.
