# 2026-12-27: handover of the snow map

**In main:** Whitepine with evening and night, forest, lake, finish area; conifers shared with the highway; menus and rally event.
**Branch `feat/snow-rally`** (worktree `neon-street-racer-snow`): snowfall, softer colours, pillows of snow, rally picture script.

## Where things are
- `src/world/snow/field.ts`: shape of the snow, once in TypeScript and once in GLSL. **Change both together.** `relief` is what tyres feel.
- `ground.ts` snow shader, `sky.ts` sky and mountains, `index.ts` the three tables of light (`EVENING`, `NIGHT`, `SNOWFALL`), `light.ts` glow, sparkle and the share of car light, `roadside.ts` props, `stopArea.ts` service vans and lamps.
- `src/world/shared/`: `Batch` and conifers. `tools/blender/snow/`: models. `scripts/snow/`: textures, sky, pictures.
- Render parts (`mapShadows.ts`, grades, mirror) belong to Graphics. Our grade in `grades.ts` is `snowEvening`; `goldenHour` belongs to the city's evening.

## Pictures and checks
- `node scripts/snow/look.mjs --at 40,1500 --query "weather=night"`; `drive.mjs` drives the whole stage; `rally.mjs` goes through the menus into the race.
- Browser and full test runs only through `heavy2.ps1`; `git stash` is shared by all worktrees, so use commits.
- Run the typecheck after every merge, before pushing. Two merges with the same fix can both be kept.
- The reel lies in `%TEMP%\opencode\reel2`. Never commit it.

## Open
- Against the reel: its car is caked in snow from the start and throws lumps from every wheel (Vehicles, Graphics); the HUD darkens the sky at the top in portrait (UI).
- Triangles: 1.36 to 1.55 M in motion before #100; a still frame counts about 3 M. Not measured since.
- Frame time at night and in snowfall not measured.
- The simplest tree model has a branch picture cut off at the top and bottom (`tier_a`).
- Ideas: service vans in rally colours, more spectators at the corners, a camera helicopter.
