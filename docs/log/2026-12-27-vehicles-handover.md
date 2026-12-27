# Vehicles: handover (updated 27 Dec, 16:00)

Owner of `src/vehicles/`, `tools/blender/`, `tests/vehicles/`. A second agent, the traffic builder, works on `tools/blender/traffic/`, `traffic*.ts` and `assets/traffic/`.

**On main:** six cars but the hypercar: Tessark 31 with its new rear (#182, #196; id `h7`), rally hatch, muscle coupe with new lamps (#197), rally saloon, GT; rivals in every model and the ghost; snow on the cars; traffic with plain lettering and new lamps (#191), police car, lorry, coach, pickup.

**Branches and worktrees** (`C:\Users\xd\dev\neon-street-racer-…`)
| Worktree | Branch | State |
|---|---|---|
| `hatch` | `feat/hatch-shape` | PR #201: new body for the rally hatch |
| `damage` | `feat/car-damage`, then `feat/loose-parts` | traffic builder: rebuilt on main; pictures on the new bodies and the time of the first frame with rivals are still to come, then the PR |
| `vehicles` | `feat/saloon-stickers` | stickers on the rally saloon, on top of the hatch; export waits in lane 1 |
| `saloon` | `feat/hyper` | hypercar, exported and up to date with main; comes last |
| `rivals`, `tessark`, `muscle`, `traffic`, `police`, `lorry` | | merged; free |

**Next, in order:** visible damage, loose parts, stickers on the saloon, hypercar. #186 (cars on demand) is open and touches the same files.

**Building a car:** `blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,front34,side,cockpit] [--export]`, the same with `hatch.py`. Previews go to `%TEMP%\opencode\<car>`, the GLB to `src/vehicles/assets/`. Shared: `carlib.py` (panels, GPU check, masks, lighter copies, export), `road.py` (wheels, arches, brakes, cockpit). A new car needs its script, a decals JSON, an entry in `BUILT_MODELS`, `TYRES` in `rivals.ts`, points in `PLAYER_ATTACH` and an entry in `cars.ts`. `rally.py` with `shell.py` is the best one to copy. Cycles runs on the GPU only (`require_gpu`), by the user's order.

**Pictures:** `node tools/showroom.mjs name "yaw,pitch,distance;parts;hatch;snow"`; in the game `?car=hatch&snow=0.8`; `npm run shot -- --track whitepine --start 2320`.

**Queues:** `%TEMP%\opencode\heavy.ps1 '<command>' -WaitSeconds 3400 -KillAfter 280` for frame times, `heavy2.ps1` for builds and pictures. Queue once, in the background. Nothing heavy outside them.

**Shaders:** `heroMaterial.ts` holds the paint. Zones come from the second UV set, wear masks from the third. Rivals use the same code rewritten by `fromFleet()`, with a row per car in a texture. No `discard` in shared paint: it cost 1 ms.

**Original work only:** no mention of other games, outside pictures or real makes, in code, logs, commits or PRs, and no invented company names either: several turned out to exist. Lettering uses plain words.  Never force-push a branch with an open PR.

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
