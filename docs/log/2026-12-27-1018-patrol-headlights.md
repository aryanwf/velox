# Headlights of the patrol car

**What.** The patrol car drives with its headlamps on, so its front is no longer dark at night. Its light pools, shade and blur now fit its own 5.1 m body instead of the player's car.

**What was there already.** The log of #145 says that its lamps light nothing. That was wrong once `main` counted rivals as lit vehicles: `VehicleLights` gives pools to the player and the five nearest others, patrol cars included. So nothing was added for the road.

**How.**
- `src/vehicles/traffic.ts`: `look.head = 1` for patrol cars, 0 for a wreck. `Look.head` comes from #159.
- `src/render/vehicleBoxes.ts` (Graphics): rivals of kind `police` use the `police` entry of `TRAFFIC_SPECS`.

**Cost.** No extra draw calls or lights. The shader always loops over the same six cars. Frame time was not measured.

**Seen.** One pursuit at night with one patrol car, about 14 m behind the player: lamps, their reflection on the wet road, and the front of the car.

The picture was removed: it showed lettering that has been replaced since.

**Not seen.** The light pool by itself: street lamps and the player's own beams light the same stretch. A new test shows that a patrol car 20 m behind gets a pool from its own nose, and that seven of them never take more than the five places.

**Not tested.** Several patrol cars in a picture, a wrecked one, `npm run build`, the full test suite and `npm run play`.
