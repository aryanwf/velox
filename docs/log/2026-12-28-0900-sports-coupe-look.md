# New factory look for the first car, and no company names

- **The first car** is off-white with one dark green band beside the middle, from the nose over the roof to the tail, and carries number 31. The grey panels are gone: they were a paint zone, so no new model was needed. It also has far less wear.
- **Its name** in the shop and in the results is "Sports coupe". The id `h7` stays, so saves keep working.
- **Old saves:** save version 7 gives the new look to a car still in the former factory paint, once. A paint or lettering chosen by the player stays, and so does a number of their own. `renewFactoryLook()` in `src/core/vehicleConfig.ts`, with a test.
- **New livery `band`** in the garage. With it the accent colour is used for the band alone; mirrors, wings and sills stay dark.
- **Lettering:** the made-up maker's name on all cars turned out to belong to real companies. It now says "WORKS" and "WORKS RACING TEAM". Every number gets a plate by the same rule. Three small markings on the first car are gone.

![Sports coupe](images/2026-12-28-sports-coupe-31.webp)

**Tested:** typecheck, 71 vehicle, career, save, session and UI tests, pictures in the showroom. **Not seen:** the car on the road, in the menus and as a rival.
