# Tools and commands

You need Node 22.12 or newer. Frame rates are measured in desktop Chrome on an RTX 4070 laptop; other hardware and browsers have hardly been tried. The browser scripts want installed Chrome; `NSR_SOFTWARE=1` runs most of them (not `release:check` or `start-profile`) in Playwright's Chromium on a machine without a graphics card, where no frame time means anything.

| Command | |
|---|---|
| `npm run dev` | the game, for working on it |
| `npm test` | unit tests |
| `npm run typecheck` | types only |
| `npm run shot` | repeatable screenshots, into `shots/` |
| `npm run play` | plays the game with real key presses and checks how it responds |
| `npm run ui` | steps through menus for screenshots |
| `npm run load:check` | after a build: the loading screen in Chrome, on every map |
| `npm run offline:check` | builds releases and tries, in Chrome, how the game opens without a connection |
| `npm run release` | the finished game, in `dist-release/Velox`. The folder can be copied to any Windows 10 or 11 computer. |
| `npm run release:check` | starts that folder as a player would and tries it in Chrome |

The finished game and `npm run dev` keep separate progress, because a browser stores it per address. Settings, Save game moves it from one to the other.

The website, https://veloxrace.pages.dev, is this same build as static files on Cloudflare Pages, with the function that passes `/room/` on to the race rooms, deployed from `main` only, with `~/projects/neon/deploy.sh` on the server (`deploy-rooms.sh` for the rooms). `public/_headers` sets what the browser may keep and `public/404.html` answers for what is not there; the build writes `licences.txt`. Pages has every other file checked again on each visit. The address must never change: browsers keep saved games by address.

## The copy that opens without a connection

A visit with a connection leaves a copy of the page and its code in the browser, so that a later one opens without ([how](ARCHITECTURE.md#opening-without-a-connection)). This is also so for a build served from your own machine, such as with `npm run preview`: with the server stopped, the address still opens what was last there.

**To switch it off for everybody**, set `OFFLINE_COPY` in `vite.config.ts` to `false` and release as usual. That build's `sw.js` removes the copy and then itself, on each player's next visit with a connection, and the page does the same; saved games and graphics stay. Leave it off for as long as players may still come who have the old one. Setting it back to `true` switches it on again.

- Going back to a release from before it was switched off, by `deploy.sh` on its own or by hand, switches the copy on again.
- Do not take `sw.js` away, by reverting or by any other means: a missing file does not remove a worker that a browser already has. It would go on keeping its old copy.
- `VELOX_OFFLINE=off npm run build` (or `on`; also `false`, `true`, `0`, `1`) says it for one build. `npm run release` builds without the copy.
- In one browser: developer tools, Application, Service workers, Unregister.

`?benchmark=compare` on the website or a build drives the benchmark's scenes with each cheaper way of drawing on trial (`src/core/trials.ts`) against the game as it is, and gives one text to copy and pictures to flick between.
`?trial=scale75,msaa2,probe2` plays with them on, any one or more; nothing is saved.

How the code fits together, and the options for the address: [ARCHITECTURE.md](ARCHITECTURE.md). The look of the city: [ART_BIBLE.md](ART_BIBLE.md).
