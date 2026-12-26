# Real corners, and roads of any width

Issues #81 and #12.

## Corners

- The car drives the curve, slope, banking, crests and dips of the track. Curvature turns the road under it; slope and banking pull on it.
- Assisted steering follows a bend as far as the self-straightening reaches (45 % of the grip). Gentle bends of the boulevard almost drive themselves; tight corners need the player. Below walking pace the wheels point along the bend.
- `cornerSpeeds.ts` works out once per track how fast every point may be passed so that all later bends still work. Autopilot and traffic brake by it, each with its own daring.
- The camera looks into bends and tilts with slopes.

## Roads

- Lanes, edges and barriers come from the track. A narrow road without lanes gets two lines to drive.
- **Traffic per map:** city 12 cars; highway 30, a rush hour with a speed per lane (85 to 133 km/h from right to left), trucks only in the two right lanes, keep right unless overtaking, and merging before a lane ends; snow none.
- **Snow:** studded tyres. Beside the road lie lumps and deep snow with a lot of drag, then a bank that leads the car back. The solid limit stands 7 m past the edge.
- **Speed feel:** no plateau any more, and it runs to 335 km/h on the highway. Values: 0.10 at 150, 0.30 at 200, 0.54 at 250 and 0.97 at 330 km/h there; 0.14, 0.42 and 0.75 at 150, 200 and 250 in the city.

## Checks (simulation only, no browser: memory was short)

| Autopilot | Distance | Crashes | Most sideways |
|---|---|---|---|
| Proving ground, 62 s, corners down to 18 m | 1.54 km | 0 | 1.1 g |
| Snow, 40 s | 0.76 km | 0 | 0.6 g |
| Highway, 30 s | 1.20 km | 0 | 1.35 g |

## Dead ends

- Steering back to the lane as firmly on snow as on asphalt made the car weave in ever wider turns. The autopilot now does everything more gently where there is less grip. It still swings around, and drives at only 45 % of the grip.
- Looking ahead for bends per car and step took most of the simulation time; hence the profile.

## Not done

- Nothing of this has been seen on screen.
- The highway costs about 1.5 ms per simulation step on the overloaded laptop. That needs a measurement on a quiet one, and probably work.
- The hero model does not tilt with the slope of the road yet (Vehicles), and the oncoming carriageway is empty.
