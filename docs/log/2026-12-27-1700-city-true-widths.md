# City: windows and shops keep their width in bends

Walls were laid out in metres of centre line. In a tight bend the outer wall is drawn up to half longer than that and the inner one much shorter, so windows and shops stretched or shrank with them.

- `src/world/wall.ts` works out the drawn length of every wall from the curvature, and how the scale changes along it. The facade shader gets both numbers per building and counts bays in drawn metres. An outer wall gets more windows, an inner wall fewer.
- Fins, piers, pipes, balconies, awnings and shop signs use the same mapping, so they still sit between the windows.
- The scale changes evenly along one wall. Where a bend starts halfway along a building this is an approximation; no visible steps in the stills.
- Pavement slabs and ledge textures still stretch.

## Checks

- Typecheck, 138 city tests, one of them for the mapping on both sides of an 18 m bend.
- Stills of bends with 18, 19 and 30 m radius, no console errors.

![Bends with a radius of 30 m and 19 m](images/2026-12-27-city-true-widths.webp)
