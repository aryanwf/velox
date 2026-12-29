# Playing

## Start

You need a graphics card made for games and a current Chrome. The finished game is for Windows.

- **In the browser:** https://veloxrace.pages.dev
- **The finished game:** open its folder and double-click `Start game.cmd`. Nothing is installed. `npm run release` makes that folder.
- **From the source:** with Node 22.12 or newer, run `npm install`, then `npm run dev`, and open the address it prints.

More: [latest progress](PROGRESS.md) · [how it is built](ARCHITECTURE.md) · [tools and commands](DEVELOPMENT.md) · [contributing](../CONTRIBUTING.md) · [credits and licences](CREDITS.md)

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
| Show frame rate | I | |
| Next music track | N | |

Everything can be changed in the settings. The car shifts gears itself unless you choose otherwise, and driving aids can be switched off one by one.

There are five music tracks, all made by the game itself. The music builds up as you go faster, tightens in a chase and on the last lap, and calms down in menus and pauses. Under Settings, Sound choose To fit the drive (as at first: one for the menus, one each for the city, motorway and snow, one for the police), Shuffle or a single track; N or the pause menu skips on. M mutes all sound.

The frame rate stands in the top corner: short (as at first), long with the drawn resolution and the graphics chip, or off. Press I to step through them, or choose under Settings, Graphics.

## What there is

| Map | Tracks | Conditions |
|---|---|---|
| Neon city | Boulevard (9.7 km), Market Loop (2.3 km), Copperyard (1.6 km), Ringway Nine (6.6 km) | rain, drizzle, storm or clear; night, dawn, day or dusk |
| Snow rally | Frozen Lake Stage (3.5 km, from start to finish) | evening sun, clear night or snowfall |
| Winter highway | Moorland Motorway (21 km) | several, by night and day |

Choose map, track and event in the menu. A race has three to seven rivals in four difficulties. The free run has no finish line: it gives points for speed and for passing cars closely. Online race puts up to eight players in a private room with a code, on the city circuits.

Progress is kept in the browser, on this computer only. The finished game and `npm run dev` keep separate progress. Settings, Save game writes it to a file and loads it again. A saved game that the game cannot read, or that a newer version wrote, is put aside before anything is stored over it: the title screen says so, and Settings, Save game offers it as a file.

## If it runs slowly

Settings, Graphics shows the chip the browser draws with. When that is no chip at all, or the one built into the processor, the title screen says so and lists the steps. On Windows with a separate graphics card: Settings > System > Display > Graphics, choose the browser and set it to High performance (on some versions under Options), then close the browser completely and open it again.

To measure how fast the game is on your computer, choose Settings, Graphics, Run benchmark, or add `?benchmark` to the address. The computer drives three fixed scenes, the city also from the driver's seat, for about three minutes, at 1920x1080 and quality high (`?benchmark&quality=low` for another one). Press Copy result at the end and paste the text where it is asked for. Keep the window in front; Esc stops. Your saved game and settings are not touched.
