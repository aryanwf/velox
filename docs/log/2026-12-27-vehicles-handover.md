# Vehicles: handover (updated 27 Dec, 13:35)

Owner of `src/vehicles/`, `tools/blender/`, `tests/vehicles/`. A second agent, the traffic builder, works on `tools/blender/traffic/`, `traffic*.ts` and `assets/traffic/`.

**On main:** six cars but the hypercar: Tessark 31 with its new rear (#182, #196; id `h7`), rally hatch, muscle coupe with new lamps (#197), rally saloon, GT; rivals in every model and the ghost; snow on the cars; traffic with plain lettering and new lamps (#191), police car, lorry, coach, pickup.

**Branches and worktrees** (`C:\Users\xd\dev\neon-street-racer-…`)
| Worktree | Branch | State |
|---|---|---|
| `muscle` | `feat/live-cockpits` | PR #194, measured, ready to merge. `feat/cockpits` is its forerunner and can go |
| traffic builder | `feat/hatch-shape` | new body for the rally hatch; last export runs, then the PR to the first reviewer. When it and #194 are both on main: `CABINS.hatch.outside` in `cockpit.ts` becomes `[0.868, 0.988, -0.431]` |
| `damage` | `feat/visible-damage`, then `feat/loose-parts` | traffic builder: works; adapt to the new Tessark, hatch and coupe, and measure the first frame with rivals (4.9 s without, 12.5 s with, before the loop in the cracks was taken out) |
| `saloon` | `feat/hyper` | hypercar, exported; comes last. Merge main; Gameplay settled its physics in #177; needs its row in `CABINS` (there already) and `perModel` |
| `vehicles` | `feat/rally-dress` | stickers for hatch and saloon. The hatch takes its part along; what remains is the saloon's part and one export of the saloon |
| `rivals`, `tessark`, `traffic`, `police`, `lorry` | | merged; free |

**Next, in order:** hatch PR; one comparison of rear and side views of Tessark and hatch with the supplied footage; damage and loose parts; hypercar; stickers on the saloon.

**Building a car:** `blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,front34,side,cockpit] [--export]`, the same with `hatch.py`. Previews go to `%TEMP%\opencode\<car>`, the GLB to `src/vehicles/assets/`. Shared: `carlib.py` (panels, GPU check, masks, lighter copies, export), `road.py` (wheels, arches, brakes, cockpit). A new car needs its script, a decals JSON, an entry in `BUILT_MODELS`, `TYRES` in `rivals.ts`, points in `PLAYER_ATTACH` and an entry in `cars.ts`. `rally.py` with `shell.py` is the best one to copy. Cycles runs on the GPU only (`require_gpu`), by the user's order.

**Pictures:** `node tools/showroom.mjs name "yaw,pitch,distance;parts;hatch;snow"`; in the game `?car=hatch&snow=0.8`; `npm run shot -- --track whitepine --start 2320`.

**Queues:** `%TEMP%\opencode\heavy.ps1 '<command>' -WaitSeconds 3400 -KillAfter 280` for frame times, `heavy2.ps1` for builds and pictures. Queue once, in the background. Nothing heavy outside them.

**Shaders:** `heroMaterial.ts` holds the paint. Zones come from the second UV set, wear masks from the third. Rivals use the same code rewritten by `fromFleet()`, with a row per car in a texture. No `discard` in shared paint: it cost 1 ms.

**Original work only:** no mention of other games, outside pictures or real makes, in code, logs, commits or PRs, and no invented company names either: several turned out to exist. Lettering uses plain words. The supplied pictures are not to be opened again; the lead allows one comparison of rear and side views at the very end. Don't call a car an original design before that. Never force-push a branch with an open PR.

**Traps:** look at a picture before describing it. Check that a push arrived; reviewers commit to our branches. After `stepTo`, draw counts include six probe faces. Physics roll, pitch and travel are relative to the road plane (`stance.ts`).

**Open faults**
- A wreck has never been seen on screen. The ghost is faint on bright snow.
- Rivals always have stock parts.
- Trailer tail may float or sink by about 15 cm where the slope changes quickly.
- `tests/gameplay/race.test.ts` can pass its 30 s limit when the laptop is busy; rerun it alone. If it happens regularly, ask Gameplay to shorten the race in the test.
- The lorry's hit box is one straight 16 m block (#149).
- Every model is loaded at start, about 3.6 MB each. With six cars that should become loading on demand.
- In `b.ps1`, quote view lists with commas, or only the first view is rendered.
- First look into the cockpit: one shader is compiled then, about 55 ms.
- The cockpit mirrors show no cars.
