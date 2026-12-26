# 2026-12-27 03:10: track contract

First of four PRs for real corners. Only `src/core` and tests: nothing in the game uses it yet.

## Approach

Content and simulation stay in road coordinates (distance and offset). Each frame, the curve around the player is written into a small texture, and the shared vertex shader places every vertex along it. Compared with placing everything along a spline in world space:

- City's chunks, the wet road shader, the mirror and the traffic lanes keep working as they are.
- Physics needs three extra terms for the turning road, given in `docs/ARCHITECTURE.md`.
- The frame of reference stays with the player: forward is still -Z at the car. Rain, spray and the chase camera keep their assumptions.

## Limits found on paper

| Problem | Answer |
|---|---|
| Geometry on the inside of a bend passes through its centre | Offsets beyond half the radius are squeezed smoothly. The road is exact down to a 13 m radius. |
| Buildings of two parts of the route overlap | `track.room` gives the free depth per side; layouts are tested for a minimum |
| Collisions compare distances along the centre line | Slightly off away from the centre: 22 % at 4 m offset on an 18 m radius. Acceptable for cars side by side. |
| Kerb distance varies along a route | In the contract, but the road shader still draws 6.5 m everywhere |

## Results

`tests/track.test.ts`: positions advance 1 m per metre of `s`, laps close to under 1 mm, corners are found, and every track keeps its own parts apart.

## Next

The rendering side, then three real circuits, then the racing line.
