# Review of saved games to and from a file (PR #169)

Independent agent review, by reading, with new tests, on main with the balance. Typecheck and the UI, save, session and career tests pass. The author saw saving, refusing and loading in the browser.

**Damaged and foreign files** are refused with a reason and touch nothing: a file cut off at four places, one of another game, one without a version, and a binary one. A readable file is shown first and replaces the present save only after a second choice.

**Changed in the review:** when the browser refused to store the new save, for example because its storage was full, the present save came back, but the older backup had been overwritten. When restoring the backup, that was the save the player wanted. Now both come back.

**Good to know:** there is one backup, so loading a second file replaces the backup of the first. Another open tab of the game can still write its own, older save afterwards.

**Not seen in the browser:** restoring the backup.

**PR #170,** two sentences on this in the readme of the release: the names of the page and of both lines are those in the game.
