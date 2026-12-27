# 2026-12-27 23:30: landmarks on the highway

![River bridge by night and dusk, tunnel mouth and tube](images/2026-12-27-highway-landmarks.webp)

- **River bridge**, 5.0 to 5.6 km: two towers of 66 m with cables on both sides, floodlit, red beacons on top, over a frozen river 34 m below.
- **Hill tunnel**, 8.8 to 9.3 km: two tubes with tiles, lamps and escape signs. Sun and sky fade out inside, also for the road. Rain and snow stop there (`uShelter`).
- **Skyline of Varnmoor** in the sky, small, ahead of the start straight.
- The 10 km sprint passes both the bridge and the tunnel.
- `createGroundAt` is now the one source for ground height, for the ground, trees and village lights.
- **Shadows by day and dusk** (#100) checked on screen: trees on banks, cables and signs on the road.

## Results

`tsc`, build and all 252 tests pass; after them only one haze value changed. One run each, 1920x1080, `high`, 300 km/h:

| | Bench, mean / p95 | Live |
|---|---|---|
| Bridge, night | 8.37 / 11.90 ms | 126 fps |
| Tunnel, night | 7.50 / 11.20 ms | 130 fps |
| Bridge, day | 10.91 / 15.00 ms | 91 fps |

**Day is over the goal of 8.5 ms.** Shadows are drawn by day and not at night, so they are the likely reason. That was not measured apart, nor was a stretch without a landmark.

## Found on the way

- Render's haze grows without limit below the height of the road, so the valley glowed orange. This map now has none; the cones under lamps are separate.
- The first valley left a gap of 7 m to the ground beside the road, with sky in it.
