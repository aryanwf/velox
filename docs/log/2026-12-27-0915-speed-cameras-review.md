# Review of the speed camera gantries (PR #135)

Independent agent review, by reading, merged with main after #133: typecheck and 43 highway, mode and session tests pass. The author has seen stills of the approach and the flash by night and day; nobody has played the event with them yet.

- **One version of the cameras.** Gameplay agreed in #137 to `src/core/speedCameras.ts` and its places, and carries the same file. `speedTrap.ts` differed in form only, so the reviewer took Gameplay's version from `feat/race-manners`. #137 brings the same two files.
- The flash follows from where the cars are, for opponents and by day as well.

Open: `par` and the saved averages of this event come from the old places. The flash does not light the cars.
