# Architecture

How the game fits together, and what the teams may rely on. The game is a racer with road cars on three maps: the city at night, a motorway in winter and a snow stage. The look of the city is in [ART_BIBLE.md](ART_BIBLE.md); how we ship is in [CONTRIBUTING.md](../CONTRIBUTING.md). Types quoted here live in `src/core/`; if this file and the code disagree, the code is right and this file needs a PR.

## Renderer: WebGL2

We use Three.js 0.188 `WebGLRenderer` with our own pass chain in `src/render/pipeline.ts`.

- **We control every pass.** The mirror, the lamp glow, motion blur and the grade are written for wet roads at speed.
- **No compute shaders are needed.** The light in the air is solved in closed form per pixel.
- **Screenshots and checks stay simple.** Installed Chrome runs WebGL2 on the real GPU in headless mode, and shader errors reach the console, where `npm run shot` catches them.
- **Cost:** particles have to be animated in vertex shaders, and three.js puts its newest work into WebGPU. Moving later would mean rewriting `surfaces.ts`, `pipeline.ts` and every custom shader.

WebGPU was not benchmarked. This is a judgement about risk, not a measured result.

## File ownership

| Path | Owner | Exports |
|---|---|---|
| `src/world/`, except the map folders below | City | `createWorld(ctx): WorldModule` |
| `src/world/highway/` | Highway | the same |
| `src/world/snow/` | Snow | the same |
| `src/vehicles/` | Vehicles | `createVehicles(ctx): VehiclesModule` |
| `src/render/` | Graphics | `createRender(canvas, params, wetness): RenderModule`, `QUALITY_PRESETS` |
| `src/game/` | Gameplay | `createGame(ctx): GameModule` |
| `src/ui/` | UI | `createUi(ctx, root, game.ui, vehicles, preferences, gpu, online): UiModule`: HUD, menus, garage, settings |
| `src/net/` | Multiplayer | protocol, `Session`, `RoomLink`, `createOnline`: the browser's side of a race room; imports `src/core/` only |
| `server/` | Multiplayer | `Room`: the race room itself, and the Cloudflare code that runs it; imports `src/core/` and `src/net/` |
| `src/core/`, `src/main.ts`, `src/benchmark/`, `scripts/`, `index.html`, config files | Foundation | shared types and services |

- Teams import from `src/core/` and their own folder only, never from each other. `main.ts` connects the modules.
- A change to `src/core/` goes in its own small PR, so that other teams see it. Adding is fine; renaming or changing meaning needs agreement from the teams that use it.
- Team tests go in `tests/<team>/`. Gameplay also updates `scripts/play.mjs` when the controls or menus change.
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
- `src/core/inView.ts` draws the city's pools and the cars only up to the last instance that a camera can see. A part that its shader moves or widens gets no view (`new Pool(…)` without one), so that all of it is drawn. A car and all that it carries stays within `TRAFFIC_REACH` or `RIVAL_REACH` of the point where its instance matrix puts it.
- `material.clone()` drops the placement and the wetness, because three.js does not copy shader hooks. Ask `ctx.surfaces` for a second material instead.
- For shadows, give the mesh `customDepthMaterial = ctx.surfaces.bend(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), placement)`. It uses the same code, so shadow and object agree.
- **Sky, sun and far hills:** `space.heading` and `space.height` are the direction and height of the road at the player on the map. When drawn, height 0 is the centre line at the player, so a lake at height `h` lies at `h - space.height`.
- The frame turns with the player. Anything that compares two moments (motion blur, temporal smoothing) must turn by `space.curvature` times the distance driven.

## City streets

From `ROAD` in `src/core/config.ts`. Other maps have their own widths: ask the track, not `ROAD`.

| | Metres |
|---|---|
| Lanes | 3, one way, centres at x = -4, 0, 4 |
| Kerb face | x = ±6.5 |
| Kerb height | 0.15 |
| Pavement | 3.5 wide, to x = ±10 |
| Building fronts | \|x\| ≥ 10 |
| Clearance under anything crossing the road | 5.5 |

City roads are level, which their mirror needs.

## Tracks

`src/core/track.ts` defines a route by its curvature, and `src/core/tracks.ts` lists the routes. The simulation, the shaders and the camera all read the same curve.

- A position is `s` along the centre line and `x` to the right of it, as before. **Curvature is in 1/m, and + turns right.** `s` keeps growing over laps; `track.wrap(s)`, `track.lap(s)` and `track.chunk(index)` give the place within the lap.
- A definition is a list of segments: length, radius, ease (metres to turn into the bend), district and kerb distance. For a circuit the straights are adjusted until the ends meet and the lap is a whole number of chunks, so lengths need only be roughly right. A layout that cannot close throws.
- **Driving on a bend.** `ds/dt = speed * track.progress(s, x)`, because the inside of a bend is shorter. While the road turns by `w = curvature * ds/dt`, a car that goes straight sees its `yaw` grow by `w` per second, its `vx` change by `-w * speed` and its `speed` by `+w * vx`.
- `track.surface(s, x, out, water)` gives height, normal, kind of surface, water and curvature for one wheel, and `track.height(s, x)` the height alone. `SURFACES` lists the kinds, from dry asphalt to deep snow. Their grip is in Gameplay's tyre model.
- **Height and banking** are per segment: `climb` in metres, `bank` in radians, + lowering the right side. The city uses neither. In content, `y` is the height above the road at that `s` and `x`, banking included. What stands beside the road rises and falls with it but stays upright.
- **Lanes.** `track.lanes(s)` gives the open ones, `track.edge(s, side)` the edges of the road, `track.oncomingLanes()` the other carriageway. Do not read `ROAD.lanes` outside City. Ramps are scenery: a route does not branch.
- **Beside the road.** `track.runoff` is how far a car can leave the road before it meets something solid.
- **Distances between cars.** `s` is measured along the centre line, so in a bend it is not the distance between two cars: at an offset of 4 m in an 18 m bend it is 22 % off. `track.relative(a, b, out)` gives the true position of `b` seen from `a`, over any number of laps. `collideOn` in `src/game/contact.ts` uses it.
- `track.corners`, `track.checkpoints` and `track.gridSlot(n)` serve race logic, markers and AI.
- **There is one racing line**, `racingLine(track)` in `src/core/racingLine.ts`, for AI racers, the braking assist and the rubber on the road: `offset(s)`, `curvature(s)`, `speed(s)` and `braking(s, speed)`. `line.for(car)` gives the speeds of another car.
- `track.room(s, side)` is how far from the centre line content may reach before it meets the centre of a bend or another part of the route. Keep buildings within it.

### Beside the motorway

`src/core/motorway.ts` says what lies beyond the solid lines of a `highway` track, for Gameplay and the map alike. It follows from the track alone, so it is the same in every run and lap and keeps no state.

- **Grit.** `gritShare(track, s, x, halfWidth)` is how far a car is in it, 0..1, from how far its side reaches over a solid line (`track.line(s, side)`). Gameplay takes grip, speed and engine power from it (`car/ground.ts`), alike on all four wheels, and much sooner beside the median, where no obstacle stands; beyond the lines nothing is scored.
- **Obstacles.** `shoulderSites(track)` lists broken-down vehicles and works on the outer shoulder, clear of the lanes, ramps, tunnel, speed cameras and the start. Vehicles, and at works the arrow board, are bodies that no impulse moves (`game/shoulder.ts`); drivers see a broken-down vehicle, or a works zone as a whole, as something standing, once somebody heads out there, while cameras keep clear of the solid parts only. The map draws them, and the vehicles are at the head of `WorldModule.parked` with `hazard` set.
- **Cones** give way (`src/core/cones.ts`). Nothing simulates them: `SimState.cones` holds a record per knock (cone, lap, time, start velocity) in a fixed ring, and `conePose` gives where the cone is at any later time, so rewind and replay only have to choose the records and the time. A cone is standing for a car while there is no record of it for that car's lap. `game:cone` tells sound and controller, and `highway/looseCones.ts` writes over the knocked ones among the standing instances.

Limits: the road must stay below half the radius of every bend, so a 6.5 m kerb needs a radius of more than 13 m. Parts of a route need at least 24 m between centre lines. Both are checked in `tests/track.test.ts` for every listed track.

### Districts

`src/world/districts.ts` decides what stands beside a city street: downtown, tunnel, elevated road or industry. The Boulevard runs through all of them in a fixed order, twice per lap. Every other city track names its districts in its segments.

- The road keeps its width, height and lanes everywhere. Tunnel walls stand at |x| = 7.7, closer than the building line. On the elevated road the city beside it lies 13 m lower.
- `ctx.uniforms.uShelter` holds the render-z range of the tunnel in view. Rain skips it; use it for anything else that should stop under a roof.

### The tracks we have

| Id | Map | Length | Character |
|---|---|---|---|
| `boulevard` | city | 9664 m | long streets, the default |
| `lantern-mile` | city | 2304 m | flowing |
| `copperyard` | city | 1600 m | street corners down to 17 m |
| `ringway` | city | 6592 m | fast; elevated road and tunnel |
| `varnmoor` | highway | 21376 m | motorway, up to five lanes, no bend tighter than 900 m |
| `whitepine` | snow | 3904 m | point to point, with climbs, banked bends and a frozen lake |
| `proving` | city | 1600 m | for development: one bend of each kind |

## Maps

A track names its map: `city`, `snow` or `highway` (`MapId` in `src/core/track.ts`). `main.ts` loads only the map the track needs, from the `MAPS` table.

- A map folder must not import from another one. Shared helpers go to `src/world/shared/`.
- Changing to a track on another map reloads the page. `WorldModule.dispose` is there for unloading without that: it must free every geometry, texture and material it made, and remove its lights.
- Set `drawDistance` on the world if the map ends elsewhere than `quality.drawDistance`.
- Render height 0 is the height of the centre line at the player, so the world sinks as the car climbs.

## Downloads

`src/core/download.ts` downloads every `.glb`, `.webp`, `.ktx2` and `.bin` file under `src/` before the game is loaded, and keeps them in Cache Storage under their content hash. The list is made at build time (`virtual:game-files` in `vite.config.ts`), so a new file needs nothing but its usual import. Later visits download only what has changed. Sounds are synthesised, so there are none to download. The music too: its tracks are written down as chords and patterns in `src/game/audio/tracks/`, and `sequencer.ts` puts their notes on the audio clock a second ahead.

The build also works out every track's racing lines (`src/core/bakedLines.ts`) and adds a file of them per track to that list, so a start need not search for them. `main.ts` reads the one it needs; where there is none, as on the development server and in tests, `RacingLine` finds the line itself. The build runs in Node, whose sine and cosine differ from a browser's in the last bit now and then, so the file and a line found in a browser can differ by a few millionths of a metre.

Read such a file through a three.js loader, or through `fetch(fileUrl(url))`, and have it read before `main.ts` has finished loading: afterwards `releaseFiles()` lets go of the copies in memory. A file that is read later is taken with `holdFile(url)` while the game loads, as the car models are.

### Opening without a connection

The graphics are kept by the page; the page itself and its code are kept by a service worker, which the build writes out as `sw.js` from `src/core/offlineWorker.js`, with every file of the build but the graphics and `licences.txt`, each with its hash. `boot.ts` registers it once the game has loaded; the development server never does, and neither does the release folder.

- **The network is always asked first.** The copy answers only when no answer comes at all, so with a connection a player gets what they would get without the worker. An error from the server is passed on, and a slow connection is waited for.
- It answers for the game's own page, with any query but `?benchmark`, and for the files of its list. `/room/`, the graphics, other addresses and anything but `GET` are left to the browser.
- A copy is all of its build or nothing: every file's bytes are checked against its hash, so a half published release or the sign-in page of a public network is not kept.
- **An older game is never offered once a newer one has run**, since it could not read the newer one's saved game, or would write over it. Each build has a name in `<meta name="velox-build">`. The worker notes the name on every page that arrives and `src/core/offline.ts` on every page that runs, and only the copy of that name is offered. The worker reads this from releases newer than itself, so keep the tag as it is. After a release has been taken back, the name is that of the earlier one again. Back, Forward and a restored tab can show an old page out of the browser's memory, so such a page is noted only if its build has never been seen.
- It writes only to caches that start with `nsr-shell-`. The saved game and `nsr-files` are not its business; offline, a graphics file that has gone ends in the usual message.

`npm run offline:check` tries all of this in Chrome with real releases on one address. How to take the copy away again: [DEVELOPMENT.md](DEVELOPMENT.md).

## Nothing new during a race

Shapes and pictures go to the graphics card when they are first drawn, and shaders are built then. Render therefore draws everything once into one pixel before the first picture, whether it is visible or not, and again after `scene:changed` (`src/render/allShown.ts`).

- **`userData.cold = true`** on an object leaves it and all that hangs on it out. That is how only the chosen map and cars take up graphics memory: the player's other cars, opponents that are not in the field and the garage are cold.
- Whoever takes a cold object into use clears the flag and emits `scene:changed`. Dispose what goes cold.
- Allocate render targets and use each pass material once in a `warm()` method, so that none waits for the first drive.
- The resolution may change in any frame, so **buffers keep the size of the full resolution** and a lower step draws into a part of them (`DrawnPart` in `src/render/drawnSize.ts`). `uResolution` is that part. A pass that reads such a buffer by a place in the picture goes through `inUse(uv)` from `drawnGlsl()`, or it reads what is left over from sharper frames; one that reads by pixel uses `texelFetch`. The road mirror alone has a buffer for every step, for its mipmaps. Graphics memory is not given back at a lower step.
- The full resolution is the quality level's share of the canvas, or 75 % per side where the picture is capped (below). A step is a share of that, never below half of the canvas per side (`src/render/drawnSize.ts`). A capped or lowered picture that is smaller than the canvas is enlarged by the sharpening pass (`src/render/upscale.ts`) in place of edge smoothing alone. Both read the same buffer, and both are built in `warm()`.
- Check with `node scripts/gpu-count.mjs`: during a race it should count no new textures, buffers, targets or programs, and with `node scripts/step-count.mjs` that changing the resolution creates none either. `NSR_SOFTWARE=1` runs it without a graphics card.

## Little garbage while driving

Memory that is thrown away has to be collected, and collections show as hitches. `node scripts/alloc-count.mjs` drives a race and reports the bytes allocated per frame and simulation step, by function, and the collections per minute; `NSR_SOFTWARE=1` runs it without a graphics card. In code that runs for every car or step, do not build arrays, objects or closures, and copy sample objects field by field (`Object.assign` allocates every number anew). Where an object is written over instead, check that no caller keeps it, and keep it out of the fields of the simulation, which rewind and replay copy.

## Frame order

```
FixedClock   game.step(1/120 s), zero or more times
RoadSpace    recentre, then follow
World        world.update(frame)
Vehicles     vehicles.update(frame)
Game         game.update(frame)     camera, audio
UI           ui.update(frame)       writes to the page only what changed
Render       render.render(frame)
```

- `game.step` is the only place where game state changes. It must not touch the DOM, three.js or the clock.
- Everything else reads `frame.sim` and interpolates vehicles with `lerpState(v, frame.alpha)`.
- Animate from `frame.time`. `frame.dt` is 0 when frozen and can be many seconds after `stepTo`, so do not integrate with it.
- **Never use `Math.random()`, `Date` or `performance.now()`** for anything visible. Use `ctx.rng.fork('my-label', index)`: a fork does not depend on how often other code drew numbers.
- `frame.time` keeps running while the game is paused, so rain goes on falling. `sim.time` stops.
- **Hidden objects get no matrices.** Render works out those of what is shown, once, just before drawing (`render/shownMatrices.ts`). Set `visible` before `render.render`, and call `updateWorldMatrix(true, false)` before you read the matrix of an object that may be hidden.
- **The instance data of traffic and opponents** is written through `vehicles/trackedAttribute.ts`, which sends only what changed. Where an update range covers only what changed, it has to keep older changes until they are sent: a mesh that is not drawn is not uploaded.

## Building the world

The city is built in chunks around the player; the highway is built once for the whole lap.

- A chunk is 64 m (`CHUNK_LENGTH`). Chunk `i` covers `s` from `64 i` to `64 (i + 1)`. Its content depends on the seed and `track.chunk(i)` alone, so every lap shows the same street.
- The pool of chunks has a fixed size, set by the draw distance. Driving refills at most one chunk per frame; a restart or `stepTo` refills all of them in one frame. Keep filling one under 2 ms.
- The highway's things that stand along the road (`highway/lapProps.ts`) are drawn in one go for all the blocks in view, and their places sent to the graphics card again only when a block comes or goes. Strips that share a material and a step are one `LapStrip` with several plans.
- Draw random numbers in the same order at every `propDensity`: roll first, then decide whether to place. Otherwise each quality preset gets a different city.
- Allocate at start-up and reuse. Modules, materials and emitters live as long as the page, and changing the quality preset reloads it. Anything you do create while driving, you must also `dispose()`.

## Layers

Give each mesh one layer with `mesh.layers.set(...)`; children do not inherit it.

| `LAYER` | For | In the mirror |
|---|---|---|
| `SHARED`, `DETAIL` | anything that should be reflected | yes |
| `DETAIL_NO_REFLECT` | small or low props | no |
| `GROUND` | road and pavement | no |
| `FX` | effects | no |
| `REFLECTION_ONLY` | simpler stand-ins for the mirror | only there |

**Development looks.** Development builds can still show the steps from flat boxes to the finished city, with `?stage=0` to `5` and a dividing line between two of them. Players and all other maps only have the finished picture, which the code calls stage 6. New work does not need to support the others: use the layers above and one material. `FLAT`, `STAGE1`, `FULL` and `ctx.stageMaterials` exist only for them.

## Light and air per map

The city's look lives in `src/render/looks.ts`. Any other map describes its own in a `MapEnvironment` (`src/core/environment.ts`): sun, sky light, fog, exposure, grade, shadows, rain or snow, wetness, night and mirror height. `createEnvironment({...})` fills in a clear day.

- `render.setEnvironment(env)` once, before the first frame. After that the map changes the object in place in `update()`.
- `shadows` is read once, at the first frame. The rest may change every frame.
- Everything in it works except falling snow: `precipitation.kind` accepts `'snow'`, but render draws only rain.

## Materials

```ts
ctx.surfaces.standard(params, wet, extension, placement)   // wet: 'road' | 'surface' | 'none'
ctx.surfaces.bend(material, placement)                    // any other built-in material
```

- `'road'` gets puddles and the planar reflection. Use it only for the road itself, on `LAYER.GROUND`.
- `'surface'` gets darker and glossier in the wet. `'none'` ignores wetness.
- Do not set `onBeforeCompile` on these materials: it would replace ours. Pass a `SurfaceExtension` (`src/core/types.ts`) to add your own shader code, for example an atlas lookup per instance. `uTime`, `uWetness`, `uRipple`, `uRoadRoughness`, `uEmissiveScale`, `vNsrStraight`, `vNsrWorld` and `vNsrTurn` are already declared in the fragment shader, and `uPath` and `uPathZ` in the vertex shader; do not declare them again.
- Give an instanced mesh its `instanceColor` before the first frame. One that appears later recompiles the material.
- Vertex and instance colours also tint `emissive`, so one instanced mesh can hold signs of many colours.

## Bloom and light

**Bloom** has no registration. It picks up any pixel brighter than 1.0 before tone mapping, so `emissive × emissiveIntensity` decides. Starting points: window 1–2, sign 2–4, car light 4–8, lamp 8–12. Emissive surfaces follow the `night` of the map.

**Light on other objects and volumetric glow** come from registered emitters:

```ts
const lamp = ctx.lights.add({ kind: 'lamp', position, color, intensity, range, volumetric, priority, enabled });
lamp.position.z = ctx.space.toZ(s);   // the owner keeps it up to date
```

- Never add a three.js light to the scene. Changing the number of lights recompiles every shader.
- Render gives a fixed pool of real lights to the strongest emitters near the camera, and draws glow for the strongest with `volumetric > 0`. The pool sizes are in the quality preset.
- The real-light pool is small (4 at `low`, 8 at `high`). Traffic must not register one light per car: use emissive surfaces and reflections instead.
- Emitters are cheap, but register groups: one per lamp or large sign, none per window.

## Reflections and lights on vehicles

- `nsrStreet(dir, rough)` is available in the fragment shader of every `ctx.surfaces.standard` material. It returns the real street in that direction (a cube map around the player, projected onto the walls) and 1 in alpha, or 0 where there is none, as in the garage. Use it for paint and glass; `rough` 0 is a mirror.
- Headlight pools and the red glow behind each car are drawn by render for the player and the five nearest vehicles, from `VehicleState.brake` and `uNight`. Do not add emitters for them. The pools follow `uNight`; the red glow does not.
- Give vehicle materials `ownLights: true` in their `SurfaceExtension`: their emissive parts then shine by day too. Everything else emissive goes off with the street lamps.
- Contact shade under bodies and tyres comes from `VehicleSpec` too: size, ground clearance and wheel positions.

## Tyre tracks

`uTyreTracks` remembers where every car's tyres went, over 20 m across and 128 m along the road. In a standard surface, `nsrTracks(vNsrStraight.xz)` returns the depth pressed into snow, the place across the tyre, rubber from sliding, and water pushed aside, each 0..1. What a tyre leaves depends on `track.surface().kind`. The city road already uses rubber and water. Do not draw tracks yourself. Only the rows of the picture that changed are sent to the graphics card, so code in `render/tyreTracks.ts` that writes a row has to mark it.

## Reflections and wetness

- The mirror is a second render of the scene, seen from below the road, at `quality.reflectionScale` of the screen size. **Everything reflected is drawn twice.** Put small or low props on `DETAIL_NO_REFLECT`.
- **It is one level plane.** On a road that leans, or lies above or below that plane, the image would show the wrong place, so the road shader fades it out: from a slope of 0.3 % on, gone at 1.5 %, and from 3 cm off the plane, gone at 12 cm. There, wet asphalt shows the highlights of the lights near it instead. A map without level wet ground should set `mirrorY` to null, which also saves the second render. A map that only sets it along the way also sets `mirrorAhead`, so that the mirrors are made while loading.
- The mirror has no clipping plane: a reflected mesh that reaches below the plane can cover the reflection. Keep it above.
- A mesh can say what the mirror and the street cube may draw instead of it: a simpler material, another geometry, or nothing (`userData.standIn`, `src/core/standIns.ts`). Only the option `simple` on trial uses this. `ctx.surfaces.plain` gives a surface with diffuse light only for it.
- There is one puddle map (`ctx.wetness`), a 32 m tile. Shaders sample `uPuddleMap` at straight world `xz / 32`; the simulation calls `ctx.wetness.puddleAt(x, s)`. Both read the same data, so spray and grip match what is on screen.
- `uWetness` is the overall amount, 0 on a dry map.

## Vehicles

**Everything drives on wheels.** `VehicleSpec` in `src/core/vehicleSpecs.ts` gives length, width, height, ground clearance, wheels, wheelbase, track, mass and centre of gravity. Gameplay uses it for physics and hit boxes, and Vehicles builds models that fit. `PLAYER_SPECS` has one entry per playable car; `HERO_SPEC` is the first car, the Tessark 31. `pods`, `thrusters` and `hoverHeight` are left from the hovercars and go once nobody reads them.

- Gameplay publishes one `WheelState` per wheel on `PlayerState.wheels`: steer, spin, travel, camber, slip, load and brake heat. It also sets `reversing` and `exhaustFlame`.
- `PlayerState` also carries `steer`, `throttle`, `brake`, `slip`, `handbrake` and `damageFlash` for animation. `pods`, `podSteer`, `thrust` and `boost` are left from the hovercars: do not build on them.
- Every vehicle, traffic included, carries `roll`, `pitch` and `bob`. Apply them as `rotation.set(pitch, yaw, -roll, 'YXZ')`.
- `TrafficCarState.type` indexes `TRAFFIC_SPECS`. `type` and `variant` change when a car is recycled, so read them every frame.
- Traffic is instanced per type: draw calls must not grow with the number of cars.
- **A new kind of traffic need not have a model or draw calls of its own.** It can be a style of another type's body (`STYLES` in `vehicles/traffic.ts`): the two share their instanced meshes. What a style adds in shape is built in code (`vehicles/trafficParts.ts`), appended to the body at load time and folded away on every other style by the vertex shader; what it only paints, such as a chequered band or rust, is in `vehicles/trafficMaterial.ts`. The names and pictures of made-up firms on lorries, box trucks, vans and buses are drawn at load into the number plates' texture (`vehicles/liveries.ts`) and laid on flat sides by the same shader: no file, no extra texture or draw call. Every instance of the body pays for the vertices of all its parts, so keep them lean. A type still needs its spec, paint, weights and its shares of the oncoming lanes.
- `VehicleConfig` (`src/core/vehicleConfig.ts`) is how a car looks: paint, lights, wear, livery, number and parts. It is plain JSON. Save it as is, load it through `parseVehicleConfig`, show it with `vehicles.applyConfig(config)`. `PART_CATALOG` lists the options with labels for the garage UI.
- `vehicles.attachPoint(name, out)` gives exhausts, wheels, lamps, spark points and the driver's eyes (`cockpit`) on the moving body. The curve does not move anything this close to the player.
- Gameplay sets `damage` on every vehicle, and `indicator`, `hazard`, `flash` and `wrecked` on traffic. Heave is `bob`. Brake lights of traffic are drawn on or off.
- The player and rivals also carry `hits`, where the car was struck: six values, front, side and rear, left and right. `vehicles/damage.ts` turns them into dents in the shaders, after splitting long flank triangles once per model. The model's own triangles and the split ones share one index, and a car draws the split ones only once it has been hit (`showDents`; rivals of one model are split together). `?hits=1,0.5,0,0,0,0` sets them for screenshots. A replay records them.
- **Cars are unpacked as they are needed.** A start reads the stock car, the one in the garage and those of a race chosen on the page before; the rest follow one at a time while no run is on screen (`unpackRest`). Whatever asks for a car that is not there yet jumps the queue: `applyConfig` keeps the car before on screen until it has come, and a race outside a room stands still while `vehicles.loading`. Build a car's parts in `adding()` of `vehicles/rivals.ts` and in `add()` of `vehicles/hero.ts`, never for all cars at the start.
- **Wheels of the playable cars** are chosen per car: rim design, rim size, tyres (`parts`) and the colours of rims and calipers (`wheelPaint`). No file is added: `vehicles/wheelShapes.ts` lends a car another car's factory rim by scaling it (the radius of each rim is listed there, as the Blender scripts have it), and makes the larger size by moving points out from the axle, with the tyre's outer radius and width unchanged. Shapes keep the attributes of the file, are made when chosen and only the chosen ones are on the graphics card. The player's car has one rim and one tyre mesh to a corner, whatever is chosen. Rivals have one batch per car model and choice, so a field on factory wheels costs no more draws; every further choice among cars of one model adds 2 draws for each distance level its cars are in (up to 4 in the main view, with such cars both within and beyond 20 m), 2 in the mirror and 2 in each shadow cascade, and 4 while one of them is see-through. Tyres here are looks only: grip comes from the tyre kits.
- **Other looks** cost no draw and no shader: window film, headlamp and cabin colours are paint values; underglow and the headlamps' light on the road are two more uniforms of the road's shader (`render/vehicleLights.ts`). Ride height is looks only: the whole car goes down by `RIDE_DROP`, the wheels back up by `wheelRise`, which stops where the factory arch does, and the mounted cameras go down with it.
- **Spoilers** (`parts.spoiler`) other than the factory's are built in code, not loaded: `vehicles/spoilers.ts` lofts a lip, a ducktail and two wings, and `vehicles/spoilerFits.ts` holds their sizes and each car's deck, measured once and held against the files by a test. A new shape or car needs its numbers there; `SPOILERS_LEFT_OUT` in `core/vehicleConfig.ts` says which car goes without which design. Their triangles carry one stand-in paint zone that the vertex shader turns into body colour, black or carbon (`spoilerFinish`), so a finish costs no shape and no draw. The models have the shade under their own spoiler baked into the deck; `shadeOf` lifts it while that part is off. The player's car has one mesh for whichever design is chosen (and one in the mirror's copy). A rival with another spoiler than the factory's, or none, has a body of its own for it, built when first wanted from meshes noted at the start, since the player's car takes the models apart; it adds draws only while two bodies of one model are out.
- **Body kit** (`parts.frontBumper`, `sideSkirts`) is built the same way by `vehicles/bodyKit.ts` from the numbers in `vehicles/bodyKitFits.ts`: a lip or a splitter and two side skirts, added beside the factory's parts and never instead of them. `KIT_LEFT_OUT` in `core/vehicleConfig.ts` says which car goes without which, and all of them share one finish (`kitFinish`, a second stand-in zone). A test holds every shape against the model files: no factory part may come through it, and no hook or guard plate may stand out ahead of it. On the player's car each slot has one mesh, merged with what it hangs beside, so there is no further draw; named `frontBumper_kit`, the front part comes loose with its bumper, which drops no less far for it. A rival's body is keyed on everything that changes its shape, spoiler and kit together, so it adds draws only while two bodies of one model are out.
- Traffic wheels are instanced per wheel design, spun by the distance driven and steered by the turn rate. Beyond 20 m they are part of the body model and stand still.
- `vehicles.garage` is the showroom: `enter()`, `exit()`, `orbit(yaw, pitch, distance)` and `sit(yaw, pitch)` for a look round from the driver's seat. It is a room 400 m beside the street, drawn by the normal pipeline. `main.ts` calls `aim(camera)` after the game has placed the camera. `?garage=yaw,pitch,distance` opens it for screenshots, as in `node tools/showroom.mjs name "2.5,0.2,6.2"`.

### The player's car has wheels

The physics are those of a car on four tyres (`src/game/car/`), with sizes, weight and centre of gravity from `PLAYER_SPECS`.

- `PlayerState.wheels` is live. `rpm`, `redline` and `gear` are for the dashboard and sound.
- Meshes of the model that share a material, a layer and the node they move with are drawn as one (`vehicles/mergedParts.ts`), for example rim, tyre and disc, or the body and the parts that rest on it. It is made again only when the chosen parts or their shapes change. A part that can come loose has to be named after its slot (`mayLoosen`), so that it is drawn apart once it does. A mesh that moves by itself needs a node of its own.
- **From behind it is drawn lighter.** Before its first frame a car gets, behind each painted shape's triangles in the same index, a list that leaves the model's by at most 1.5 mm (`vehicles/lightShapes.ts`; glass, lettering and the steering wheel stay as they are), split for dents like the other. `vehicles/drivingView.ts` picks a mesh's list, or none where its bounds lie outside the view, for the camera of each draw and puts it back after it: only while driving and from more than 2 m away. Nothing is made or uploaded for it then. A new painted part is covered if it hangs on the car with the body material.
- `bob`, `roll` and `pitch` move the body; the wheels stay on the road by `travel`.
- The car asks a `Surface` (`src/game/car/car.ts`) for height, ground, curvature, slope, bank and dip at `x` and `s`. Ground kinds and tyre compounds are in `src/game/car/ground.ts`.

## Traffic

`src/game/traffic.ts` drives it, in the city and on the motorway; online races have none. Everything is decided by the seed and the simulation, without new objects per step.

- **Who is at the wheel** is a table in `src/game/drivers.ts`: a character (speeds, distance kept, how readily it changes lanes, how long it signals, manners) and, by vehicle name, the shares in which vehicles get them. A car keeps its character until it is recycled. A new vehicle needs a row of shares, a new way of driving a row of characters. Cars 0 and 1 are the pair that race each other, on roads with at least 8 cars.
- **Fairness.** Every move is announced: indicator before a lane change, brake lights, and hazard lights before something that stands. Nobody moves into a lane that somebody much faster reaches within the signal and the change. A driver makes way only with time for both; otherwise it holds its lane. `makeRoom` and `closesRoad` keep a line open past any group, whoever is in it.
- **Coming and going.** Cars appear beyond `Flow.spawn` ahead of the player, or from behind a slow one, in groups with open road between, and not just in front of an opponent. Far ahead they do not run away from a slow player.
- **Police chases.** Every driver moves out of the way of a patrol car (`Traffic.sirens`) with the same care. While one is out, nobody makes way for the car on the run, and only drivers behind it make way for the blue lights, so that the way is not cleared for it.
- A patrol car does not shove a car that is off the throttle, nearly stopped or facing backwards: it pulls up short or waits in front (`Pilot.holding`). Below Sharp an arrest takes longer and none comes at the start of a chase (`modes/pursuit.ts`).
- A traffic car's state, its driver included, is part of rewind; indicator, hazard and flash are recorded for replays.

## Camera and framing

Horizon at 42.5 % from the top, in portrait and landscape. The camera is owned by Gameplay and is a pure function of simulation state, so a stepped frame looks like a live one. Any smoothing belongs in `game.step`.

Anything that should grow with speed (blur, rain streaks, wind) reads `sim.feel`, not `player.speed`, so that it all changes together: `feel.speed` 0..1, `feel.boost` 0..1, `feel.accel` -1..1.

## UI

`src/core/ui.ts` is the contract between Gameplay and UI.

- Gameplay keeps `game.ui.view` up to date, changing it in place. UI reads it once per frame and asks for things only through `game.ui.actions`.
- **A null or empty part of the view is not drawn.** A mode with laps sets `session.lap`; when the economy ships, `garage.credits` becomes a number. No UI change is needed.
- `SHIPPED` in the same file lists systems that UI cannot detect, such as motion blur or liveries. Flip yours in the PR that ships it and its controls appear.
- The state of the game picks the menu: `menu` shows the title, `paused` the pause menu, and a non-null `results` the results. UI alone handles Enter, Escape, the pause key and the gamepad in menus.
- `src/boot.ts` runs first and shows real progress from `src/core/progress.ts`: the download in bytes (see Downloads), then the steps that `main.ts` announces. On the first start of a build with a map and quality, the bar also follows every shader that the graphics driver finishes. Before anything is downloaded, a browser that draws without a graphics chip gets a full screen first (`src/ui/noGpu.ts`), once a visit; scripts answer it beforehand through the session entry of `src/core/noGpu.ts` (`answerNoGpu` in `scripts/browser.mjs`).
- Races: `view.events`, `tracks` and `difficulties` fill the screens before a race, `session.grid` the starting grid, `session.dashboard`, `timing` and `map` the instruments, `results.standings` the final order. Assists, gearbox and camera view are in `ctx.preferences`.
- Ratings run from 0 to 1000 in the classes of `RATING_CLASSES`.
- **Maps in the menus** come from `src/core/maps.ts`: names, the routes offered, and the conditions (weather and light together) a map can really show. The map reads the chosen one from `?weather=` while it loads, so changing it reloads the page like changing the route. A map with `shipped: false` does not appear anywhere. Length, corners and outline are measured on the track.
- The player picks map, route, what to do there, then conditions, car and aids. A question with one answer is not asked.
- Going to another route reloads the page. `src/core/journey.ts` carries the choice across: both sides show the same loading screen with the outline of the route, and UI calls `enter(setup)` on arrival, or `start(modeId)` while `enter` does not exist.
- UI never shows invented data. `?mock=1` fills every part for design work, in development builds only.
- Type, colours, spacing, motion and the tick bank are defined once in `src/ui/ui.css`. Sizes are multiples of `--u`, one pixel at 1600x900.
- The player's choices are in `ctx.preferences` (`src/core/preferences.ts`), one live object. Change it in place and call `savePreferences`; key bindings, volumes, camera effects and stick dead zone follow at once. For blur, drops and resolution also call `usePreferences(ctx.settings, ...)`. The game ignores keys typed into inputs and buttons. Races, cars and credits are saved by Gameplay.
- **The saved game is never lost by being written over** (`src/game/save.ts`). Before every write, and at the start, a stored `nsr-save` that cannot be read or has a higher `version` is copied byte for byte to `nsr-save-kept` (`-2`, `-3`); where there is no room for the copy, it is left as it is. A save that reads well is also kept in `nsr-save-good`, which stands in for one that does not. So a change that an older version would lose raises `SAVE_VERSION`.

## Events

`ctx.bus` carries `game:started`, `game:reset`, `game:crash`, `game:contact`, `game:honk`, `game:nearMiss` and `origin:shift`. Add new ones to `GameEvents` in `src/core/events.ts`.

## Multiplayer

Private rooms for up to eight on the closed city circuits, without traffic or contact. Each browser simulates its own car; the room sets track, seed, grid, clock and start, checks the positions it is told, and decides the finish order. Nothing connects until a player creates or joins a room.

**The menus** drive it through `Online` (`src/core/online.ts`), which `main.ts` gets from `src/net/online.ts`. In `src/ui/`, `roomState.ts` works out from `OnlineView` alone which screen is up and what it says, and `online.ts` is the screens. In a room the room decides the menu, so single player, the garage, photo and replay cannot be reached. The pause key opens a menu over the race without stopping anything; `UiActions.handsOff` then keeps keys and pad from the car. A link `?room=CODE` is taken out of the address by `boot.ts` (`src/core/invite.ts`) and fills in the join screen.

- Plain TypeScript without DOM, three.js or host code. The room has no timers and no clock: every call gets `now`, so tests run whole races in simulated time (`tests/net/`).
- Control messages are JSON, checked on both sides (`src/net/protocol.ts`). A car is 34 bytes, passed on with the sender's slot (`state.ts`). A change to either raises `PROTOCOL_VERSION` or `STATE_VERSION`.
- Other cars are drawn a little in the past, between received states (`remote.ts`). Positions are `s` and `x`, so a car's place needs no extra conversion.
- The room sets how often a car is sent while driving, 10 to 20 times a second (`stateRate`).

**Whoever hosts a `Room`:**

- calls `connect`, `message`, `disconnect` and `alarm` with its clock in ms, sends `output.send`, then closes `output.close`;
- after every message keeps the sender's `attachment(id)` with its socket, and stores `save()` when `output.changed` (never for a car state). A room that is `closed` is deleted from storage and thrown away;
- sets the alarm to `output.deadline` when `storage.getAlarm()` says there is none or a later one, and leaves it otherwise: `alarm()` may come early. After every `alarm()` it asks `getAlarm()` again: compared with a remembered value, an alarm that rang early would be lost;
- on waking passes the record and the attachments of **open** sockets only to the constructor, and closes sockets that have none;
- hands `takeUsage()` to a daily budget, then keeps every attachment again and stores `save()`. `shutdown('limit', now)` ends a room when the budget is used up.

Stored rows are limited per day, so the room changes its record and deadline only for real changes, and allows about 30 changes in the lobby a minute.

**The server** (`server/`, Cloudflare, free plan):

- The Worker `nsr-rooms` (`worker/`) hosts one `Room` per room code in a Durable Object, with WebSocket Hibernation. It has no public address. A code without a room stores nothing, not even an alarm.
- A second object keeps the daily budget (`budget.ts`): it grants new rooms, and rooms report what they used every 100 units or so (about 2,000 messages) and on closing. Every row written counts as a unit too. Past 40,000 request units a day (UTC) no room opens, past 60,000 running rooms end with `limit`; 10 rooms at once, 300 a day. These, the allowed origins and the state rate are vars in `wrangler.jsonc`.
- The website passes `/room/<code>` on to it (`pages/`, one Pages Function, bound in production only). `public/_routes.json` keeps every other path a static file, which costs nothing and works when the day's requests are used up.
- It has its own dependencies and typecheck: after the game's `npm ci`, run `npm ci`, `npm run typecheck` and `npm run test:live` in `server/` (the last drives players against `wrangler dev` on this machine).

**Whoever uses a `RoomLink`** (`src/net/link.ts`) creates, joins or resumes with it and uses its `session`, which is a new one after each return over a lost line; `problem` says why it is over (`UNREACHABLE` is the text for never having got in). The server's address is `ROOM_SERVER` in `socket.ts`; for development set `VITE_ROOM_SERVER=ws://127.0.0.1:8787/room/` and run `npm run dev` in `server/`.

**In the game.** `src/core/online.ts` is the whole contract: `OnlineGame` is what Gameplay does for a room (`game.online`), `Online` is what a menu drives. `createOnline` (`src/net/online.ts`) sits between them and `main.ts` connects the three. It opens nothing until `create` or `join` is called.

- A room on another route, weather, time or seed has the page loaded anew; the code and resume token wait in `sessionStorage` (`nsr-room`). The room's seed makes the puddles, so grip is the same for all.
- Everybody drives their model as sold, in their own paint and on their own wheels. The run is a mode of its own (`game/modes/online.ts`): no pause, rewind or replay, and nothing of it reaches the career.
- Other cars are rivals of kind `remote`: placed once per rendered frame for the frame's own time, so `FrameInfo.alpha` does not move them. They touch nothing, are see-through (`opacity`) while they overlap the player's car, and fade out once finished, gone or silent. Their models and paints are prepared in the lobby.
- Over a lost line the car drives on and the room takes it back; only a page loaded anew puts it at `session.you`. A hidden page keeps the session going on a timer, and its car stands.
- To try it on one machine: run `npm run dev` in `server/`, then the game with `VITE_ROOM_SERVER=ws://127.0.0.1:8787/room/`, and choose Online race in two windows. A development build also has `__game.online` for the console: `create(name, look('h7'), { track, laps, weather, time, max })`, `join(code, name, look('muscle'))`, `ready(true)`.
- `node scripts/gpu-count.mjs --online ws://127.0.0.1:8787/room/ --players 8` counts what a race in a room allocates.

## Quality level

A new player's level is picked from what the browser tells about the device (`src/core/autoQuality.ts`): low, medium or high, once for each graphics chip. The table in it is made of estimates. `src/core/slowDrive.ts` watches live driving at a picked level and lowers it by one for the next start when the drawing is what was too slow; nothing raises it. To tell, it leaves out a few pictures on the pause or results screen, at most twice in a page load, since behind the results the cars drive on. The pick is kept in `nsr-auto-quality`, apart from the preferences, so save files do not carry it. A player with anything stored in the browser from before, a script (`navigator.webdriver`) and the benchmark keep their settings, and `?quality=` wins over all of it. On Automatic, a low or mid-range device (`sharpFor`, or one that slow driving has lowered) also has its picture capped at 75 % per side and sharpened, from the first start; Settings, Graphics, Resolution, Full takes that away along with the automatic resolution.

## Budgets

Target: 60 fps at 1920×1080 on the RTX 4070 laptop at quality `high`, which is 16.7 ms per frame. Plan for **10 ms**, which leaves room for slower scenes.

Per frame, **counting the mirror pass**:

| | Draw calls | Triangles | Texture memory |
|---|---|---|---|
| The map | 250 | 900 k | 200 MB |
| Vehicles | 100 | 400 k | 100 MB |
| Graphics (passes, sky, rain) | 50 | 50 k | 200 MB, targets included |
| Reserve | 50 | 150 k | 50 MB |
| **Total** | **450** | **1.5 M** | **550 MB** |

- CPU per frame: the map 1.5 ms, Vehicles 1 ms, Gameplay 1 ms (all steps), Render 3 ms.
- These are planning limits, not measurements. Check yours with `npm run shot -- --bench 1` and put the result in the PR.
- Textures: at most 2048², power of two, with mipmaps, generated from the seed at start-up or CC0 files bundled locally, with source and licence recorded beside them. Start-up under 5 s in total.

## Test hook

URL parameters:

| | |
|---|---|
| `seed=1` | world and traffic |
| `t=12` | step to this second and freeze |
| `autodrive=1` | the game drives |
| `mock=1` | invented values in every display; development builds only |
| `track=proving&start=240` | a track from `src/core/tracks.ts`, and the metres along it at which to start |
| `speed=150` | holds this speed in km/h, to compare stills |
| `tune=1` | sliders for the driving and camera values |
| `benchmark` | three fixed drives, the city one again from the driver's seat, measured (`src/benchmark/`), on a store of its own in place of `localStorage`; also works on the built game. `size=320x180`, `seconds=` and `warmup=` shorten it for testing, and the result says so |
| `trial=scale75,msaa2,probe2,simple` | cheaper ways of drawing on trial (`src/core/trials.ts`), off unless named; works on the built game. `benchmark=compare` measures them against the game as it is (`settle=` also shortens it) |
| `hud=1`, `speed` or `0` | everything, km/h only, nothing |
| `quality=low`, `medium`, `high` or `ultra` | preset |
| `stage=0..6`, `wipe=0.5&wipeFrom=0` | development looks of the city, and a line between two of them; development builds only |

Player settings that apply at once live in `ctx.settings` (`src/core/settings.ts`), and can be set in the URL too:

| | |
|---|---|
| `blur=0..1` | motion blur strength, 0 is off |
| `drops=0` | no raindrops on the lens |
| `dynres=0` | fixed resolution |
| `weather=clear`, `drizzle`, `rain` or `storm` | in the city |
| `time=dusk`, `night` or `dawn` | in the city |

`window.__game` (types in `src/core/debug.ts`): `state`, `stepTo(t)`, `resume()`, `setStage(n, wipe)`, `bench(frames)`.

```
npm run shot -- --t 8,12,20 --bench 1 --live 5
npm run shot -- --track copperyard --start 40 --t 1 --name corner
npm run shot -- --t 12 --size portrait
```

`npm run play` starts the live game in Chrome, presses real keys and checks starting, steering, braking, accelerating, sliding and pause. `npm run ui` steps through menus for screenshots.

Images go to `shots/`, which git ignores. The script exits with 1 on any console error and prints the GPU it used; it warns if that is a software renderer.
