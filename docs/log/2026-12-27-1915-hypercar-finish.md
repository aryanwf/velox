# Hypercar: finishing

- **Gap over the dashboard:** closed with a matte panel between the hood and the firewall.
- **Light slivers in the cockpit in the rain:** the shader that folds the parked wiper away also caught half of the rubber strip at the foot of the windscreen. The strip is now matte cabin material. Anything rubber that lies only partly in that zone will do the same.
- **Checked through the menus:** bought for 60000, painted, striped, numbered, glass tinted, driven in Rush hour weave. Upgrades, tuning and the parts page were not exercised.
- **Checks:** typecheck and build pass, 437 tests pass. `npm run shot` cannot choose a car, so the same benchmark (seed 1, t 12, 1920x1080, high) ran once from a short script: Tessark 31 23.8 ms mean / 17.0 ms p95, hypercar 13.1 / 16.9 ms, 191 draws both, 0.95 and 0.92 million triangles. The first car's mean is above its p95, so a few very slow frames fell into its run. `npm run play` was not run.
- **Open:** the car is rated 875 and every race against opponents is capped at 680 or lower, so it can enter none of them. It can enter the events without a cap. An open event is a decision for Gameplay.

![From the driver's seat](images/2026-12-27-hypercar-cockpit.webp)
