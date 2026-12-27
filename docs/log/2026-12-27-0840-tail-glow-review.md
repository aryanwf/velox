# Review of the softer red light behind cars (PR #125)

Independent agent review, by reading, merged with main: typecheck and the 14 graphics tests pass. There is no folder of core tests. Snow has seen it in the city, cruising and braking; the reviewer has not run it.

The light starts at zero at the bumper and fades out at its reach, for tail lamps and brakes alike. How strong tail lamps are is one number, `TAIL` in `vehicleLights.ts`.

Not seen: snow, which takes no car light on main yet. The full test run was still queued at the merge.
