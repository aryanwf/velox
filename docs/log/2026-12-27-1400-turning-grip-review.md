# Review of the turning fix (PR #103)

Independent agent review. The fix is right: the speeds along and across the nose already contain the whole step's rotation, so the heading has to be at the end of the step before they are converted.

Typecheck, build and 216 tests pass. Autopilot on Copperyard: 82 s and no contact, against 89 s and three contacts before (one lap each, same seed).

`npm run play` passes except for one frozen-frame comparison, where the two PNGs differ by one byte. The author of #75 saw the same now and then. It is an issue now; the cause is not known.
