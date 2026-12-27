# 2026-12-28 00:30: fewer shadow casters on the highway

- Things beside the road throw shadows to about 130 to 390 m ahead, and those over 5 m tall to about 420 to 680 m, instead of 2.3 km. The range comes from the blocks of 256 m.
- Trees: models within 45 m, flat cards turned to the sun from there to 210 m, as on the snow map. Before: models to 130 m, nothing beyond.
- Guard rails and the cars across the median throw none.

## Result: fewer triangles, no time saved

Production builds, four alternating pairs in one session, 1920x1080, `high`, 300 km/h, by day on the river bridge:

| | Before | After |
|---|---|---|
| Frame, mean of four | 7.70 ms (7.43 to 7.81) | 7.63 ms (7.22 to 8.36) |
| of which waiting for the GPU | 4.53 ms | 4.71 ms |
| Triangles, forest at 12.9 km | 1.44 M | 1.24 M |
| Triangles, tunnel mouth at 8.7 km | 1.57 M | 1.28 M |

The difference in time is within the spread. Triangles are from stills at the same places; those of before are from the landmarks session, and `main` was merged in between.

**Correction:** the log of the landmarks gives 10.91 ms for this place by day and calls it over the goal of 8.5 ms. That was one run of the development build. In the production build, day was within the goal before this change.

`tsc`, build and the highway tests (15) pass. Three stills by day and dusk: no shadow is missed.
