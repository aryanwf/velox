# Ambient occlusion, vehicle shade, edge smoothing and first street reflections on the hero

Branch `feat/occlusion-antialias`, on top of `feat/rain-details`.

## Done

- **Ambient occlusion** (`occlusion.ts`): horizon-based, half resolution, up to 70 m, not applied to things that shine.
- **Shade under every vehicle**, from its box.
- **Edge smoothing** (`antialias.ts`): FXAA on the finished picture. Multisampling averages light before tone mapping, which left staircases on jets, lamps and signs. Grain is added afterwards.
- **Street reflections** on the hero's paint and glass: `nsrStreet(dir, rough)` in `surfaces.ts` reads the road's mirror image. It only answers for directions ahead; elsewhere the computed street in `heroMaterial.ts` stays. A cube map replaces this in the next PR.
- Wet paint and glass reflect a little more (`heroMaterial.ts`, three numbers).

## Measured

1920x1080, `high`, 205 km/h, back to back on a busy laptop: 7.05 ms before, 8.01 ms after for occlusion, shade and smoothing. The reflections came later: 8.42 ms in a separate run, 12.07 ms in another at 120 km/h. The laptop was too busy to separate their cost.

## Tests

Two simulation tests failed in the full run. In a rerun of the gameplay tests one passed and the other hit its 5 s time limit. This branch does not change `src/game` or `src/core`.

![180 km/h](images/2026-12-27-occlusion-portrait.webp)
