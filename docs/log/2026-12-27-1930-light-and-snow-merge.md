# Merge of the shared light and the snow map (PRs #100, #95)

Independent agent review. #100 contains #95. Its authors tested both and saw them on all maps; here main with the races was merged in. Typecheck, production build and 248 tests pass. Not looked at in the browser again: the test lanes were full.

The filter that kept snow tracks out of the events is gone, so Whitepine and its rally are in the menus. The rally had never been run: in the simulation, four cars finish it on the snow without a stop, a contact for the player or a NaN. The autopilot in the player's car needs 196 s and comes last.

**Open:** opponents drive on past the end of the route after the finish. Frame times with races and snow together are not measured.
