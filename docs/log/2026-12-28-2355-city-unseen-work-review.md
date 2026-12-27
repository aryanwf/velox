# Review of the city's unseen work (PR #208)

Independent agent review, by reading, merged with main after #205: typecheck, the city and graphics tests and the production build pass.

**The picture does not change.** The reviewer compared main with this branch in three stills at 1920x1080: the Orrery at night, the Boulevard by day and Copperyard in the rain. All three are identical pixel for pixel.

In those stills, which draw all six sides of the reflection, triangles fall from 2.23 to 1.73 M, from 2.40 to 1.93 M and from 1.11 to 0.86 M. While driving only one side is drawn per frame, so the saving is much smaller there. The author measured no gain in time.

Shadows still get the whole street, because three.js does not ask a mesh for its near part in that pass.
