# UI handover

UI owns `src/ui/`. Everything it shows comes from `UiView` and `UiActions` in `src/core/ui.ts`; it never reads the simulation's insides.

**Where things are**
- `menus.ts`: which screen is open, key hints, the hints of the first drive, going to another route. `navigation.ts`: keys and gamepad.
- `screens.ts`: title, pause, results. `race.ts`: map, route, event, setup, grid. `garage.ts`, `settings.ts`, `assists.ts`.
- `hud.ts` and `hud.css`: the HUD. `trackMap.ts`: every outline of a route. `dom.ts`, `controls.ts`: building blocks.
- `ui.css`: colours, sizes and the unit `--u`. New sizes are multiples of it.
- `mock.ts`: invented values for `?mock=1`, in development builds only.

**Rules that are easy to miss**
- Yellow is for the one thing that matters now. Ember is danger, ice is the ghost and cold tyres.
- A feature stays hidden until its flag in `SHIPPED` is on, or its field in the contract is there.
- The panel of the garage ends at 44 % of the width in 16:9. `reach()` keeps the camera far enough away for the car to fit beside it.
- The list of cars has two short lines per car. The summary stands with the figures, so seven cars need no longer texts.
- `strengthOf()` in `src/game/career/garage.ts` works out what a car is for from its stock figures. A new car needs no text for it; studded tyres always say "Best on snow".

**Waiting for others**
- `ResultsView.nextDifficulty` comes with Gameplay's #160 (`feat/balance`). Until then the line after a win does not appear. That branch adds the same field to the contract; keep one of the two.
- `SHIPPED` still off: `parts`, `brakingAssist`, `racingLine`, `damageLevel`, `clutch`. Their controls exist.

**Next**
- Photo mode: not started.
- The list of upgrades is longer than the window and scrolls.
- While time runs backwards, speed and clock stand still (Gameplay).

**Checking**: `npm run ui -- "press:Enter wait:2500 shot:hud" --params "mock=1&quality=low"`, sizes with `--size 1600x900,900x1600`. Tests: `npx vitest run tests/ui`.
