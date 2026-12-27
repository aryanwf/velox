# Review of the highway (PRs #83, #91)

Independent agent review, one branch for both, on main with real corners. Typecheck, production build, 215 tests and `npm run play` pass.

Autopilot on `varnmoor` for 40 s and 1.7 km, in live traffic: no contact, no NaN, no console errors, 127 to 134 fps at 1920x1080, 247 to 264 draw calls. Looked at cloudy night live and at one still by day.

`MapEnvironment.haze`, which the author asked to have checked, only replaces the city's haze when a map sets it. The city is unchanged.

**Open**
- By day the tail lamps are dark. #86 should fix that.
- By day the road just around the car stays sharp while the rest is blurred, so a rough patch seems to travel with it (Graphics).
- The bridge ramps are plain blocks by day.

**Not tested:** clear night and dusk, the rest of the 21 km, top speed.

**#94, conifers, is not merged:** its author asks to hold it until there is a screenshot, and nothing on main uses the trees yet.
