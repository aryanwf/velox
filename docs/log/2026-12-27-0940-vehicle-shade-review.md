# Review of shade, blur mask and spray for opponents (PR #119)

Independent agent review, by reading, merged with main after #134: typecheck and the graphics tests pass. Graphics has seen it with seven opponents on main: proper shade, and a light mist instead of the thick cloud of the first version.

**Open:** the player's shade, blur mask and tyre tracks still use the size of the H7 (`HERO_SPEC` in `vehicleBoxes.ts` and `tyreTracks.ts`). The rally hatch is on main now, and its wheels stand elsewhere. Opponents already use the size of their own car.
