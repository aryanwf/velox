# Review of real vehicles on the far carriageway (PR #154)

Independent agent review, by reading, merged with main after #149: typecheck and all 349 tests pass. The author has seen five stills by night, day and dusk.

- **The lorry stays in the oncoming lanes.** Tractor and trailer are drawn from the same kingpin there too. The trailer follows straight behind, which puts its tail about 7 cm off its line in the tightest bend.
- Patrol cars are left out, and no light bar carries over from one.
- Accepted: 0.4 ms more per frame at the bridge by night.

**Correction for #149.** Its review log speaks of two fixes by the reviewer. The push with them was rejected, and the reviewer merged all the same, so #149 went in without them. They are part of this merge, with their tests: room between long vehicles when they start, and traffic drawn up to 95 m behind the player.

Also changed by the reviewer: oncoming vehicles stay in view for the same 95 m behind the player, instead of 14. Headlight beams keep their old range. This has not been seen on screen.
