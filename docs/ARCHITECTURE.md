# Architecture

The contract between the four feature teams. The look is defined in [ART_BIBLE.md](ART_BIBLE.md); how we ship is in [CONTRIBUTING.md](../CONTRIBUTING.md). Types quoted here live in `src/core/`; if this file and the code disagree, the code is right and this file needs a PR.

## Renderer: WebGL2

We use Three.js 0.188 `WebGLRenderer` with our own pass chain in `src/render/pipeline.ts`.

- **The wipe draws two stages in one frame.** That needs scissored passes and different layers, materials and uniforms per half. In WebGL2 this is plain, synchronous code that we control.
- **All six effects fit without compute shaders.** The volumetric light is solved in closed form per pixel, so it needs no ray marching.
- **Screenshots and checks stay simple.** Installed Chrome runs WebGL2 on the real GPU in headless mode, and shader errors reach the console, where `npm run shot` catches them.
- **Cost:** no compute, so particles have to be animated in vertex shaders, and three.js puts its newest work into WebGPU. Moving later would mean rewriting `surfaces.ts`, `pipeline.ts` and every custom shader.

WebGPU was not benchmarked. This is a judgement about risk, not a measured result.

## File ownership

| Path | Owner | Exports |
|---|---|---|
| `src/world/` | City | `createWorld(ctx): WorldModule` |
| `src/vehicles/` | Vehicles | `createVehicles(ctx): VehiclesModule` |
| `src/render/` | Graphics | `createRender(canvas, params, wetness): RenderModule`, `QUALITY_PRESETS` |
| `src/game/` | Gameplay | `createGame(ctx): GameModule` |
| `src/ui/` | UI | `createUi(ctx, root, game.ui, vehicles, preferences): UiModule`: HUD, menus, garage, settings |
| `src/core/`, `src/main.ts`, `scripts/`, `index.html`, config files | Foundation | shared types and services |

- Teams import from `src/core/` and their own folder only, never from each other. `main.ts` connects the modules.
- A change to `src/core/` goes in its own small PR, so that other teams see it. Adding is fine; renaming or changing meaning needs agreement from the teams that use it.
- Team tests go in `tests/<team>/` (`city`, `vehicles`, `graphics`, `gameplay`). Gameplay also updates `scripts/play.mjs` when the controls or menus change.
- New npm dependencies need a foundation PR.

## Units and axes

- Metres, seconds, radians, m/s. Y is up, +X is right, **travel is towards -Z**.
- `yaw` is right-handed about +Y, so + turns the nose left. `roll` + leans right (`rotation.z = -roll`).
- Vehicle space: origin on the road under the centre of the vehicle, nose towards -Z.

### Along the road: `s`, not `z`

The simulation stores `s`, the distance driven, as a 64-bit number, and never sees `z`. Rendering converts:

```ts
z = ctx.space.toZ(s)   // originS - s
```

The origin moves forward in steps of `ORIGIN_STEP` (1024 m), so render positions stay small however long the drive. **Recompute `z` from `s` every frame** and you never need to think about it. If you must cache a `z`, add `dz` on the `origin:shift` event. Any pattern based on world position must repeat at a length that divides 1024, or it will jump.

### Curves

Content is **built on a straight street**: `x` across, `y` up, `z = ctx.space.toZ(s)`. The shared vertex shader lays it along the track, corners, slopes and banking included. `RoadSpace` writes the curve from 192 m behind the player to 2.3 km ahead into a small texture each frame, and `space.place(point)` does the same on the CPU.

What is drawn is measured **in the player's own frame**: at the player, forward is -Z and nothing is moved. The hero and anything within a few metres of it can ignore the curve.

Pick a placement when you create a material, as the last argument of `standard`, `flat` and `bend`:

| `Placement` | For |
|---|---|
| `road` (default) | what joins up along the road: ground, walls, rails. Needs a vertex every 2 to 4 m along the road, or it cuts the corner. |
| `rigid` | props, trees, signs: turned as a whole about the origin of the instance, and kept upright |
| `vehicle` | traffic: like `rigid`, and tilted with slope and banking |
| `fixed` | the player's car, and scenes away from the road such as the garage |

- Any other material, such as a `ShaderMaterial`, gets CPU positions from `space.place()`. It returns the direction of the road there; turn an object with `rotation.y -= direction`. Registered lights are placed for you.
- In a `SurfaceExtension`, `vNsrStraight` is on the straight street and `vNsrWorld` is as drawn. Turn a direction with `nsrAlongRoad(v)` before you use it as a normal, and turn the direction to the camera back with `nsrStraighten(v)` before you use it on the straight street.
- **Deep inside a tight bend, content is squeezed**, so that it never passes through the centre of the bend. Buildings there come out narrower. Use `track.room(s, side)` to keep large things out.
- Bounding spheres do not know about the curve. Turn off `frustumCulled` on anything placed along the road.
- `material.clone()` drops the placement and the wetness, because three.js does not copy shader hooks. Ask `ctx.surfaces` for a second material instead.
- For shadows, give the mesh `customDepthMaterial = ctx.surfaces.bend(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), placement)`. It uses the same code, so shadow and object agree.
- **Sky, sun and far hills:** `space.heading` and `space.height` are the direction and height of the road at the player on the map. When drawn, height 0 is the centre line at the player, so a lake at height `h` lies at `h - space.height`.
- The frame turns with the player. Anything that compares two moments (motion blur, temporal smoothing) must turn by `space.curvature` times the distance driven.

## Road

From `ROAD` in `src/core/config.ts`:

| | Metres |
|---|---|
| Lanes | 3, one way, centres at x = -4, 0, 4 |
| Kerb face | x = ±6.5 |
| Kerb height | 0.15 |
| Pavement | 3.5 wide, to x = ±10 |
| Building fronts | \|x\| ≥ 10 |
| Clearance under anything crossing the road | 5.5 |

The road surface is at y = 0 and must stay flat: it is the mirror plane.

## Tracks

`src/core/track.ts` defines a route by its curvature, and `src/core/tracks.ts` lists the routes. The simulation, the shaders and the camera all read the same curve.

- A position is `s` along the centre line and `x` to the right of it, as before. **Curvature is in 1/m, and + turns right.** `s` keeps growing over laps; `track.wrap(s)`, `track.lap(s)` and `track.chunk(index)` give the place within the lap.
- A definition is a list of segments: length, radius, ease (metres to turn into the bend), district and kerb distance. For a circuit the straights are adjusted until the ends meet and the lap is a whole number of chunks, so lengths need only be roughly right. A layout that cannot close throws.
- **Driving on a bend.** `ds/dt = speed * track.progress(s, x)`, because the inside of a bend is shorter. While the road turns by `w = curvature * ds/dt`, a car that goes straight sees its `yaw` grow by `w` per second, its `vx` change by `-w * speed` and its `speed` by `+w * vx`.
- `track.surface(s, x, out, water)` gives height, normal, kind of surface, water and curvature for one wheel, and `track.height(s, x)` the height alone. `SURFACES` lists the kinds, from dry asphalt to deep snow. Their grip is in Gameplay's tyre model.
- **Height and banking** are per segment: `climb` in metres, `bank` in radians, + lowering the right side. The city uses neither. In content, `y` is the height above the road at that `s` and `x`, banking included. What stands beside the road rises and falls with it but stays upright.
- **Lanes.** `track.lanes(s)` gives the open ones, `track.edge(s, side)` the edges of the road, `track.oncomingLanes()` the other carriageway. Do not read `ROAD.lanes` outside City. Ramps are scenery: a route does not branch.
- **Beside the road.** `track.runoff` is how far a car can leave the road before it meets something solid.
- `track.corners`, `track.checkpoints` and `track.gridSlot(n)` serve race logic, markers and AI.
- **There is one racing line**, `racingLine(track)` in `src/core/racingLine.ts`, for AI racers, the braking assist and the rubber on the road: `offset(s)`, `curvature(s)`, `speed(s)` and `braking(s, speed)`. `line.for(car)` gives the speeds of another car.
- `track.room(s, side)` is how far from the centre line content may reach before it meets the centre of a bend or another part of the route. Keep buildings within it.

Limits: the road must stay below half the radius of every bend, so a 6.5 m kerb needs a radius of more than 13 m. Parts of a route need at least 24 m between centre lines. Both are checked in `tests/track.test.ts` for every listed track.

### Districts

`src/world/districts.ts` decides from the chunk index alone what stands beside the road: downtown (as in the reel), tunnel, elevated road, tunnel, industry, and then downtown again, about 4.7 km in all. The road keeps its width, height and lanes everywhere. Tunnel walls stand at |x| = 7.7, closer than the building line. On the elevated road the city beside it lies 13 m lower.

`ctx.uniforms.uShelter` holds the render-z range of the tunnel in view. Rain skips it; use it for anything else that should stop under a roof.

## Maps

A track names its map: `city`, `snow` or `highway` (`MapId` in `src/core/track.ts`). Each map is a folder with its own world, loaded only when needed:

| Map | Folder | Entry |
|---|---|---|
| `city` | `src/world/` | `createWorld(ctx): WorldModule` |
| `snow` | `src/world/snow/` | the same |
| `highway` | `src/world/highway/` | the same |

- A map folder must not import from another one. Shared helpers move to `src/world/shared/`.
- `track.map` decides the sky, light, weather and ground. The city's look is in `src/render/looks.ts`; any other map describes its own in a `MapEnvironment`.
- Changing to a track on another map reloads the page for now. `WorldModule.dispose` is there for unloading without that: it must free every geometry, texture and material it made, and remove its lights.
- Render height 0 is the height of the centre line at the player, so the world sinks as the car climbs. The mirror is a horizontal plane, so it suits the city and a frozen lake, not a road with gradients.

## Frame order

```
FixedClock   game.step(1/120 s), zero or more times
RoadSpace    recentre, then follow
World        world.update(frame)
Vehicles     vehicles.update(frame)
Game         game.update(frame)     camera, audio
UI           ui.update(frame)       writes to the page only what changed
Render       render.render(frame)   once, or twice during a wipe
```

- `game.step` is the only place where game state changes. It must not touch the DOM, three.js or the clock.
- Everything else reads `frame.sim` and interpolates vehicles with `lerpState(v, frame.alpha)`.
- Animate from `frame.time`. `frame.dt` is 0 when frozen and can be many seconds after `stepTo`, so do not integrate with it.
- **Never use `Math.random()`, `Date` or `performance.now()`** for anything visible. Use `ctx.rng.fork('my-label', index)`: a fork does not depend on how often other code drew numbers.
- `frame.time` keeps running while the game is paused, so rain goes on falling. `sim.time` stops.

## Chunk lifecycle

- A chunk is 64 m (`CHUNK_LENGTH`). Chunk `i` covers `s` from `64 i` to `64 (i + 1)`.
- The pool has a fixed size, set by `quality.drawDistance`. Buffers are allocated once.
- When a chunk falls more than 64 m behind the player it is refilled by `populate(index, rng)`. Its content must depend on the seed and the index alone.
- Driving refills at most one chunk per frame. A restart or `stepTo` refills all of them in one frame. Keep `populate` under 2 ms.
- Draw random numbers in the same order at every `propDensity`: roll first, then decide whether to place. Otherwise each quality preset gets a different city.
- Nothing is torn down: modules, materials and emitters live as long as the page. Allocate at start-up and reuse; changing the quality preset means reloading the page with `quality=` in the URL. Anything you do create while driving, you must also `dispose()`.
- `place(z)` runs every frame and moves the group and its light emitters.

## Stages

Players only ever see stage 6. The others are for development (`npm run dev`, `npm run shot`): a production build ignores `stage` and `wipe`, and no key switches stages.

| Stage | Adds | Environment |
|---|---|---|
| 0 | flat blocks | blue dusk |
| 1 | dense instanced detail | dusk, fog |
| 2 | PBR textures, final car model | dusk |
| 3 | planar reflections | dusk, wet road, clean mirror |
| 4 | emissive bloom | **night**, lights on |
| 5 | volumetric light | haze, **rain**, reflections broken into vertical glints |
| 6 | color grading | same as 5 |

`stageFeatures(stage)` gives these as booleans. Sky, fog, light levels, wetness, ripple, rain, road roughness and exposure per stage are in `src/render/looks.ts`.

**A wipe draws two stages in the same frame.** So never set `visible`, swap materials or branch on `ctx.stage.current` in an update function. Use one of these:

1. **Layers**, when the geometry differs. Give each mesh one layer with `mesh.layers.set(...)`; children do not inherit it.

   | `LAYER` | Stages | In the mirror |
   |---|---|---|
   | `SHARED` | all | yes |
   | `FLAT` | 0 | – |
   | `STAGE1` | 1 | – |
   | `DETAIL` | 1–6 | yes |
   | `FULL` | 2–6 | yes |
   | `DETAIL_NO_REFLECT` | 1–6 | no |
   | `GROUND` | all | no |
   | `FX` | 5–6 | no |
   | `REFLECTION_ONLY` | 3–6 | only there |

2. **`ctx.stageMaterials.bind(mesh, { flat, clay, pbr })`**, when only the material differs. `flat` is stage 0, `clay` stage 1, `pbr` stages 2–6. A missing one falls back to the next.
3. **Shared uniforms**, for gradual changes in a custom shader: `uNight`, `uRain`, `uRipple`, `uRoadRoughness`, `uWetness`, `uEmissiveScale` in `ctx.uniforms`. Render sets them before each half.

Traffic is drawn at stage 0 even though the reel shows none, because the player can hit it.

## Light and air per map

The city's look lives in `src/render/looks.ts`. Any other map describes its own in a `MapEnvironment` (`src/core/environment.ts`): sun, sky light, fog, exposure, grade, shadows, rain or snow, wetness, night and mirror height. `createEnvironment({...})` fills in a clear day.

- `render.setEnvironment(env)` once, before the first frame. After that the map changes the object in place in `update()`.
- `shadows` is read once, at the first frame. The rest may change every frame.
- Render works today with: sun, sky light, fog, exposure, night, wetness and rain. Shadows, grades, shafts, snowfall and `mirrorY` other than 0 are accepted and follow in later PRs.

## Materials

```ts
ctx.surfaces.standard(params, wet, extension)   // stages 1-6; wet: 'road' | 'surface' | 'none'
ctx.surfaces.flat(color)             // stage 0
ctx.surfaces.bend(material)          // any other built-in material
```

- `'road'` gets puddles and the planar reflection. Use it only for flat surfaces at y ≈ 0 on `LAYER.GROUND`.
- `'surface'` gets darker and glossier in the wet. `'none'` ignores wetness.
- Do not set `onBeforeCompile` on these materials: it would replace ours. Pass a `SurfaceExtension` (`src/core/types.ts`) to add your own shader code, for example an atlas lookup per instance. `uTime`, `uWetness`, `uRipple`, `uRoadRoughness`, `uEmissiveScale`, `vNsrStraight`, `vNsrWorld` and `vNsrTurn` are already declared in the fragment shader, and `uPath` and `uPathZ` in the vertex shader; do not declare them again.
- Give an instanced mesh its `instanceColor` before the first frame. One that appears later recompiles the material.
- Vertex and instance colours also tint `emissive`, so one instanced mesh can hold signs of many colours.

## Bloom and light

**Bloom** has no registration. It picks up any pixel brighter than 1.0 before tone mapping, so `emissive × emissiveIntensity` decides. Starting points: window 1–2, sign 2–4, car light 4–8, lamp 8–12. Emissive surfaces are dimmed for you before stage 4.

**Light on other objects and volumetric glow** come from registered emitters:

```ts
const lamp = ctx.lights.add({ kind: 'lamp', position, color, intensity, range, volumetric, priority, enabled });
lamp.position.z = ctx.space.toZ(s);   // the owner keeps it up to date
```

- Never add a three.js light to the scene. Changing the number of lights recompiles every shader.
- Render gives a fixed pool of real lights to the strongest emitters near the camera, and draws glow for the strongest with `volumetric > 0`. The pool sizes are in the quality preset.
- The real-light pool is small (4 at `low`, 8 at `high`) and the hero already takes 3. Traffic must not register one light per car: use emissive surfaces and reflections instead.
- Emitters are cheap, but register groups: one per lamp or large sign, none per window.

## Reflections and lights on vehicles

- `nsrStreet(dir, rough)` is available in the fragment shader of every `ctx.surfaces.standard` material. It returns the real street in that direction (a cube map around the player, projected onto the walls) and 1 in alpha, or 0 where there is none, as in the garage. Use it for paint and glass; `rough` 0 is a mirror.
- Headlight pools and the red glow behind each car are drawn by render for the player and the five nearest vehicles, from `VehicleState.brake` and `uNight`. Do not add emitters for them. The pools follow `uNight`; the red glow does not.
- Give vehicle materials `ownLights: true` in their `SurfaceExtension`: their emissive parts then shine by day too. Everything else emissive goes off with the street lamps.
- Contact shade under bodies and tyres comes from `VehicleSpec` too: size, ground clearance and wheel positions.

## Tyre tracks

`uTyreTracks` remembers where every car's tyres went, over 20 m across and 128 m along the road. In a standard surface, `nsrTracks(vNsrStraight.xz)` returns the depth pressed into snow, the place across the tyre, rubber from sliding, and water pushed aside, each 0..1. What a tyre leaves depends on `track.surface().kind`. The city road already uses rubber and water. Do not draw tracks yourself.

## Reflections and wetness- The mirror is a second render of the scene from below y = 0, at `quality.reflectionScale` of the screen size. **Everything reflected is drawn twice.** Put small or low props on `DETAIL_NO_REFLECT`.
- The mirror has no clipping plane: a reflected mesh that reaches below y = 0 can cover the reflection. Keep it above.
- There is one puddle map (`ctx.wetness`), a 32 m tile. Shaders sample `uPuddleMap` at straight world `xz / 32`; the simulation calls `ctx.wetness.puddleAt(x, s)`. Both read the same data, so spray and grip match what is on screen.
- `uWetness` is the overall amount and is 0 below stage 3.

## Vehicles

**Everything drives on wheels.** `VehicleSpec` in `src/core/vehicleSpecs.ts` gives length, width, height, ground clearance, wheels, wheelbase, track, mass and centre of gravity. Gameplay uses it for physics and hit boxes, and Vehicles builds models that fit. `PLAYER_SPECS` has one entry per playable car; `HERO_SPEC` is the #07. `pods`, `thrusters` and `hoverHeight` are left from the hovercars and go once nobody reads them.

- Gameplay publishes one `WheelState` per wheel on `PlayerState.wheels`: steer, spin, travel, camber, slip, load and brake heat. It also sets `reversing` and `exhaustFlame`.

- `PlayerState` carries `steer`, `throttle`, `brake`, `boost`, `thrust`, `slip`, `podSteer`, `handbrake`, `pods` (compression and load per pod) and `damageFlash` for animation.
- Every vehicle, traffic included, carries `roll`, `pitch` and `bob`. Apply them as `rotation.set(pitch, yaw, -roll, 'YXZ')`.
- `TrafficCarState.type` indexes `TRAFFIC_SPECS`. `type` and `variant` change when a car is recycled, so read them every frame.
- Traffic is instanced per type: draw calls must not grow with the number of cars.
- The hero has three models: simple (`FLAT`), in between (`STAGE1`) and final (`FULL`).
- `VehicleConfig` (`src/core/vehicleConfig.ts`) is how a car looks: paint, lights, wear, livery, number and parts. It is plain JSON. Save it as is, load it through `parseVehicleConfig`, show it with `vehicles.applyConfig(config)`. `PART_CATALOG` lists the options with labels for the garage UI.
- `vehicles.attachPoint(name, out)` gives exhausts, wheels, lamps, spark points and the driver's eyes (`cockpit`) on the moving body. The curve does not move anything this close to the player.
- Gameplay sets `damage` on every vehicle, and `indicator` and `wrecked` on traffic; it may set `podTilt` on `PlayerState`. Heave is `bob`. While `podTilt` is missing, Vehicles derives it.
- `vehicles.garage` is the showroom: `enter()`, `exit()` and `orbit(yaw, pitch, distance)`. It is a room 400 m beside the street, drawn by the normal pipeline. `main.ts` calls `aim(camera)` after the game has placed the camera. `?garage=yaw,pitch,distance` opens it for screenshots, as in `node tools/showroom.mjs name "2.5,0.2,6.2"`.
- Flyers are scenery owned by Vehicles. The simulation does not know about them.

### The player's car has wheels

The physics are those of a car on four tyres (`src/game/car/`), with sizes, weight and centre of gravity from `PLAYER_SPECS`.

- `PlayerState.wheels` is live. `rpm`, `redline` and `gear` are for the dashboard and sound.
- `bob`, `roll` and `pitch` move the body; the wheels stay on the road by `travel`.
- The car asks a `Surface` (`src/game/car/car.ts`) for height, ground, curvature, slope, bank and dip at `x` and `s`. Ground kinds and tyre compounds are in `src/game/car/ground.ts`.

## Camera and framing

Horizon at 42.5 % from the top, in portrait and landscape. The camera is owned by Gameplay and is a pure function of simulation state, so a stepped frame looks like a live one. Any smoothing belongs in `game.step`.

Anything that should grow with speed (blur, rain streaks, wind) reads `sim.feel`, not `player.speed`, so that it all changes together: `feel.speed` 0..1, `feel.boost` 0..1, `feel.accel` -1..1.

## UI

`src/core/ui.ts` is the contract between Gameplay and UI.

- Gameplay keeps `game.ui.view` up to date, changing it in place. UI reads it once per frame and asks for things only through `game.ui.actions`.
- **A null or empty part of the view is not drawn.** A mode with laps sets `session.lap`; when the economy ships, `garage.credits` becomes a number. No UI change is needed.
- `SHIPPED` in the same file lists systems that UI cannot detect, such as motion blur or liveries. Flip yours in the PR that ships it and its controls appear.
- The state of the game picks the menu: `menu` shows the title, `paused` the pause menu, and a non-null `results` the results. UI alone handles Enter, Escape, the pause key and the gamepad in menus.
- `src/boot.ts` runs first and shows real progress from `src/core/progress.ts`. Wrap downloads in `loading.track()`; `main.ts` announces the blocking steps after them.
- Races: `view.events`, `tracks` and `difficulties` fill the screens before a race, `session.grid` the starting grid, `session.dashboard`, `timing` and `map` the instruments, `results.standings` the final order. Assists, gearbox and camera view are in `ctx.preferences`.
- Ratings run from 0 to 1000 in the classes of `RATING_CLASSES`.
- **Maps in the menus** come from `src/core/maps.ts`: names, the routes offered, and the weather and times of day a map can really show. A map with `shipped: false` does not appear anywhere. Length, corners and outline are measured on the track.
- The player picks map, route, what to do there, then conditions, car and aids. A question with one answer is not asked.
- Going to another route reloads the page. `src/core/journey.ts` carries the choice across: both sides show the same loading screen with the outline of the route, and UI calls `enter(setup)` on arrival, or `start(modeId)` while `enter` does not exist.
- UI never shows invented data. `?mock=1` fills every part for design work, in development builds only.
- Type, colours, spacing, motion and the tick bank are defined once in `src/ui/ui.css`. Sizes are multiples of `--u`, one pixel at 1600x900.
- The player's choices are in `ctx.preferences` (`src/core/preferences.ts`), one live object. Change it in place and call `savePreferences`; key bindings, volumes, camera effects and stick dead zone follow at once. For blur, drops and resolution also call `usePreferences(ctx.settings, ...)`. The game ignores keys typed into inputs and buttons. Races, cars and credits are saved by Gameplay.

## Events

`ctx.bus` carries `stage:changed`, `game:started`, `game:reset`, `game:crash`, `game:contact`, `game:honk`, `game:nearMiss` and `origin:shift`. Add new ones to `GameEvents` in `src/core/events.ts`.

## Budgets

Target: 60 fps at 1920×1080 on the RTX 4070 laptop at quality `high`, which is 16.7 ms per frame. Plan for **10 ms**, because a wipe draws almost everything twice.

Per frame at stage 6, **counting the mirror pass**:

| | Draw calls | Triangles | Texture memory |
|---|---|---|---|
| City | 250 | 900 k | 200 MB |
| Vehicles | 100 | 400 k | 100 MB |
| Graphics (passes, sky, rain) | 50 | 50 k | 200 MB, targets included |
| Reserve | 50 | 150 k | 50 MB |
| **Total** | **450** | **1.5 M** | **550 MB** |

- CPU per frame: City 1.5 ms, Vehicles 1 ms, Gameplay 1 ms (all steps), Render 3 ms.
- These are planning limits, not measurements. Check yours with `npm run shot -- --bench 1` and put the result in the PR.
- Textures: at most 2048², power of two, with mipmaps, generated from the seed at start-up or CC0 files bundled locally, with source and licence recorded beside them. Start-up under 5 s in total.

## Test hook

URL parameters:

| | |
|---|---|
| `seed=1` | world and traffic |
| `stage=0..6` | starting stage; development builds only, 6 otherwise |
| `t=12` | step to this second and freeze |
| `autodrive=1` | the game drives |
| `mock=1` | invented values in every display; development builds only |
| `track=proving&start=240` | a track from `src/core/tracks.ts`, and the metres along it at which to start |
| `speed=150` | holds this speed in km/h, to compare stills |
| `tune=1` | sliders for the driving and camera values |
| `hud=1`, `speed` or `0` | everything, km/h only (as in the reel), nothing |
| `quality=low`, `medium`, `high` or `ultra` | preset |
| `wipe=0.5&wipeFrom=0` | hold the wipe line there, `stage` on the left; development builds only |

Player settings that apply at once live in `ctx.settings` (`src/core/settings.ts`), and can be set in the URL too:

| | |
|---|---|
| `blur=0..1` | motion blur strength, 0 is off |
| `drops=0` | no raindrops on the lens |
| `dynres=0` | fixed resolution |
| `weather=clear`, `drizzle`, `rain` or `storm` | stages 5 and 6 |
| `time=dusk`, `night` or `dawn` | stages 5 and 6 |

`window.__game` (types in `src/core/debug.ts`): `state`, `stepTo(t)`, `resume()`, `setStage(n, wipe)`, `bench(frames)`.

```
npm run shot -- --stage all --t 12 --size portrait
npm run shot -- --stage 6 --t 8,12,20 --size landscape --bench 1 --live 5
npm run shot -- --stage 6 --wipe 0.5 --wipeFrom 0 --name wipe
```

`npm run play` starts the live game in Chrome, presses real keys and checks steering, braking, pause and the wipe.

Images go to `shots/`, which git ignores. The script exits with 1 on any console error and prints the GPU it used; it warns if that is a software renderer.
