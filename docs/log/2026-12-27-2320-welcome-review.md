# Review of the welcome and the results fix (PR #141)

Independent agent review, by reading, on main with #134 and #137. Typecheck and 20 UI and core tests pass. The author saw the title of a new player and the results of a finished race in the browser, in landscape and portrait, without console errors; the reviewer did not run it.

The results of a race leave out figures in seconds, because the table has the times, and figures that are zero. The gap to the winner is therefore only in the table.
