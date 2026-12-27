# Review of conifers, highway ramps and forest (PRs #94, #102, #105)

Independent agent review of the three as one branch, merged through #105. Typecheck, build, 232 tests and `npm run play` pass.

Autopilot on `varnmoor` for 40 s in live traffic: 125 to 133 fps at 1920x1080, 289 to 314 draw calls, one contact, no NaN, no console errors. Looked at the forest at night.

The changes to shared code are safe for the city: `surfaces.depth()` and `LAYER.SHADOW_ONLY` are new, and the shadow lookup only runs where shadow maps are on.

**Open:** the author saw one frame of 455 ms just after loading; not looked into here. **Not tested:** day and dusk with the forest, the service area, the trees on the snow map.
