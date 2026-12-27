# Vehicles: handover (updated 27 Dec, 09:40)

Owner of `src/vehicles/`, `tools/blender/`, `tests/vehicles/`. A second agent, the traffic builder, works on `tools/blender/traffic/`, `traffic*.ts` and `assets/traffic/`.

**On main:** wheeled #07 with cockpit and showroom (#77, #107), traffic on wheels (#89), wheel blur (#112), street reflections (#113), rivals (#114, #124), rally hatch and snow on the cars (#129), rally rivals and the ghost (#140), trimmed traffic (#143), muscle coupe (#144).

**Branches and worktrees** (`C:\Users\xd\dev\neon-street-racer-…`)
| Worktree | Branch | State |
|---|---|---|
| `saloon` | `feat/rally-saloon` | PR open: rally saloon, and the coupe's shoulder line |
| `police` | `feat/patrol-car` | PR #145: police car for the pursuit (replaces `feat/police-car`) |
| `lorry` | `feat/highway-vehicles` | PR #149, on top of #145: lorry with trailer, coach, pickup (replaces `feat/highway-traffic`) |
| `vehicles`, `rivals`, `muscle`, `traffic` | | merged; free for the next car |

**Next, in order:** `gt`, then `hyper` (sizes in `PLAYER_SPECS`); the small interface that lets the far carriageway use the traffic models (sketch in #143). Later: the hatch looks slightly flat in the showroom, so more wear and dirt on paint and arches, and decals of invented sponsors; exposed-engine rear, exhaust heat, optional parts beyond rims and tyres.

**Building a car:** `blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,front34,side,cockpit] [--export]`, the same with `hatch.py`. Previews go to `%TEMP%\opencode\<car>`, the GLB to `src/vehicles/assets/`. Shared: `carlib.py` (panels, GPU check, masks, lighter copies, export), `road.py` (wheels, arches, brakes, cockpit). A new car needs its script, a decals JSON, an entry in `BUILT_MODELS`, `TYRES` in `rivals.ts`, points in `PLAYER_ATTACH` and an entry in `cars.ts`. `rally.py` with `shell.py` is the best one to copy. Cycles runs on the GPU only (`require_gpu`), by the user's order.

**Pictures:** `node tools/showroom.mjs name "yaw,pitch,distance;parts;hatch;snow"`; in the game `?car=hatch&snow=0.8`; `npm run shot -- --track whitepine --start 2320`.

**Queues:** `%TEMP%\opencode\heavy.ps1 '<command>' -WaitSeconds 3400 -KillAfter 280` for frame times, `heavy2.ps1` for builds and pictures. Queue once, in the background. Nothing heavy outside them.

**Shaders:** `heroMaterial.ts` holds the paint. Zones come from the second UV set, wear masks from the third. Rivals use the same code rewritten by `fromFleet()`, with a row per car in a texture. No `discard` in shared paint: it cost 1 ms.

**Traps:** look at a picture before describing it. Check that a push arrived; reviewers commit to our branches. After `stepTo`, draw counts include six probe faces. Physics roll, pitch and travel are relative to the road plane (`stance.ts`).

**Open faults**
- A wreck has never been seen on screen. The ghost is faint on bright snow.
- The accent colour also paints splitter and diffuser of the H7: use zone `trim` there at the next export.
- Rivals always have stock parts and are always H7s. Physics per model comes with #121.
- Trailer tail may float or sink by about 15 cm where the slope changes quickly.
- `tests/gameplay/race.test.ts` can pass its 30 s limit when the laptop is busy; rerun it alone. If it happens regularly, ask Gameplay to shorten the race in the test.
- The patrol car's headlights light nothing, and it is 5.1 m long on the physics of a 4.6 m car (#145).
- The lorry's hit box is one straight 16 m block (#149).
- Every model is loaded at start, about 3.6 MB each. With six cars that should become loading on demand.
- In `b.ps1`, quote view lists with commas, or only the first view is rendered.
