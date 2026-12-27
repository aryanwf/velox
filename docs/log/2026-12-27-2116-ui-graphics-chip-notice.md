# Notice for software and built-in graphics

Team: UI

## Why
On the owner's Windows laptop the separate graphics card stays at 0% and the game is very slow, although the browser reports hardware acceleration. Probably the built-in chip draws it; the renderer name is not confirmed. The game already asks for `powerPreference: 'high-performance'`, which a browser on Windows may ignore.

## Done
- `src/ui/chipKind.ts`: sorts the WebGL renderer name into software, built-in, separate card, Apple or unknown, and takes the chip's name out of the ANGLE wrapping. Unit tests in `tests/ui/chip.test.ts`.
- `src/ui/chipNotice.ts`: a box in the top right of the title screen and a screen with the steps, for software and built-in chips only. "Do not show this again" is kept per chip name (`localStorage` `nsr-chip-notice`; not part of save files).
- Settings, Graphics: the chip's name at the top, and "How to fix slow graphics" at the foot for those chips, also after dismissing.
- `createUi` takes the renderer name as a sixth argument (one line in `main.ts`).
- Returning from a sub-screen no longer tries to highlight a line that has meanwhile hidden itself.

## Decisions
- A corner box rather than a fourth or fifth menu line: the title menu already reaches the foot of the page at 1280x720. Up from the first line reaches it with keys and controller.
- Nothing during a race: the box is on the title screen only. The settings lines can be opened from the pause, on purpose by the player.
- Automated browsers (`navigator.webdriver`) get no notice and no help screen, so that `shot`, `ui`, `play` and `release:check` behave as before. The chip's name still shows in the settings. To see the notice from a script, override `navigator.webdriver` in an init script.
- No change to the start script of the release. A command-line switch for the fast card is ignored when the browser is already running, which is usual because browsers often stay in the background. A separate browser profile would get round that but would lose the player's saved progress. Where the switch did apply it would hold for every page until the browser closes. Changing Windows' per-program graphics preference means writing the user's registry. The release's `README.txt` now gives the manual steps instead.

## Limits
- Some browsers report a stand-in name ("..., or similar"). A built-in AMD chip may then be named like a card and get no notice.
- Unnamed or unrecognised chips (hidden names, other makers, some old ones) get no notice.
- A new browser version may word a software renderer's name differently, and the dismissed notice then returns once.
- The steps follow Windows' menus from memory; not checked on a Windows machine.

## Checks
- `npm run typecheck`, `npm run build`, `npm test --maxWorkers=2`: results in the PR.
- Production build in this server's Chromium (SwiftShader), with a temporary Playwright script: keyboard and a stand-in gamepad open the notice, Back and Escape return, dismissing hides it and survives a reload, the help opens from the settings, an automated run shows nothing, no page errors. The built-in case was tried by faking the renderer name. A real mouse and a real controller were not tried.
