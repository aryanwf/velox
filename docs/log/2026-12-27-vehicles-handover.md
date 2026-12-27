# Vehicles: handover (updated 27 Dec, 08:30)

Owner of `src/vehicles/`, `tools/blender/`, `tests/vehicles/`. A second agent, the traffic builder, works on `tools/blender/traffic/`, `traffic*.ts` and `assets/traffic/`.

**On main:** wheeled #07 with cockpit and showroom (#77, #107), traffic on wheels (#89), wheel blur (#112), street reflections (#113), rivals (#114).

**Branches and worktrees** (`C:\Users\xd\dev\neon-street-racer-…`)
| Worktree | Branch | State |
|---|---|---|
| `vehicles` | `feat/rally-hatch` | PR #129 to main |
| `rivals` | `feat/rally-rivals` | hatches as rivals, on top of the hatch branch; its picture job (`shots/rally.mjs`) waits in lane 2. The change in `src/game/index.ts` there is a test hook for that job: never commit it, discard it afterwards |
| `muscle` | `feat/muscle` | muscle coupe, on top of `feat/rally-rivals`; the script is written, not built yet |
| `traffic` | `feat/traffic-trim` | traffic builder: export waits in lane 2 and writes new models into the worktree, then a look in the game, then the PR |
| – | `feat/highway-traffic`, `feat/police-car` | traffic builder: scripts and code done, never built; each contains the one before |
| – | `feat/parts` | parked hovercar parts, not needed |
`node_modules` in `rivals` and `muscle` is a junction to the one in `vehicles`: never delete it with `-Recurse`.

**Next, in order:** rally rivals PR (`RALLY_RIVALS`: blue, white, green); trimmed traffic PR; police car for the pursuit mode (`TrafficCarState.siren`, 0 to 1); lorry, coach, pickup; classic muscle coupe, then `rally`, `gt`, `hyper` (sizes in `PLAYER_SPECS`). Later: exposed-engine rear, exhaust heat, optional parts beyond rims and tyres.

**Building a car:** `blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,front34,side,cockpit] [--export]`, the same with `hatch.py`. Previews go to `%TEMP%\opencode\<car>`, the GLB to `src/vehicles/assets/`. Shared: `carlib.py` (panels, GPU check, masks, lighter copies, export), `road.py` (wheels, arches, brakes, cockpit). A new car needs its script, a decals JSON, an entry in `carModels.ts` and points in `PLAYER_ATTACH`. Cycles runs on the GPU only (`require_gpu`), by the user's order.

**Pictures:** `node tools/showroom.mjs name "yaw,pitch,distance;parts;hatch;snow"`; in the game `?car=hatch&snow=0.8`; `npm run shot -- --track whitepine --start 2320`.

**Queues:** `%TEMP%\opencode\heavy.ps1 '<command>' -WaitSeconds 3400 -KillAfter 280` for frame times, `heavy2.ps1` for builds and pictures. Queue once, in the background. Nothing heavy outside them.

**Shaders:** `heroMaterial.ts` holds the paint. Zones come from the second UV set, wear masks from the third. Rivals use the same code rewritten by `fromFleet()`, with a row per car in a texture. No `discard` in shared paint: it cost 1 ms.

**Traps:** look at a picture before describing it. Check that a push arrived; reviewers commit to our branches. After `stepTo`, draw counts include six probe faces. Physics roll, pitch and travel are relative to the road plane (`stance.ts`).

**Open faults**
- Ghost rivals have never been seen on screen, nor has a wreck.
- The accent colour also paints splitter and diffuser of the H7: use zone `trim` there at the next export.
- Rivals always have stock parts and are always H7s. Physics per model comes with #121.
- Trailer tail may float or sink by about 15 cm where the slope changes quickly.
- Whichever of #121 and #129 merges second sets `modelled: true` for the hatch in `src/game/car/cars.ts`.
- Rivals' lamps shine by day since #124 (`ownLights`), but nobody has seen that on screen yet.
- `tests/gameplay/race.test.ts` can pass its 30 s limit when the laptop is busy; rerun it alone. If it happens regularly, ask Gameplay to shorten the race in the test.
