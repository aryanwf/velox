# City: procedural instancing

Issue #2. Replaces the placeholder blocks in `src/world/`.

## What was built

| File | Contents |
|---|---|
| `layout.ts` | Decides what stands in a chunk. Plain numbers, no three.js, so it is tested without a browser |
| `pools.ts` | One instanced draw per part for the whole street, repacked when a chunk changes |
| `facade.ts` | A whole facade on one box: recessed windows, lit rooms and shops traced in the shader |
| `signs.ts` | Glyph atlas drawn at start-up; signs put together in the shader from 64 invented glyphs |
| `kit.ts` | 28 prop shapes built in code (lamps, gantry, footbridge, fire escapes, shelters and so on) |
| `parts.ts`, `ground.ts`, `glsl.ts` | Prop material, road and pavement strips, shared shader code |

## Decisions

- **One pool per part, not per chunk.** Draw calls no longer depend on the draw distance. In return there is no frustum culling, so small parts stop at their own distance (`PARTS` in `index.ts`).
- **Windows are shader work, not geometry.** The view ray is traced into the opening and then into a room, which gives parallax without extra triangles. Fins, cornices, balconies and pipes are real geometry, because they change the outline.
- **Lamp light on walls and pavement is calculated from the regular lamp spacing** beyond about 30-80 m. Render has only a few real lights, and the far street was black without this. It fades in where the real lights are likely to end.
- **Each facade knows its largest sign**, so a sign tints the wall around it without a real light.
- **Haze is thinner with height** for city materials, through `vFogDepth`. This belongs in the Graphics haze if they add height fog; then `hazeByHeight` in `glsl.ts` should go.
- **Stage 0 and 1** use the same boxes with other materials: toy colours with flat yellow windows, then untextured walls with pale signs.

## Problems on the way

- A shader type error on the first run, fixed.
- One screenshot failed on the page-load timeout (issue #19) and was not repeated for that time.
