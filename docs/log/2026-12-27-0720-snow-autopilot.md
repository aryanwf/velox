# 2026-12-27 07:20: the autopilot learns to drive on snow

It crashed 7 times on the 3.9 km of Whitepine.

## What was wrong

First guess: other cars, or braking too late. Both wrong or not enough. There is no traffic on the stage, and a trace of the seconds before each crash, taken in Node without a browser, showed the car swinging wider and wider on a dead straight road until it hit the edge of the run-off. The autopilot asks for a speed across the road, and an error of 2 m/s already used nearly all the grip. On asphalt the car follows at once; on snow it answers late and swings past.

## Changes, on low grip only

- It allows for 0.4 s of its own sideways movement and corrects 30 % of an error at once.
- It takes bends with 38 % of the grip instead of 45 %.
- It reads the grip up to 40 m ahead, so it slows down before ice.
- Its plans use the braking, acceleration and time for a lane change that the grip allows, not those of asphalt.

## Results

Whole stage in Node, crashes and time per seed:

| | Seed 1 | Seed 2 | Seed 3 |
|---|---|---|---|
| Before | 5, 263 s | 10, 315 s | 2, 234 s |
| Braking and ice only | 3, 242 s | 2, 243 s | 2, 244 s |
| Final | 0, 209 s | 0, 230 s | 0, 224 s |

Seeds 4 to 6 also finish without a crash. Boulevard, Copperyard and Varnmoor, dry and wet, 90 s each: exactly the same position as before, to the last digit.

Dead ends: correcting less (20 %) leaves it off the road for 40 s and more; correcting more (40 %) brings crashes back.

`tests/snow/pilot.test.ts` keeps it that way.

## Seen on the way

On Copperyard in the wet the autopilot crashes twice in 90 s, before and after this change.
