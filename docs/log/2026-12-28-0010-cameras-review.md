# Review of the cameras (PR #142)

Independent agent review, by reading and with a comparison of old and new code. Typecheck and 38 UI, camera, input and session tests pass on main with #139.

**The standard chase view is unchanged.** Old and new code followed the same 40 s drives on five tracks, in landscape and portrait, with and without slides: same place, direction and field of view. Only in slides on Whitepine's slopes the camera is up to 3 cm higher or lower.

**The choice is remembered** in the preferences. Behind the title and the results the car is shown in the chase view.

**Changed in the review**
- Whoever had put C or V on another action while the camera had no function would have had both on that key after the next start. A standard key now goes to an action only if the player does not use it for something else. The camera then has no key until one is chosen in the settings.
- Dragging with the mouse no longer blocks sliders and buttons outside the menus, such as the panel of `?tune=1`.

Gameplay saw all five views in the browser with the H7. **Not seen:** the hatch, the right stick, portrait, and the changes of this review.