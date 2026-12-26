# Contract for road cars

The user changed direction: road cars with wheels, in the manner of Forza, instead of hovercars.

**Added**
- `VehicleSpec`: `wheels` (position, radius, width, steered, driven), `wheelbase`, `trackFront`, `trackRear`, `centreOfGravity`. All derived from two axles per car, so they cannot disagree.
- `PLAYER_SPECS`: the #07 and five more cars to come (hot hatch, muscle coupe, rally saloon, GT, hypercar). `HERO_SPEC` is the #07.
- `WheelState` and `PlayerState.wheels`, `reversing`, `exhaustFlame`. Optional until Gameplay writes them.
- Attach points for exhausts, wheels, headlamps and the driver's eyes.
- `VehicleConfig`: slots are now bumpers, hood, skirts, spoiler, rims and tyres. Every model has its own factory paint; the new ones are pristine.

**Kept for now, marked deprecated:** `pods`, `thrusters`, `hoverHeight`, `PodState` and the `thruster_*` attach points, because physics, spray and parked cars read them. The #07 keeps its old pod positions: the hover physics is tuned to them and a lane-change test failed by 2 cm with the new ones.

**Checks:** typecheck, build and tests. No screenshot: the placeholder hovercar stays until the road car lands.
