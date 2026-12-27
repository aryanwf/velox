# Graphics settings contract

Branch `feat/graphics-settings`. `ctx.settings` (`src/core/settings.ts`) holds what the player can change while the game runs: motion blur strength, lens drops, dynamic resolution, weather and time of day. Defaults are a rainy night with every effect on. The URL can set them for screenshots.

Contract only: nothing reads the values yet. The graphics PRs that follow do, and Gameplay can build the menu on it. Saving the choice between visits is left to the menu.

Checked: typecheck and the graphics tests, one of them new. No visual change, so no screenshots.
