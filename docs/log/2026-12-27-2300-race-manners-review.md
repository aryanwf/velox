# Review of race manners (PR #137)

Independent agent review, by reading, on main with the career, the hatch and the Ringway work. Typecheck and all gameplay tests pass, including those for stopping after the finish and for the first corner of Copperyard.

The rule to stop is cleared for every new run, parked opponents are not put back on the road, and only the times of the two Whitepine events are dropped from older saves. `src/core/speedCameras.ts` is the same, letter for letter, as in #135.

**Not seen in a browser by anyone yet.** Until #136 is in, two arches stand at Whitepine. Best averages of the speed cameras are kept although the cameras have moved.
