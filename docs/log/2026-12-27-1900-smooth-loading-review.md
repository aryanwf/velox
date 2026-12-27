# Review of smooth street loading (PR #118)

Independent agent review, by reading, on main with races, map light and rivals. Typecheck, build and the 139 city tests pass.

Followed the step that fills the pools from the plan, because no test covers it: no slot is written again while a pool still needs it; jumps, driving backwards and a new lap refill everything at once; an origin shift moves pools that are only half refilled correctly; every shader that uses a position applies the pool's own one.

**Changed in the review:** the lights of the spare slot are off whenever it is not drawn. They started switched on at the origin of the picture, and in a frozen picture stayed there. After an origin shift they would have shone in the wrong place for a few frames.

**Not tested:** the game was not run for this review, and the author's comparison picture is still to come.