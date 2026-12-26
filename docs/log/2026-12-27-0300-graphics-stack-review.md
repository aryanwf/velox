# Review of the graphics stack (PRs #27, #30, #32, #34)

Independent agent review: read each commit; one round of checks and one portrait stage 6 shot on the tip with main merged in, city and textures included. Typecheck, build and 84 tests pass, no console errors.

| Stage 6, portrait | This branch | Reel t25.0 | Reel t27.8 |
|---|---|---|---|
| Mean luma | 57 | 70 | 69 |
| Share darker than luma 21 | 27 % | 20 % | 29 % |
| Median colour | 30, 35, 34 | 52, 58, 52 | 51, 53, 46 |
| 90th percentile | 186, 142, 96 | 182, 154, 118 | 184, 154, 113 |

The reel stills include captions, which raise their numbers.

- **Good:** cream glow at the vanishing point, visible lamp cones, teal sky, near-black frame, readable signs.
- **Height fog:** the city halves fog with height, but the new haze leaves little of that fog (density 0.0015, was 0.0075). No doubled haze is visible.
- **Weaker than the reel:** reflections. Between about 10 and 40 m they are soft smears, where the reel has bright, sharp glints in long columns. Distant signs also burn out less.
- **Not checked:** motion, wipes, other presets.
