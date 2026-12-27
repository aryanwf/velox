# 2026-12-28 02:00: speed cameras on the highway

![Gantry and flash, by night and day](images/2026-12-28-highway-cameras.webp)

- A slim gantry at each camera: one post on the verge, an arm over our four lanes, a housing per lane, and a plate that announces it 300 m before.
- A white line across the lanes where the speed is taken, with short marks on the last 13 m.
- Two quick flashes when the player or a rival crosses the line at more than 130 km/h. They follow from where the car is, not from a timer, so frozen frames show them. They light the road and what stands beside it, not the car itself.
- **Places are shared now**: `src/core/speedCameras.ts`, read by the mode and by the map. Tracks without an entry keep the even spacing of before.

| Before | Now | Why |
|---|---|---|
| 1.80 km | 1.80 km | |
| 3.40 km | 3.24 km | clear of the exit sign and the lane that opens there |
| 5.00 km | 5.70 km | behind the river bridge, whose view stays free |
| 6.60 km | 7.64 km | past the junction |
| 8.20 km | 9.40 km | just after the tunnel |

The run is 1.2 km longer. Averages from before were measured in other places, so saved bests are not quite comparable.

- The sign gantry at 4.9 km is gone: it stood across the view of the bridge. No signs on the 750 m before it any more.

## Results

All 303 tests and the build passed; after them only that sign was removed, and `tsc` repeated. Five stills without console errors. Frame time was not measured.
