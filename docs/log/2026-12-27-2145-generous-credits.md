# Generous credits

Team: Gameplay

The player asked for an easy-going economy with plenty of credits from the start.

## Changes
- New players start with 50,000 credits instead of 4,000 (`STARTING_CREDITS`).
- Pay per minute by step: 825, 975, 1125, 1250 instead of 330, 390, 450, 500. A near miss pays 12.5 instead of 5 (rounded on the total). Difficulty and new-best bonuses are shares of the prize and follow. Places, prices and reputation are unchanged.
- Save version 8. A save from before gets 46,000 added while it is read. The stored data stays as it was until the game next saves, as version 8, so reading it again gives the same result. Imported files and the backup go through the same parser. A save without readable credits gets the 50,000 and nothing on top.

## Decisions
- No message about the gift: there is no existing place for a one-time notice, and a new screen was not wanted. The balance on the title screen and in the garage shows it.
- The version number carries the gift, not a second key in storage, so it travels with an exported file.

## Results
- Typecheck and build pass; 62 test files, 536 tests pass with `--maxWorkers=2`.
- From a new save the 60,000 hypercar takes 3 races when winning (about 14 minutes of racing), 5 in fourth place (19 minutes), 6 when last (23 minutes). Computed with `reward` over the events in the order a player gets them, standard difficulty and aids, without near misses or new bests; minutes are the events' own estimates.
- Picture of the garage made with the software renderer of a server without a graphics card (`?quality=low&t=0`).

## Known limit
An older build of the game run afterwards on the same address writes the save back as version 7 with the credits already raised, and the next start of a new build adds 46,000 again.

## Not tested
Playing it on a machine with a graphics card; `npm run play` and `npm run shot`.
