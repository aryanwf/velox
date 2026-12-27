# 2026-12-28 15:00: real vehicles at the services

![Services by night, dusk and day, and the oncoming traffic with lorries](images/2026-12-28-highway-services.webp)

- Cars, lorries, trucks and coaches from Vehicles stand in the bays and at the pumps, with one patrol car near the way in. They use the list of parked vehicles, as the city does (`parkAtServices` in `service.ts`). It is filled only while the services are in view, 1.5 km ahead at most.
- **Trailers** stand and drive straight behind their tractors, on the far carriageway too (#154).
- **Less detail far off to the side:** Vehicles picked the detail of parked ones by the distance along the road only, so whole rows 60 m away got the full model in passing. The sideways distance now counts from 20 m on. Nothing changes at the kerbs of the city.

## Results

`tsc` and the build pass, and the tests for highway and vehicles (30), run before the change to the detail. The full test suite was not run.

Past the services by night, production builds in three alternating pairs, 1920x1080, `high`, 300 km/h:

| | Boxes (#154) | Vehicles |
|---|---|---|
| Frame, mean | 7.82 ms (7.74 to 7.94) | 7.78 ms (7.69 to 7.93) |
| p95 | 9.6 ms | 9.2 ms |

On the way there was one frame of 2.2 s, in a page opened with `t=`, which skips the shader warm-up. On the normal way of loading, 20 s at 300 km/h past the services had no frame over 25 ms after the first tenth of a second.

## Left out

The wheels of the nearest oncoming cars do not turn. The middle models have their wheels built in, so it would take the near model, about 20,000 triangles for each car, for something hard to see at that speed.
