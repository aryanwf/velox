# 2026-12-27 03:22 to 05:00: elevation, surfaces, lanes and maps

Follow-up to the track contract, for the snow and highway maps. No game code uses it yet.

**Added**
- Height, gradient and banking per segment. They are drawn as a shift upwards, so trees and posts stay upright.
- `SURFACES`, from dry asphalt to deep snow, and the kind of surface under each wheel. Grip belongs to Gameplay's tyre model and was taken out again after review.
- Lanes that open and close on the right, a narrower inner shoulder, a second carriageway behind a median, and `runoff` beside the road.
- A `map` per track, `WorldModule.dispose`, and the rules for map folders.
- `whitepine`: a 3.9 km snow stage with 12 corners and 420 m of ice. It was first named after another game's title and has been renamed.

**Decided against:** ramps that branch off. A route has one centre line; a branch would need collisions, traffic and AI on two routes at once. Ramps can stand beside the road as scenery.

**Failure on the way:** building a 10 km circuit took 2.5 s. Closing the loop now starts with rough steps, and the search for neighbouring streets skips what is out of reach.

**Checks:** typecheck and unit tests. Layouts were only checked by numbers here; the rendering PR shows them.
