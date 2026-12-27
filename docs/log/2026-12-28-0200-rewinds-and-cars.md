# Rewinds, the next level, and the list of cars

- **Rewind:** after a crash the HUD says "Hold to rewind, 3 left", without a number on Relaxed. The pause screen says so too, and before a race the line for the driving aid says how many the level allows. A result with rewinds reads "With rewind, not a best time" (or score, or result) under the headline. For that `ResultsView.rewinds` replaces the line Gameplay had put among the figures.
- **After a win:** "You won. Try Sharp next: ..." from `ResultsView.nextDifficulty`. The next race has that level chosen. The value comes with Gameplay's #160; until then the line does not appear.
- **Cars:** two short lines per car: name and rating, strength and price. The summary moved to the figures beside the car. The garage opens on the car being driven, where before it always opened on the first one, and showed that instead of the player's own.
- **Strength:** in `STRENGTHS` beside the cars, for Gameplay to change. Working it out from the figures was tried twice and dropped: the H7 leads in every figure, so the coupe came out as "High top speed" and then as "Fast bends".
- **Room:** in 16:9 the panel ends at 44 % of the width, and the tail of a car standing sideways lay on it. The camera now works out from the size of the car and its angle how far back it has to be, and the car stands in the middle of the free part.

One browser session in 16:9 and portrait, without console errors, and what it led to: a post of the lifting frame stood in front of the car, so posts on the side of the camera are left out now (`src/vehicles/garage.ts`); the last button of the results was cut off when both new lines showed, so the rows are closer then; the number of rewinds no longer wraps. The camera hints of the first drive and the name of the view when it changes were seen as well.

Checks: typecheck clean; before the second session the UI, session and career tests passed (49), afterwards the UI tests.
