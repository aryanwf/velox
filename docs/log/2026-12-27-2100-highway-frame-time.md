# 2026-12-27 21:00: highway frame time, and the pause after loading

## Kept

- **Light:** two lamp posts per point instead of three, and only the arm over that carriageway. Cars further than 90 m, or 24 m to the side, are skipped.
- **Snow:** no fine relief where a pixel cannot show it, and no lamp light more than 60 m from the road.
- **Trees:** beyond 850 m only those within 62 m of the road, which hide the rest. Models give way to pictures at 72 m instead of 85 on `high`.
- **Reflections on the car** see 160 m, so blocks further away are no longer drawn into them.

Production builds, alternating in one browser, 1920x1080, `high`, 300 km/h. "Wait" is the time the page waits for the GPU at the end of each frame. "Before" already has the change to the reflections.

| | Before: frame / wait | After: frame / wait |
|---|---|---|
| Five pairs, laptop busy | 13.50 / 8.25 ms | 9.96 / 6.04 ms |
| Four pairs, earlier | 9.33 ms / not measured | 9.33 ms / not measured |
| Six runs, laptop quiet | not measured | 6.95 / 4.61 ms |

The wait was shorter in all five pairs. In the four earlier pairs the frame time was the same, so **the gain is likely but its size is not known**. The quiet runs are under the goal of 8.5 ms, but without shadows, which came with #100 afterwards.

The change to the reflections was not timed on its own. Stills went from about 560 to 660 draw calls to 320 to 350; a still draws all six sides of the reflection, a driven frame one.

## Not solved: one long frame after loading

- About one load in five pauses once for 290 to 450 ms, within half a second of the start. Seen in development and production builds.
- The page itself is idle for more than 90 % of that frame, so the wait is in the browser or the driver. Which of the two, and for what, is not known.
- Waiting for the GPU three times behind the loading screen did not cure it.
- Drawing behind the loading screen until 60 frames in a row came regularly: no pause in six loads, but six are too few to tell. In the next run the first load was not ready after 90 s, for an unknown reason. **Not included.**
- It happens while the loading screen fades out over 600 ms. A link was not tested.

## Speeds

With #99, 150, 250 and 330 km/h look plainly different: the car fills 21, 18 and 15 % of the frame width.

## Mistakes on the way

- The 455 ms reported in #105 came from a page opened with `t=`, which skips the warm-up. The pause also exists without it.
- One good run looked like a cure for the pause. The next one disproved it.
