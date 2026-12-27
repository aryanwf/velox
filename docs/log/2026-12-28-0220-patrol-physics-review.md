# Review of the patrol car's own physics (PR #157)

Independent agent review, by reading. On main with rewind, typecheck and the full gameplay suite with the vehicle tests pass (105 tests).

Size and weight come from the entry that also draws the car, so the two cannot drift apart. The new tests check contact for every car on sale and for the patrol car.

**Not known:** how hard a pursuit is now. Nobody has measured it or driven against the heavier car in the browser. The balance PR is a good place for it.
