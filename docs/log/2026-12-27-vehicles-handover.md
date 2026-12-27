# Vehicles: handover (updated 27 Dec, 12:10)

Owner of `src/vehicles/`, `tools/blender/`, `tests/vehicles/`. A second agent, the traffic builder, works on `tools/blender/traffic/`, `traffic*.ts` and `assets/traffic/`.

**On main:** wheeled first car with cockpit and showroom (#77, #107), traffic on wheels (#89), wheel blur (#112), street reflections (#113), rivals (#114, #124), rally hatch and snow on the cars (#129), rally rivals and the ghost (#140), trimmed traffic (#143), muscle coupe (#144).

**Branches and worktrees** (`C:\Users\xd\dev\neon-street-racer-…`)
| Worktree | Branch | State |
|---|---|---|
| `vehicles` | `fix/original-look` | PR #182: names, paint and lettering without any export. "Tessark 31" is the first car, id `h7` |
| `tessark` | `feat/tessark` | redesign of the first car from the roof back (`h7.py`); first pictures wait in lane 1 |
| `rivals` | `fix/coupe-badge` | muscle coupe without the round badge, exported; new tail lamps to come, then the PR |
| `police` | `fix/plain-lettering` | traffic builder: plain words and new lamps on the traffic, being exported; first PR after #182 |
| traffic builder | its hatch branch | redesign of the rally hatch: rear window, wing, number board, lamps, bumper |
| `muscle` | `feat/cockpits` | live cockpits work in pictures; still to do: lap time, wheel in a bend, eye points for Gameplay, merge |
| `saloon` | `feat/hyper` | hypercar finished and exported; comes last. Gameplay has settled its physics in #177 |
| (stickers) | `feat/rally-dress` | plain stickers for hatch and saloon, on top of `feat/hyper`; the hatch takes its part along |
| `damage` | `feat/visible-damage`, `feat/loose-parts` | traffic builder: done but for the first frame's time; paused until the new shapes are in |

**Next, in order:** traffic lettering, Tessark, rally hatch, lamps of the muscle coupe, cockpits, damage and loose parts, hypercar.

**Building a car:** `blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,front34,side,cockpit] [--export]`, the same with `hatch.py`. Previews go to `%TEMP%\opencode\<car>`, the GLB to `src/vehicles/assets/`. Shared: `carlib.py` (panels, GPU check, masks, lighter copies, export), `road.py` (wheels, arches, brakes, cockpit). A new car needs its script, a decals JSON, an entry in `BUILT_MODELS`, `TYRES` in `rivals.ts`, points in `PLAYER_ATTACH` and an entry in `cars.ts`. `rally.py` with `shell.py` is the best one to copy. Cycles runs on the GPU only (`require_gpu`), by the user's order.

**Pictures:** `node tools/showroom.mjs name "yaw,pitch,distance;parts;hatch;snow"`; in the game `?car=hatch&snow=0.8`; `npm run shot -- --track whitepine --start 2320`.

**Queues:** `%TEMP%\opencode\heavy.ps1 '<command>' -WaitSeconds 3400 -KillAfter 280` for frame times, `heavy2.ps1` for builds and pictures. Queue once, in the background. Nothing heavy outside them.

**Shaders:** `heroMaterial.ts` holds the paint. Zones come from the second UV set, wear masks from the third. Rivals use the same code rewritten by `fromFleet()`, with a row per car in a texture. No `discard` in shared paint: it cost 1 ms.

**Original work only:** no mention of other games, outside pictures or real makes, in code, logs, commits or PRs, and no invented company names either: several turned out to exist. Lettering uses plain words. The supplied pictures are not to be opened again; the lead allows one comparison of rear and side views at the very end. Don't call a car an original design before that. Never force-push a branch with an open PR.

**Traps:** look at a picture before describing it. Check that a push arrived; reviewers commit to our branches. After `stepTo`, draw counts include six probe faces. Physics roll, pitch and travel are relative to the road plane (`stance.ts`).

**Open faults**
- A wreck has never been seen on screen. The ghost is faint on bright snow.
- The accent colour also paints splitter and diffuser of the H7: use zone `trim` there at the next export.
- Rivals always have stock parts.
- Trailer tail may float or sink by about 15 cm where the slope changes quickly.
- `tests/gameplay/race.test.ts` can pass its 30 s limit when the laptop is busy; rerun it alone. If it happens regularly, ask Gameplay to shorten the race in the test.
- The patrol car's headlights light nothing, and it is 5.1 m long on the physics of a 4.6 m car (#145).
- The lorry's hit box is one straight 16 m block (#149).
- Every model is loaded at start, about 3.6 MB each. With six cars that should become loading on demand.
- In `b.ps1`, quote view lists with commas, or only the first view is rendered.
