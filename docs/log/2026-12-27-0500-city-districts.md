# City: districts, tunnels, elevated road and roadworks

## What was built

- **`districts.ts`:** downtown (26 chunks, 30 s at 200 km/h, unchanged from the reel's canyon), tunnel, elevated road, tunnel, industry, then downtown again. One round is 74 chunks, 4.7 km, about 85 s.
- **Tunnel:** lined walls, ribs and ceiling lamps every 8 m, lane signals, jet fans, a portal in a building that spans the road.
- **Elevated road:** the city stands 13 m lower and further back, with parapets, rooftop signs, direction signs over the lanes, and noise barriers on alternating sides.
- **Industry:** sheds with loading doors, container yards, silos, tanks, chimneys, cranes, floodlights, pipe bridges.
- **Roadworks:** two chunks in a row now and then, with hoardings right at the kerb on both sides and scaffolding.
- **Rain stops in tunnels** through a new shared uniform `uShelter` (core and render, three small edits).

## Decisions

- **The road never changes.** The simulation has a straight, flat, three-lane road and the mirror needs y = 0. So "elevated" means that the surroundings are lowered, and roadworks tighten the view, not the lanes.
- **No junctions.** Traffic only drives along the road and shaders bend a straight street, so a crossing would have no cross traffic and no turning. Side streets remain gaps in the wall.
- **Tunnels hide hard changes.** Industry turns into downtown building by building over its last five chunks.
- Lamp light far away is calculated per zone, so the tunnel is lit by its own lamps.

## Problems on the way

- The first tunnel lining faced outwards and could not be seen. A test now checks that it faces inwards.
- One Chrome start and one screenshot timed out on the busy laptop and passed when repeated.

## Checks

- Typecheck, build, 134 tests.
- 1920x1080, high, on the elevated road: 4.7 ms mean, 5.6 ms p95, 118 draw calls, 277 k triangles. Live 164 fps; longest frame 36 ms in 4 s, cause not looked into.
- Most triangles seen in the stills: 317 k (roadworks). Most draw calls: 149 (industry).
- Stills at every transition and across the origin shift at s = 2048 m: no jump or pop-in seen. No console errors.

![Districts](images/2026-12-27-city-districts.webp)
![Transitions](images/2026-12-27-city-transitions.webp)
![Roadworks and elevated road](images/2026-12-27-city-roadworks-elevated.webp)

## Not tested

`npm run play`, other quality presets, a full round of driving in real time, and seeds other than 1.
