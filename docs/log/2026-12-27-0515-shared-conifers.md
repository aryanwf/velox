# 2026-12-27 05:15: conifers for more than one map

The snowy conifers of the snow map, moved to `src/world/shared/` so that the Highway map can use them.

- `conifers/`: six trees with three levels each, their textures and eight-sided impostors (4.3 MB), materials with wind and light through the needles, and `createConifers`, which draws a planned forest around the player.
- `batch.ts`: the instanced mesh that is filled again as the player moves, and a loader for the geometry in GLB files.
- `surfaces.depth()`: a depth material that is placed along the road like the visible one, for maps with shadows. Shadow lookups now happen where a surface is drawn. `LAYER.SHADOW_ONLY` is for cheap stand-ins that only the sun sees.

## State

- Seen in the game on the snow map, with an earlier export of the trees and branch textures: the three levels and their shadows. The whole scene had 2.1 to 2.8 M triangles, shadows included.
- **Not seen yet: the refined export in this branch.** Same names, attributes and layout.
- **Not seen yet: the impostors**, used from 95 m at `high`. They were finished after the laptop ran out of memory for a browser.
- Checked: typecheck only.

## Next

A picture with the impostors, and their brightness against the simplest model.

## Later: fewer triangles

Impostors start at 95 m instead of 160 m. Trees throw their shadow with a model up to 60 m, and beyond that with a flat card of two triangles turned to the sun. On paper that takes a shadow caster from about 200 triangles to 2. Not measured or seen yet.
