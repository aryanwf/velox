# Review of the fixes on every screen (PR #153)

Independent agent review, by reading, on main with the cameras and all four cars. Typecheck and the UI and career tests pass. The author saw every fix in the browser.

The camera hints, the name of the view and its key in the settings appear now, because the cameras are on main. **They have not been seen on screen by anyone yet.**

**Changed in the review:** since #142 an action can be without a key, when the player uses its standard key for something else. That would have stopped the whole settings screen from being built, and the hints of the first drive. Both now cope with it, and so does the prompt for rewinding.
