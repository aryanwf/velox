# Neon Street Racer

A racing game that runs in the browser. You drive road cars with tyre physics on wet city streets at night, on a wide winter motorway and on a snow stage through a forest. There are races against rivals, time trials, police pursuits, score attacks in traffic and a career with a garage. It works without an internet connection.

## Start it

**To play:** `npm run release` puts the finished game into `dist-release/Neon Street Racer`. That folder can be copied to any Windows 10 or 11 computer. A double-click on `Start game.cmd` opens the game; nothing has to be installed.

**To work on it:** you need Node 22.12 or newer.

```
npm install
npm run dev
```

Then open the address it prints.

Play it in a current desktop Chrome on a computer with a real graphics card. It is developed on an RTX 4070 laptop; other hardware and browsers have hardly been tried.

## Controls

| | Keyboard | Gamepad (Xbox names) |
|---|---|---|
| Accelerate, brake | Up or W, Down or S | right and left trigger |
| Steer | Left or A, Right or D | left stick or d-pad |
| Handbrake | Space | A |
| Gear up, down | E, Q | right and left bumper |
| Change camera | C | press the right stick |
| Look back | V | B |
| Rewind | Backspace | Y |
| Put the car back on the road | R | X |
| Pause | Escape or P | Menu |

Everything can be changed in the settings. The car shifts gears itself unless you choose otherwise, and driving aids can be switched off one by one.

## What there is

| Map | Tracks | Conditions |
|---|---|---|
| Neon city | Boulevard (9.7 km), Market Loop (2.3 km), Copperyard (1.6 km), Ringway Nine (6.6 km) | rain, drizzle, storm or clear; night, dawn, day or dusk |
| Snow rally | Frozen Lake Stage (3.5 km, from start to finish) | evening sun or clear night |
| Winter highway | Moorland Motorway (21 km) | several, by night and day |

Choose map, track and event in the menu. A race has three to seven rivals in four difficulties. The free run has no finish line: it gives points for speed and for passing cars closely.

Progress is kept in the browser, on this computer only. The finished game and `npm run dev` keep separate progress.

## Work on it

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code fits together, address options and test tools
- [CONTRIBUTING.md](CONTRIBUTING.md): how changes are made and reviewed
- [docs/ART_BIBLE.md](docs/ART_BIBLE.md): the look of the city at night
- [docs/log](docs/log): what was done, measured and learned, by day and team

| Command | |
|---|---|
| `npm test` | unit tests |
| `npm run typecheck` | types only |
| `npm run shot` | repeatable screenshots, into `shots/` |
| `npm run play` | plays the game with real key presses and checks how it responds |
| `npm run ui` | steps through menus for screenshots |
| `npm run release` | the finished game in a folder |
| `npm run release:check` | starts that folder as a player would and tries it in Chrome |
| `npm run log:index` | brings the index of the log up to date |

## Credits

**All cars, people, places, companies and brands in the game are invented.** Any likeness to real ones is unintended.

The car, traffic, tree and roadside models, the signs, the icons, the sounds and the music are our own work, made by the scripts in `tools/` and `scripts/` or by the game itself while it runs. What comes from others:

| What | By | Licence |
|---|---|---|
| [Three.js](https://threejs.org) 0.188 | the Three.js authors | MIT |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) 1.3, which unpacks the models and comes with Three.js | Arseny Kapoulkine | MIT |
| [Space Grotesk](https://github.com/floriankarsten/space-grotesk), the typeface | the Space Grotesk Project Authors | SIL Open Font License 1.1 |
| Wall, rust and pavement textures from [Poly Haven](https://polyhaven.com): Concrete Wall 004 and 006, Brick Wall 006, Plastered Wall 03, Large Grey Tiles, Rusty Metal Sheet, Rust Coarse 01, Worn Corrugated Iron, Concrete Pavement | Dario Barresi, Charlotte Baglioni, Jan Burghardt, Rob Tuytel, Amal Kumar, Dimitrios Savva, Rico Cilliers, Jenelle van Heerden | CC0 1.0 |
| Asphalt026C and ManholeCover005 from [ambientCG](https://ambientcg.com) | Lennart Demes | CC0 1.0 |
| Rocky Ridge (Pure Sky), the sky of the snow map, from [Poly Haven](https://polyhaven.com/a/rocky_ridge_puresky) | Greg Zaal, Jarod Guest | CC0 1.0 |

Pages, downloads and changes per file are listed beside the files: [city](src/world/assets/LICENSES.md), [snow](src/world/snow/assets/LICENSES.md), [conifers](src/world/shared/conifers/LICENSES.md), [font](src/ui/assets/LICENSES.md). The finished game carries all licences in its folder `licences`.

The game itself is private and has not been released under any licence.
