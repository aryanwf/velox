# Review of real corners (PRs #66, #71, #80, #87, #90, #93, #96, #99)

Independent agent review of one combined branch, merged through #99. Typecheck, production build, 208 tests and `npm run play` pass.

| Copperyard, 1920x1080, `high` | |
|---|---|
| Autopilot, one lap of 1600 m | 89 s, about 130 fps, no NaN, no console errors |
| Contacts counted as crashes | 3, all after 1040 m |
| Tightest corner, 17 m radius, 60 frames | 11.9 ms mean, 31.2 ms p95 |
| Draw calls, triangles there | 196, 1.1 M |

The p95 comes from a short run on a busy laptop, so read it as a warning, not as a result.

Stills of the tight corner, and of the tunnel and the elevated road on Ringway, look right: buildings close behind the bend, kerbs, barriers and arrows follow it.

**Resolved while merging:** the road car's contact shadow was made before placements existed and would have been bent with the road; it is `fixed` now. Flyers appear only in the city.

**Open**
- The hero does not lean with slope and banking yet. This matters on the snow and highway maps, not in the city.
- The autopilot touches something three times in the last part of Copperyard.
- `whitepine` runs through the city until the snow map lands.

**Not tested:** a lap by hand, Ringway beyond the two stills, Lantern Mile.
