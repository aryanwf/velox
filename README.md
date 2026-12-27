# Neon Street Racer

A racing game that runs in the browser: road cars with tyre physics, on wet city streets at night, a winter motorway and a snow stage, against rivals and through traffic. Built with Three.js, Vite and TypeScript. Everything it needs is bundled, so it runs without a network.

## Run it

Needs Node 22.12 or newer and desktop Chrome with a real graphics card. It is developed on an RTX 4070 laptop; other hardware has hardly been tried.

```
npm install
npm run dev
```

Then open the address it prints and press Enter. For the finished build: `npm run build`, then `npm run preview`.

## Play

| | Keyboard | Gamepad (Xbox names) |
|---|---|---|
| Accelerate, brake | Up / W, Down / S | right and left trigger |
| Steer | Left / A, Right / D | left stick or d-pad |
| Handbrake | Space | A |
| Gear up, down | E, Q | right and left bumper |
| Put the car back on the road | R | X |
| Pause | Escape or P | Menu |

The game shifts gears itself unless you choose otherwise.

Every track has a race against three to five rivals, in four difficulties. The free run has no finish line: it gives points for speed and for passing cars closely. Choose map, route and event in the menu.

## Tracks

Choose one in the menu, or go straight to it with `?track=` in the address, for example `http://127.0.0.1:5173/?track=copperyard`.

| `track=` | Name | Map | |
|---|---|---|---|
| `boulevard` | Boulevard | city | 9.7 km of long streets; the default |
| `lantern-mile` | Lantern Mile | city | 2.3 km, flowing |
| `copperyard` | Copperyard | city | 1.6 km, tight street corners |
| `ringway` | Ringway Nine | city | 6.6 km, fast, elevated road and tunnel |
| `varnmoor` | Varnmoor Ring | highway | 21 km of winter motorway |
| `whitepine` | Whitepine | snow | 3.9 km rally stage through the forest and over a frozen lake |

## Work on it

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code fits together, address options and test tools
- [CONTRIBUTING.md](CONTRIBUTING.md): how changes are made and reviewed
- [docs/ART_BIBLE.md](docs/ART_BIBLE.md): the look of the city at night
- [docs/log](docs/log): what was done, measured and learned, in order

| Command | |
|---|---|
| `npm test` | unit tests |
| `npm run typecheck` | types only |
| `npm run shot` | repeatable screenshots, into `shots/` |
| `npm run play` | plays the game with real key presses and checks how it responds |
| `npm run ui` | steps through menus for screenshots |
