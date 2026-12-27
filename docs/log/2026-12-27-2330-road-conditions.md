# The road follows the weather

The simulation treated every road as wet, whatever the weather. Now `src/core/roadCondition.ts` says how the chosen weather leaves the road, for the simulation and for the picture:

| | Wetness | Puddles |
|---|---|---|
| City, clear, at any time of day | 0 | none |
| City, drizzle | 0.85 | half |
| City, rain | 1 | as before |
| City, storm | 1 | 1.6 times |
| Highway, all conditions | 0 | none |
| Snow | the ground itself says what is snow and ice | none |

- It is read once before a run is set up, never during one. The grid, the opponents' racing line, their speeds and braking points are worked out from the grip measured there.
- The highway was driven as if it were wet, although it is drawn dry. It grips better now.
- Best results and ghosts in the dry are saved under a name of their own (`@dry`). Existing ones count as wet, also those from the highway, so its list of best results starts again. Whitepine keeps its times.

Tests: stopping from 100 km/h gets longer from clear to storm in the city and does not change elsewhere; an opponent's lap of Copperyard is faster in the dry; results stay apart; changed weather counts from the next run.

Not done: the target values of the events are the same in the dry and the wet. That belongs to the balance pass.
