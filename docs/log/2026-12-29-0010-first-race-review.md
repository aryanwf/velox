# Review of the first race without a hitch (PR #216)

Independent agent review, by reading. Typecheck and the vehicle, race and session tests pass on current main.

- The racing line of the opponents is found once while the game loads, and used again by every race.
- While nobody races, one mesh of the rivals per picture is drawn, shrunk to nothing, and put back before the next one. Whoever starts early sends the rest at once.
- **Loading time:** the first measurement had 11 s more until the menu. The author compared again with an empty profile, old and new in turn: 33.6 and 24.3 s old, 26.8 and 26.9 s new. The 11 s did not come back; with two runs each, small differences would not show.

**Not tried here:** the start itself in the browser.
