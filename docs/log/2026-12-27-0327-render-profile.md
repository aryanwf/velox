# Render profile per map

Branch `feat/render-profile`. A map other than the city describes its light and air in a `MapEnvironment` (`src/core/environment.ts`) and hands it to `render.setEnvironment`.

Based on the Snow team's draft in their `src/core/map.ts` and `docs/MAPS.md`, with these changes: rain or snow with an amount instead of `rain`, a `night` value for headlights and lamps, sun shafts, five grades that the city's weather and time of day will share, and mutable fields where a map may want to change them.

Works now: sun, sky light and its turn, fog, exposure, night, wetness, rain. Accepted but not drawn yet: shadows, grades, shafts, snowfall, fog tint towards the sun, and a mirror height other than 0.

Nothing calls `setEnvironment` yet, so the city looks the same. Checked: typecheck and graphics tests, one of them new. No screenshot and no `npm run play`.
