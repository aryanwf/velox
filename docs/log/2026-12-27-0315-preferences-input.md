# Preferences reach the game

The UI contract stored the player's choices; now the game reads them.

- `ctx.preferences` is one live object, loaded in `main.ts`. UI edits it in place and saves it.
- Keyboard and gamepad follow the player's bindings and stick dead zone. The d-pad steers too.
- The five volumes, camera shake and field-of-view effect apply at once. Reduced motion switches the shake off and cuts the widening to 40 %.
- Quality, motion blur, lens drops and dynamic resolution come from the saved choice, unless the address says otherwise.
- `SHIPPED.audio` is on, so the UI shows its volume sliders.

Checks: typecheck, build, tests and `npm run play` with the default keys. Not tested: changed bindings, a real gamepad, reduced motion.
