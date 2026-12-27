# Rewinds, the next level, and the list of cars

- **Rewind:** after a crash the HUD says "Hold to rewind, 3 left", without a number on Relaxed. The pause screen and the choice of opponents say how many there are. A result with rewinds reads "With rewind, not a best time" (or score, or result) under the headline. For that `ResultsView.rewinds` replaces the line Gameplay had put among the figures.
- **After a win:** "You won. Try Sharp next: ..." from `ResultsView.nextDifficulty`. The next race has that level chosen. The value comes with Gameplay's #160; until then the line does not appear.
- **Cars:** two short lines per car: name and rating, strength and price. The summary moved to the figures beside the car. The garage opens on the car being driven, where before it always opened on the first one, and showed that instead of the player's own.
- **Strength:** worked out from the figures of the stock cars, not written by hand. Studded tyres are "Best on snow". Any other car gets the figure in which it stands out most among the cars without studs. A new car gets its own without a text.
- **Room:** in 16:9 the panel ends at 44 % of the width, and the tail of a car standing sideways lay on it. The camera now works out from the size of the car and its angle how far back it has to be, and the car stands in the middle of the free part.

Checks: typecheck clean; the UI, session and career tests pass (49), before the last merge of main. The browser session was still queued when this was written, so nothing here has been seen on screen yet.
