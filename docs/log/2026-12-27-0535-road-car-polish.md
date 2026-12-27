# Second pass on the wheeled #07

Follow-up to #77, after feedback on the first version.

**Changed**
- Rear bumper and valance are cut away behind the wheels, so the tyres show from the chase camera. The wet road and the tail lamps now light the lower body and the tyres.
- Doors are one flat plane under a crisp shoulder. Panel gaps are thinner and even; chips appear only in places.
- The showroom has two long, low softboxes beside the car, which draw a line of light along the flanks.
- The model file holds two lighter copies: `far_` for the mirror (about 23 k triangles with all options) and `mid_` for rivals nearby (about 73 k). The mirror uses its copy now. Drawing rivals comes with the rally hatch.
- Bug: the left wheels turned backwards. They now follow the same sign as the right ones.

**Wheels against the tyre physics of #75:** compared the drawn wheels with `PlayerState.wheels` in the running game at the hardest steering between 10 and 40 s. Steer (0.102 rad) and suspension travel (-29 to +33 mm) match, and all four turn the same way, about 1.05 rad per 1/120 s step at speed. The check used a temporary camera that is not in the repo.

**Failure:** my script for one merge conflict overwrote a second one in the shader. The typecheck cannot see that; the first browser run did.

**Slope and banking** (`src/vehicles/stance.ts`): the car stands on the road's plane, with roll, pitch and heave from the physics on top. The physics moves in that plane, and `WheelState.travel` already holds kerbs, bumps and ruts, so nothing else is added. Two unit tests cover the signs and that all four tyres stay within 2 cm of a banked climb. On screen a 6.7 % slope is hard to judge, because the camera tilts along.
