# Vehicle dynamics

Issue #12, first part. The user played the placeholder and said "there is not much physics".

## What was done

- `src/game/dynamics.ts`: the hero is a rigid body with mass and yaw inertia. Heading and direction of travel are separate, so it slips, slides and recovers.
- Four sprung and damped hover pods carry heave, roll and pitch. Road unevenness and kerbs come in through the pods.
- Side force saturates with slip angle and depends on the load on each axle, on braking, and on standing water (the same puddle map as on screen, from stage 3 on).
- Jets with lag, a power limit and air drag; a boost that runs empty and recharges; brakes that share grip with steering; a handbrake that loosens the rear.
- Contact with the barriers and simple contact with traffic exchange momentum. Spins, wrecks and sparks belong to #13.
- The camera lags sideways and moves back under thrust. The rest of the camera work follows.
- Keyboard and gamepad. `?tune=1` opens sliders for every value in `src/game/tuning.ts`.

## Custom dynamics, not Rapier

- The street is flat, straight in simulation space and endless, with one detailed car and simple boxes. A general solver would add little beyond collisions.
- How a hovercar grips and leans is ours to design either way. In Rapier it would be the same force code, applied from outside.
- Fixed steps, a float64 distance and a reset from the seed stay under our control, which replay and the floating origin need. Rapier uses float32 positions, so it would have to be re-centred.
- No WebAssembly to load, and tests run in plain Node.
- **Cost:** we write car-to-car contact ourselves. Reconsider if debris or stacked wrecks are wanted.

This is a judgement; Rapier was not benchmarked.

## Simulated and faked

| Simulated | Faked |
|---|---|
| Mass, yaw inertia, slip, drag, power limit, load on each axle | Leaning into turns: the pods apply a torque for it |
| Spring and damper per pod | The field also pulls down when stretched |
| Impulses at the point of contact | Traffic cars change speed and shift, but do not rotate |
| Grip lost in puddles | Curves are visual only, with no sideways force |
| | Steering assist: aims for a direction and countersteers. The slider "Steering assist" turns it off |

## Measurements

Dry road, from the simulation: 0 to 100 km/h in 3.8 s, 0 to 200 in 10.5 s, top speed 240 km/h, 270 with a full boost, 200 to 0 in 98.5 m and 3.9 s. Hitting a coupe at 200 against its 108 leaves 153 and 172 km/h; a truck, 116 and 136.

## Problems on the way

- Pods first could only push. Under braking the rear came off the ground and the nose dipped 11 degrees. With a field that also holds the car down it is about 3 degrees.
- The handbrake first turned the car 68 degrees in 0.6 s, too much for a 13 m wide road. It is now about 44.
- The key-press check for the up arrow failed twice when it ran after the steering keys: 16 km/h gained in 1.5 s, no crash counted. A separate straight run gained 38 km/h in 2.4 s. Slow contact with a car ahead is the likely cause, but it was not confirmed. The check now runs before steering.

## Next

Sense of speed: the user finds 150 and 200 km/h too similar.
