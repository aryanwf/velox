# 2026-12-28 10:30: real vehicles on the far carriageway

![Oncoming traffic by night, dusk and day](images/2026-12-28-highway-oncoming.webp)

- The plain boxes across the median are now the trimmed traffic models (#143), up to 500 m away. Beyond that a car is under four pixels wide and stays a box.
- **Who does what:** the highway decides who drives where and draws headlights and beams. Vehicles draws the bodies, picks the level of detail, paint and dirt. In between is `WorldModule.oncoming`, as sketched in #143.
- They join the batches of the traffic on our side, so there are no draw calls of their own.
- **Mix by lane:** cars in all lanes, vans from the second, trucks and a few buses only in the two slow ones. Gaps grow with the length of the vehicle.
- **New types join by themselves** once they are in `TRAFFIC_SPECS` with a model: over 5 t in the slow lanes, others everywhere. `MIX` in `oncoming.ts` sets a share by name. A trailer with an instance of its own would need more.

## Results

`tsc`, build and all 343 tests pass, three of them new. Five stills by night, day and dusk without console errors.

River bridge by night, production builds in three alternating pairs, 1920x1080, `high`, 300 km/h:

| | Boxes | Vehicles |
|---|---|---|
| Frame, mean | 6.93 ms (6.84 to 7.09) | 7.31 ms (6.97 to 7.70) |
| p95 | 8.3 ms | 9.1 ms |

**About 0.4 ms more**, in all three pairs, so the frame time of before is not quite kept. It is still under the goal of 8.5 ms. By day it was not measured.

## Left as it is

- Their wheels do not turn, and the change from one level of detail to the next was not watched in motion.
- The cars and trucks parked at the services are still the old boxes.
