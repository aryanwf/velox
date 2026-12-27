# 2026-12-27 12:10: forest along the highway

Snow's conifers (#94) on both sides of all 21 km, with clearings, and none on ramps, bridges, services or the road.

![Forest by night, day and dusk](images/2026-12-27-highway-forest.webp)

- **Not `createConifers`**, but its models and materials. That function reaches 680 m on `high`, expects an open route, and copies every visible tree again each 6 m. Here the flat pictures of the whole lap go to the GPU once, in blocks, and are drawn as far as the map goes. Only the models around the player are chosen again every 6 m (`forest.ts`).
- **Shared code:** `impostorMaterials` takes an optional `clearing`, a circle in which no pictures are drawn because models stand there. It also respects the position of the mesh now, not only of the instance.
- **Lamps are real lights for cars and trees** (`lamps.ts`): the nearest eight. The road ignores them, as it works out its own light.
- **Shadows** are requested by day and at dusk, over 60 m and 500 m. #100 draws them; without it nothing changes. Never seen on screen.

## Results

`tsc`, build and all 224 tests pass, three of them new. At 1920x1080, `high`, 300 km/h, cloudy night, with the traffic of #99:

| | Before the forest | With the forest |
|---|---|---|
| Bench, mean / p95 | 8.21 / 11.60 ms | 9.82 / 12.90 ms |
| 25 s live | 129 fps | 117 fps |
| p99 | 14.6 ms | 16.0 ms |

One run each, on a laptop with other work. The mean is just inside the limit of 10 ms, so there is little room for more.

**Long frames.** In the first 1.2 s after the page was ready there was one of 455 ms and one of 50 ms; after 4.5 s none above 22 ms. My guess is that textures and shaders were still being prepared, because the measurement starts without a pause. Not checked.
