# Review of photo mode (PRs #171, #173 and #181)

Independent agent review, by reading, with the browser session of the two authors. Typecheck and 64 tests of the UI, graphics, photo mode, session and modes pass with all three on main.

- Only the canvas is saved: no interface or mark in the picture. The looks go back to natural on leaving, and the race goes on where it stopped.
- An upright picture starts far enough away for the whole car, and "Photo" stays highlighted after leaving. The distance keeps to its limits.
- Focusing a menu line when it is chosen touches every menu; the UI tests pass.

**Not tried:** a gamepad, touch, and the cars with their new factory looks in photo mode.
