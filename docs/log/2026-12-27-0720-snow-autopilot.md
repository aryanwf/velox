# 2026-12-27 07:20: the autopilot on snow

It crashed 7 times on the 3.9 km of Whitepine.

## Outcome

**No change to the autopilot.** While this was being worked on, main got races on a shared racing line (#110), and that alone solves it. Measured in Node, whole stage, six seeds:

| | Crashes | Time |
|---|---|---|
| Before both | 5, 10, 2 (three seeds) | 263, 315, 234 s |
| Main with the racing line | 0 on all six | 187 to 192 s |
| The same plus my patch | 0 on all six | 201 to 234 s |

My patch made the car slower and nothing better, so it is gone. What stays is a test, `tests/snow/pilot.test.ts`.

The rally event (Whitepine, three opponents) also runs in Node at three difficulties: everybody finishes, nobody touches the edge. The opponents need 145 to 171 s, the autopilot in the player's car about 216 s.

## What was wrong before

There is no traffic on the stage. A trace of the seconds before each crash showed the car swinging wider and wider on a dead straight road: the autopilot corrected its place on the road as hard as on asphalt, but snow answers late. If that ever comes back away from the racing line: allowing for 0.4 s of its own sideways movement and correcting 30 % of an error at once cured it; 20 % and 40 % did not.
