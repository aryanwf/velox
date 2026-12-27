# Weather and time of day in the menu, garage bars, graphics texts

## What was done

- **City weather:** a map may now offer times of day beside its weather (`MapOffer.times`, `RaceSetup.time`, `?time=`). The race setup then asks for "Weather" and "Time of day". The highway and the snow map keep one list, "Weather and light".
- The city's lists stay empty until `feat/weather` is in, so nothing new shows yet. The first entry is the standard one: rain, night.
- **Garage bars** start low enough for the hatch and leave room for a hypercar. A test holds every car against them, stock, on rain tyres and with everything fitted, and an assumed hypercar (420 km/h, 2.0 s, 1.55 g, 22 m).
- **Graphics texts:** "Adjust resolution" said it lowers the picture "for a moment". It stays lower until the game runs smoothly again, and now says so. "Quality" says what it changes.

## Found

`src/game/index.ts` sets `road.wet` to 1 from stage 3 on, whatever the weather. A clear day would drive like rain.

## Checks

Typecheck, 24 career and UI tests. Not seen in a browser; the two rows cannot show before `feat/weather`.
