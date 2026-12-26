# 2026-12-27 03:30 to 05:30: real corners on screen

![Approaching and taking an 18 m street corner](images/2026-12-27-corner.webp)

## Done

- The street, its lights, traffic and effects follow the real curve of the track, with slopes and banking. City's chunks, the wet road and the mirror are unchanged underneath.
- Every material has a placement: `road`, `rigid`, `vehicle` or `fixed`.
- The current physics, the autopilot and traffic drive the curve, and both slow down for bends. This is an example for Gameplay's new tyre model, not a replacement for it.
- City: buildings keep out of the centre of tight bends and of other parts of the route, every lap shows the same street, and districts come from the track definition.
- Maps load on demand, one per track. Snow and highway routes run through the city until their maps are registered in `src/main.ts`.
- URL: `track=` and `start=`; the same options in `npm run shot`.

## Decisions

- **The curve is a texture written once per frame**, not a formula in the shader. Any mix of bends costs the same, and CPU and GPU read the same numbers.
- **Everything is measured from the player.** The hero needs no placement at all, and rain and spray keep working. The price is that the picture turns with the player, which motion blur now takes into account.
- **Facades are cut into eight strips** so that they bend. A building in a tight corner comes out as a rounded corner house.

## What was seen

- An 18 m, 90-degree corner reads as a street corner: the street ahead ends in a wall of buildings, and lamps, signs, kerb and reflections go round it.
- A banked, sloping bend of the snow stage draws correctly, with city content on it.
- The long boulevard of the free drive looks as before.

## Weak or unverified

- Windows on the inside of a tight corner are squeezed to about half their width, those on the outside stretched.
- The mirror is one horizontal plane. It is right for flat streets and wrong on slopes.
- Collisions still compare distances along the centre line, which is up to 22 % off in an 18 m bend.
- The hover physics takes the 18 m corner at 78 km/h, far too fast for a car with tyres.
- Motion blur in corners was corrected on paper and not judged in motion.
- Not looked at: tunnels and the elevated road in tight bends, portrait format, presets other than `high`.

## Next

Three real circuits with grid, checkpoints and barriers, then the racing line.

## Results after merging main

Typecheck, build and 152 unit tests pass; `npm run play` passes all 15 checks. Stage 6 at 1920x1080, `high`, starting in the 18 m corner and averaged over the next 5 s: 8.91 ms mean, 11.60 ms p95, 135 draw calls, 0.96 M triangles, with other work running on the laptop. There is no measurement of `main` under the same load to compare with.
