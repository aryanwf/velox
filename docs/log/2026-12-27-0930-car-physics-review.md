# Review of car rendering and tyre physics (PRs #76, #75)

Independent agent review of both together, on main with the wheeled #07. Typecheck, build, 151 tests and `npm run play` (twice) pass.

**#76, car rendering.** Merged through `feat/road-car-light`, where Graphics had already fitted it to the new car.

**#75, tyre physics.** Driven with real keys on the wet street: from 200 km/h to a stop, 4.5 s of throttle from there to 106 km/h, handbrake slide, reset, reverse, forward again. No value was ever NaN. On a test pad at 60, 100 and 170 km/h, dry and wet, a 0.8 s handbrake turn gives 22 to 41 degrees of slip, the same to both sides, and the car straightens by itself after release.

**Changed while merging**
- Pause and start belong to the menus since #57, so `onPress` and `padPause` are gone from `controls.ts`. `usingPad` stays for vibration.
- The driving hint no longer offers boost.
- `npm run play` failed now and then on steering. A trace showed a van alongside, rubbing against the car. The steering checks now run at a held speed, which passes through traffic, and look at the direction after the car has moved.

**Seen, for later:** releasing the brake at a standstill lets the car creep back at 0.5 km/h in reverse gear. After reversing for 4 s, driving forward again left the car 28 degrees off the road's direction. Traffic still hovers.

**Not tested:** gamepad, manual gears, sound, frame times.
