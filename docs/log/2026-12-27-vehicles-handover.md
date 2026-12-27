# Vehicles: handover (updated 27 Dec, 08:00)

Owner of `src/vehicles/`, `tools/blender/`, `tests/vehicles/`. A second agent, the traffic builder, works on `tools/blender/traffic/`, `traffic*.ts` and `assets/traffic/`.

**On main:** wheeled #07 with cockpit and showroom (#77, #107), traffic on wheels (#89), wheel blur (#112), street reflections (#113), rivals (#114).

**Branches and worktrees** (`C:\Users\xd\dev\neon-street-racer-…`)
| Worktree | Branch | State |
|---|---|---|
| `rivals` | `feat/rivals-light` | PR open: rivals cost 1.3 ms instead of 2.3 |
| `vehicles` | `feat/rally-hatch` | done except for a look at the new snow; its picture job waits in lane 2. Then open the PR to main |
| `traffic` | `feat/traffic-trim` | builder: export waits in lane 2, then a check in the game, then the PR |
| – | `feat/highway-traffic`, `feat/police-car` | builder: scripts and code done, never built; each contains the one before |
| – | `feat/parts` | parked hovercar parts, not needed |

`rivals\node_modules` is a junction to the one in `vehicles`: never delete it with `-Recurse`.

**Next, in order:** hatch PR; trimmed traffic PR; rally rivals as hatches (`RALLY_RIVALS`: blue, white, green); lorry, coach, pickup; police car for #115 (`TrafficCarState.siren`, 0 to 1); classic muscle coupe, then `rally`, `gt`, `hyper` (sizes in `PLAYER_SPECS`). Later: exposed-engine rear, exhaust heat, optional parts beyond rims and tyres.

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
