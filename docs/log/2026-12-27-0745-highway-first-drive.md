# 2026-12-27 07:45: highway map, first drive

`?track=varnmoor`. The third map: a closed winter motorway of 21.4 km, four lanes each way, from `src/world/highway/`.

![Highway at 200 km/h](images/2026-12-27-highway-first.webp)

## How it is built

- **Everything is built once for the whole lap.** Road, barriers, rails, walls and terrain are strips along `s` (`lapStrip.ts`); posts, signs and bridges are instances in blocks of 256 m (`lapProps.ts`). Driving only changes which part is drawn. Nothing is uploaded on the way, apart from the oncoming cars, and nothing can pop in. This needs a closed route.
- **The road is painted in the shader** (`road.ts`) from the distance to the median line. Lines use an exact box filter, so they fade with distance instead of flickering. Dash and lamp spacing are stretched by less than 1 % to fit the lap.
- **Lamps and car lights are worked out in the shader** (`glsl.ts`), for the road and everything beside it. These materials skip render's pool of point lights: it reaches only the nearest few lamps and would light things twice.
- **The far carriageway** is a function of time (`oncoming.ts`), with no physics.
- **Far hills and town glow** are part of the sky, which turns against the heading of the road.
- All names and road numbers on the signs are invented.

The straights of the route were solved offline by a random search, for a loop whose parts stay 1.3 km apart.

## Results

- `tsc`, build and 160 tests pass. The map is a file of its own, 36 kB.
- 1920x1080, `high`, RTX 4070 laptop, 200 km/h, other work running: 10.0 ms mean, 13.8 ms p95, 170 draw calls, 443 k triangles.

## Dead ends

- The first order of bends could not be closed: two straights came out at zero length.
- The asphalt picture has stains that repeat every 4 m, very visible on so wide a road. Dividing it by its own blurred copy keeps only the stones.

## Open

- The car and traffic still use the city's three lanes and barriers (#81).
- Render still draws the city's haze here until the render profile has a haze setting (#71). The screenshot was taken with 0.0002 set by hand.
- Forest: shared with the snow map once its trees are in.
- Service area, dusk, daylight, falling snow, and the comparison of 150, 250 and 330 km/h.
