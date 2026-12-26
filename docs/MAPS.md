# Maps

How a second map plugs in next to the city. The first one is the snow rally in `src/world/snow/`. Types: `src/core/map.ts` and `src/core/environment.ts`.

**Status: proposal.** The parts marked with an owner are requests to that team.

## Choosing and loading

- A track names its map (`TrackDefinition.map`), and `?track=<id>` picks the track. The map follows from it.
- `main.ts` imports only the map it needs (**Foundation**):

  ```ts
  const maps: Partial<Record<MapId, () => Promise<MapEntry>>> = {
    city: () => import('./world'),
    snow: () => import('./world/snow'),
  };
  ```

  The build then puts each map in its own file. City textures load at the top of `src/world/index.ts`, so a static import would fetch them on the snow map as well.
- **Changing map reloads the page** with a different `track`. Nothing in the game is ever torn down, so this is the only way to be sure that the city's memory is really free. The loading screen covers it, and saved choices survive.
- City-only services stay off when the map does not ask for them: rain, splashes, puddles, flyers, traffic lights, lens drops (**Graphics**, **Vehicles**).

## What render takes from the map

`MapModule.environment` is null for the city, and render keeps its stage looks. Otherwise `main.ts` passes it to `render.setEnvironment` once, the map changes it in `update()`, and render reads it in the same frame (**Graphics**):

| Field | Render does |
|---|---|
| `sky` | hides its gradient dome |
| `light`, `skyTurn` | `scene.environment`, with its rotation |
| `sun` | sets the directional light |
| `shadows` | cascaded shadow maps from the sun; none are allocated when null |
| `fog` | density, colour, and a tint towards the sun |
| `exposure`, `grade` | picks the curve in the output pass |
| `mirrorY` | height of the mirror plane; null skips the mirror pass |
| `precipitation`, `wetness` | rain or snow, and how much; wetness is 0 on snow |

Stages 0 to 5 belong to the city. A map with an environment always shows the final look.

### Shadows

Vertices are moved along the road in the vertex shader, so the shadow pass must move them in the same way, and so must the lookup. Two things are needed:

1. The placement code as one shared GLSL function, also used by a depth material for shadow casters (**Foundation**, then **Graphics**).
2. In the receiving shader, `worldPosition` has to be the placed position before `shadowmap_vertex`.

Only layers `SHARED`, `DETAIL` and `FULL` cast. Snow ground receives and does not cast, apart from the banks.

## The frame turns with the car

In Foundation's track design, forward stays -Z at the player and the road curves away ahead. Everything fixed to the world far away therefore has to turn the other way: sun, sky, mountains. The map does this from the heading of the track at the player, so it needs:

- `ctx.track` and the current heading and height at the player from `ctx.space` (**Foundation**)
- elevation applied in the same placement function as the curve, with render height 0 at the height of the centre line at the player. A lake sets `mirrorY` to its own height minus the player's

## Ground and surface types

- `track.surface(s, x)` gives the road, `packedSnow`, and the shoulder, `deepSnow`. The lake is a segment with `surface: 'ice'`.
- **Ice patches** on the packed snow are a small field in `src/core/`, like the puddle map: one deterministic function of `s` and `x`, read by the shader as a texture and by Gameplay for grip. What shines is slippery, and nothing else is.
- The road is drawn at `track.height(s, x)`. Relief on top of that stays under 4 cm within the road, so wheels do not float or sink visibly. Banks start at the road edge and rise over `runoff`; trees and boulders stand beyond it.
- Beyond `runoff` the terrain has its own height, and never matters to the physics. It has to stay inside `track.room(s, side)`.

## Tyre tracks and wheel snow

The map draws both from the state that already exists: wheel positions from `VehicleSpec.wheels`, `s`, `x`, `yaw` and slip for each car. Tracks go into a texture that scrolls with the road, one per page, for all cars. Other maps can use the same code for skid marks later.

## Budget

The same as the city's in [ARCHITECTURE.md](ARCHITECTURE.md#budgets), except that shadow casters are drawn once more per cascade:

| | Draw calls | Triangles | Texture memory |
|---|---|---|---|
| Snow map, main view | 120 | 900 k | 150 MB |
| Shadows | 60 | 500 k | 50 MB |
| Mirror, on the lake only | 60 | 300 k | shared |

Assets on disk: at most 15 MB for the map.

## Order of work

1. This contract
2. Snow road, banks and terrain
3. Forest and roadside
4. Mountains, sky, golden hour, shadows
5. Frozen lake
6. Tyre tracks, wheel snow, grip
7. Falling snow, night
