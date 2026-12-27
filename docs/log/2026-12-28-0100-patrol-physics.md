# The patrol car's own physics

The police looked like a 5.1 m saloon but drove with the size, weight and engine of the 4.6 m H7, so bodies overlapped by up to 25 cm at each end.

`PATROL_CAR` in `src/game/car/cars.ts` takes its size and weight from the model's entry in `vehicleSpecs.ts`: 1850 kg, four driven wheels, about 310 kW, strong brakes that hardly fade. Measured on the pad: 4.3 s to 100 km/h, 295 km/h, 34 m from 100 to a stop. A first version with 366 kW took 3.5 s, less than the player's H7, and was cut back.

Contact already used the size of each car's own data. A test now checks it for every car on sale and the patrol car: bumpers and doors meet within 2 cm of where they are drawn.

Not seen in a browser. How hard a pursuit is with the heavier car was not measured.
