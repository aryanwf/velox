# Handover: highway map

`?track=varnmoor`, `&weather=cloudyNight|clearNight|dusk|day`. Code in `src/world/highway/`, tests in `tests/highway/`, issue #67.

**How it works**
- Closed route, built once for the whole lap: `lapStrip.ts` (surfaces along the road), `lapProps.ts` (things that stand there, in blocks of 256 m). Driving only changes what is drawn.
- `section.ts` has everything across the road. `ground.ts` `createGroundAt` is the one source for ground height; use it for anything that stands beside the road.
- `glsl.ts` works out lamps, car lights and the tunnel for all materials here. They ignore render's real lights; `lamps.ts` lights cars and trees only.
- `ramps.ts` finds junctions from the `ramp()` pairs in `tracks.ts`. `landmarks.ts` has the river bridge (5.0 km) and the tunnel (8.8 km) at fixed distances: move them when the route changes.
- `forest.ts` uses Snow's trees with its own drawing; `oncoming.ts` is scenery without physics.

**Traps**
- `track.edge(s, 1)` moves with the lanes; `rightMost` is with all five open.
- `y` is the height above the road at the same place. Level things (the river) must subtract the height of the road.
- 'rigid' things follow a bend only as a whole. Far from the road, place them only beside straights.
- Pages with `t=` skip the shader warm-up: do not measure loading with them.
- Single measurements vary by 2 ms on this laptop. Compare production builds, alternating, in one session.

**Open**
- #127: pause just after loading, in about one load in five. Leave it for now.
- Lorry with trailer, coach and pickup from Vehicles, also for `oncoming.ts`, whose cars are plain boxes.
- Speed cameras and pursuit spots for #115: ask Gameplay what the map has to provide.
- Snowfall is requested in `light.ts` and not drawn yet.
