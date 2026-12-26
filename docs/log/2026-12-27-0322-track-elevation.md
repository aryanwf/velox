# 2026-12-27 03:22: elevation, surfaces, lanes and maps

Follow-up to the track contract, for the snow and highway maps. Still nothing in the game uses it.

**Added**
- Height, gradient and banking per segment. They are drawn as a shift upwards, so trees and posts stay upright.
- `SURFACES`: friction, rolling resistance and sinkage for asphalt, wet asphalt, puddles, pavement, packed snow, ice and deep snow. Starting values, not tuned.
- Lanes that open and close, a second carriageway behind a median, and `runoff` beside the road.
- A `map` per track, and the rules for map folders.
- `frostline`: a 3.9 km snow stage with 12 corners and 420 m of ice. `northline`: an 8.4 km highway placeholder for the Highway team to redraw.

**Decided against:** ramps that branch off. A route has one centre line, and a branch would need collisions, traffic and AI on two routes at once. Ramps can stand beside the road as scenery.

**Failure on the way:** building a 10 km circuit took 2.5 s. Closing the loop now starts with rough steps: 0.36 s.

**Checks:** typecheck and `tests/track.test.ts` pass. Layouts were only checked by numbers, not driven or looked at.

**Next:** the rendering side.
