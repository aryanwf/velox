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
- `planChunk` measured 2.7 ms once while other jobs filled the laptop. On the next run the median was 0.25 ms (p95 23 ms, still under load), so the test checks the median.
- One gameplay test ("keeps traffic in view") failed in one full run under load and passed in the runs before and after it. Not investigated.

## Checks

- `npm run build`: passes. `npm test`: 84 of 84 pass.
- `npm run shot -- --stage all --t 12 --size portrait`: no console errors.
- 1920x1080, quality high, stage 6, whole game: 4.5 ms mean, 6.1 ms p95, 110 draw calls, 309 k triangles, including the mirror. The placeholder was about 3.7 ms in portrait, so not directly comparable.
- Live for 4 s: 163 fps, longest frame 17.8 ms.

![Stages 1, 2, 4 and 6](images/2026-12-27-city-stages.webp)
![Stage 6 in landscape](images/2026-12-27-city-landscape.webp)

## Not done

- `npm run play`, the wipe and quality `low`, `medium` and `ultra` were not run for this change. Pop-in at speed was not watched in motion.
- No photographic textures yet (issue #3), no districts, no parked vehicles.
- Next: textures, then roadside rhythm for the feeling of speed, then districts.
