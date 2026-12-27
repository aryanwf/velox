# New factory look for the first car, and no company names

- **The first car** is off-white with one dark green band beside the middle, from the nose over the roof to the tail, and carries number 31. The grey panels are gone: they were a paint zone, so no new model was needed. It also has far less wear.
- **Its name** in the shop and in the results is "Tessark 31". The id `h7` stays, so saves keep working.
- **Old saves:** save version 7 gives the new look to a car still in the former factory paint, once. A paint or lettering chosen by the player stays, and so does a number of their own. `renewFactoryLook()` in `src/core/vehicleConfig.ts`, with a test.
- **New livery `band`** in the garage. With it the accent colour is used for the band alone; mirrors, wings and sills stay dark.
- **Lettering:** the made-up maker's name on all cars turned out to belong to real companies. It now says "TESSARK" on the first car, "RALLY TEAM" on the hatch and the saloon, and "WORKS" on the others. Every number gets a plate by the same rule. Three small markings on the first car are gone.

- **Muscle coupe:** one cream band off to the side instead of two stripes.
- **Rally hatch:** turquoise with black mud flaps. Its rivals are plum, ochre and graphite.
- **Rivals in circuit races** keep dark splitters and stripes; they no longer take the green of the first car.
- **The lamps on the spine** of the first car stay dark.

![Tessark 31](images/2026-12-28-sports-coupe-31.webp)

**Tested:** typecheck, vehicle, career, save, session and UI tests, pictures in the showroom. **Not seen:** the car on the road, in the menus and as a rival.
