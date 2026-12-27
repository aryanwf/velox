# Review of cheaper shadows by day (PR #162)

Independent agent review, by reading, merged with main after #161: typecheck and the city and graphics tests pass. Graphics has seen Copperyard by day, the highway at night and snow.

The light copies are complete: opponents have one at every distance, with wheels, and traffic keeps its own.

**Changed in the list of parts without a shadow**, for the City team, which is resting:

- `strip` is not only trim. Every box longer than 4 m becomes one, so canopies over loading doors, walls in the yards and the roofs of sheds had lost their shadow as well. Long boxes more than 0.9 m across are a part of their own now, `beam`, and cast one. Thin ledges do not.
- Bollards, cones, hydrants, tyre walls and catch fences cast a shadow again. They stand beside the road.
- Still without: things on roofs or flat on walls, cables, light strings, rumble strips, and the fittings of the tunnel.

This gives back a small part of the saving, which has not been measured again. The changed shadows have not been seen on screen by the reviewer before the merge; a picture follows.
