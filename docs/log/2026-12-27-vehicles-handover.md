# Vehicles: handover (updated 27 Dec, 10:10)

Owner of `src/vehicles/`, `tools/blender/`, `tests/vehicles/`. A second agent, the traffic builder, works on `tools/blender/traffic/`, `traffic*.ts` and `assets/traffic/`.

**On main:** wheeled #07 with cockpit and showroom (#77, #107), traffic on wheels (#89), wheel blur (#112), street reflections (#113), rivals (#114, #124), rally hatch and snow on the cars (#129), rally rivals and the ghost (#140), trimmed traffic (#143), muscle coupe (#144), police car (#145), lorry, coach and pickup (#149), rally saloon (#150).

**Branches and worktrees** (`C:\Users\xd\dev\neon-street-racer-…`)
| Worktree | Branch | State |
|---|---|---|
| `vehicles` | `feat/gt` | GT; clear lamp covers and new intakes wait for pictures in lane 1, then the PR |
| `saloon` | `feat/hyper` | hypercar, on top of `feat/gt`; export and pictures wait in lane 1, then the PR |
| `police` or `lorry` | `feat/patrol-headlights` | traffic builder: police headlights, waits for a picture |
| – | – | traffic builder: PR #159, headlamps of far traffic; then visible damage (#25), hooks on top of `feat/hyper`, loose parts as a second PR |
| `rivals`, `muscle`, `traffic` | | merged; free |

**Next, in order:** GT PR, hypercar PR, then the cockpits (below). Later: the hatch looks slightly flat in the showroom, so more wear and dirt on paint and arches, and decals of invented sponsors; exposed-engine rear, exhaust heat, optional parts beyond rims and tyres.

**Cockpits, all six cars** (the order of the lead; pictures in `nsr-gfx-quality\shots\cock.jpg`, windscreen on `feat/windscreen`)
1. Centre screen: a dim, useful picture (track map, or gear and lap time) at about a fifth of the brightness, instead of plain cyan (zone `screen`).
2. Live gauges: needles for revs and speed, warning lamps, gear. The needles are baked into the body mesh in `road.cockpit()`; draw them in the shader or export them apart.
3. Inside and outside mirrors show the street behind through `nsrStreet()` with `nsrStraighten()` (#151). On the hatch and the coupe the outer mirror is a plain plate too.
4. #07 at night: a little light from the instruments on the wheel rim and the top of the dashboard.
5. The steering wheel turns with `steer` in `carModels.ts` (times 7); check it in a bend. Gloves only if quick.
6. Two sets of wipers: hide the parked ones in the cockpit view while it rains, or move ours and tell Graphics.
7. Try the eye slightly higher and further back (`cockpit` in `PLAYER_ATTACH`), so that more road shows, and tell Gameplay. Also seen: the bright paddles behind the coupe's wheel, and the hatch's cabin painted in body colour.

**Building a car:** `blender --background --factory-startup --python tools/blender/h7.py -- [--views chase,front34,side,cockpit] [--export]`, the same with `hatch.py`. Previews go to `%TEMP%\opencode\<car>`, the GLB to `src/vehicles/assets/`. Shared: `carlib.py` (panels, GPU check, masks, lighter copies, export), `road.py` (wheels, arches, brakes, cockpit). A new car needs its script, a decals JSON, an entry in `BUILT_MODELS`, `TYRES` in `rivals.ts`, points in `PLAYER_ATTACH` and an entry in `cars.ts`. `rally.py` with `shell.py` is the best one to copy. Cycles runs on the GPU only (`require_gpu`), by the user's order.

**Pictures:** `node tools/showroom.mjs name "yaw,pitch,distance;parts;hatch;snow"`; in the game `?car=hatch&snow=0.8`; `npm run shot -- --track whitepine --start 2320`.

**Queues:** `%TEMP%\opencode\heavy.ps1 '<command>' -WaitSeconds 3400 -KillAfter 280` for frame times, `heavy2.ps1` for builds and pictures. Queue once, in the background. Nothing heavy outside them.

**Shaders:** `heroMaterial.ts` holds the paint. Zones come from the second UV set, wear masks from the third. Rivals use the same code rewritten by `fromFleet()`, with a row per car in a texture. No `discard` in shared paint: it cost 1 ms.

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
