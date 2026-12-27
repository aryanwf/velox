# Tools and commands

You need Node 22.12 or newer. The game is developed in desktop Chrome on an RTX 4070 laptop; other hardware and browsers have hardly been tried.

| Command | |
|---|---|
| `npm run dev` | the game, for working on it |
| `npm test` | unit tests |
| `npm run typecheck` | types only |
| `npm run shot` | repeatable screenshots, into `shots/` |
| `npm run play` | plays the game with real key presses and checks how it responds |
| `npm run ui` | steps through menus for screenshots |
| `npm run release` | the finished game, in `dist-release/Neon Street Racer`. The folder can be copied to any Windows 10 or 11 computer. |
| `npm run release:check` | starts that folder as a player would and tries it in Chrome |
| `npm run log:index` | brings the index of the log up to date |

The finished game and `npm run dev` keep separate progress, because a browser stores it per address. Settings, Save game moves it from one to the other.

How the code fits together, and the options for the address: [ARCHITECTURE.md](ARCHITECTURE.md). The look of the city: [ART_BIBLE.md](ART_BIBLE.md).
