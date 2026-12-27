# 2026-12-27 05:15: conifers for more than one map

The snowy conifers of the snow map, moved to `src/world/shared/` so that the Highway map can use them.

- `conifers/`: six trees with three levels each, their textures and eight-sided impostors (4.3 MB), materials with wind and light through the needles, and `createConifers`, which draws a planned forest around the player.
- `batch.ts`: the instanced mesh that is filled again as the player moves, and a loader for the geometry in GLB files.
- `surfaces.depth()`: a depth material that is placed along the road like the visible one, for maps with shadows. Shadow lookups now happen where a surface is drawn. `LAYER.SHADOW_ONLY` is for cheap stand-ins that only the sun sees.

![The stage as it looks today](images/2026-12-28-frozen-lake-stage.webp)

*Picture replaced on 28 December, when the stage was redesigned. The text describes the earlier state.*

## State

- Seen in the game on the snow map in this version: models, wind, shadows, impostors. No visible jump in brightness or outline where the impostors begin.
- Known: straight edges may show on the simplest model, whose branch picture is cut off at the top and bottom.

## Later: fewer triangles

Impostors start at 95 m instead of 160 m. Trees throw their shadow with a model up to 60 m, and beyond that with a flat card of two triangles turned to the sun. On paper that takes a shadow caster from about 200 triangles to 2.
