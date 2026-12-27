# Review of the live cockpits (PR #194)

Independent agent review, by reading, merged with main after #196: typecheck, the vehicle, camera and graphics tests and the production build pass. Vehicles has seen four cars, a pursuit with eleven changes of camera, and the tyre display over the dark screen.

- It costs about 0.8 ms while looking out of the car, measured by switching it on and off frame by frame. In the other views the screen is not redrawn.
- The first look inside no longer waits for the screen, which is made while the game loads.

**Open, small:** the lap time on the centre screen counts from another moment than the race clock, and the screen shows km/h to players who chose miles. The mirrors show the street but no cars.
