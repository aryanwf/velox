# 2026-12-27 10:30: ramps, junctions and services

Fifth lanes now come in pairs, an exit and an entry. Three pairs have a bridge between them, with ramps up to it; the fourth has the services, on the 1.3 km straight. All of it is scenery: routes do not branch.

![Exit, bridge, entry and services](images/2026-12-27-highway-junctions.webp)

- **Closed ramps.** Red and white barriers with amber lamps stand where a ramp leaves the road, so that the player does not meet an invisible wall in the gap of the guard rail.
- `ramps.ts` works out junctions from the lanes of the track, so moving a `ramp()` in `tracks.ts` moves everything with it.
- **Lamp light** on props now falls on the finished surface. Panels and snow on noise walls used to be missing from it.

## The 46 ms frame

It was not chunk building: this map builds nothing while driving. Blocks of props went to the GPU when they first came into view; now all go in the first frame. 25 s at 300 km/h at 1920x1080, `high`, with #99's traffic:

- 129 fps, p99 14.6 ms, longest frame 31 ms. Five frames took more than 22 ms.
- Bench at the end of it: 8.21 ms mean, 11.60 ms p95.

The two runs are not strictly comparable: the earlier one was at 200 km/h, 12 s long, and before #99. The cause of the remaining five is not known. They do not come at regular distances.

`tsc`, and the tests for highway, tracks and gameplay (62) pass. The full test suite and the build were not run, to save memory.
