# Lorry, coach and pickup

**What.** Three new vehicles, mainly for the highway: an articulated lorry whose trailer turns at the kingpin, a touring coach, and a crew-cab pickup. All are our own designs. Their first lettering has been replaced since.

| Triangles with wheels and glass | Near | Middle | Far |
|---|---|---|---|
| lorry, tractor | 14,516 | 4,900 | 867 |
| lorry, trailer | 13,080 | 3,176 | 1,128 |
| coach | 19,129 | 5,181 | 936 |
| pickup | 19,059 | 5,225 | 1,052 |

**How.**
- Tractor and trailer are both drawn from the kingpin, because the road tilts every vehicle about its own origin. `TrafficCarState.hinge` can set the angle between them. The game does not write it, so it follows from the turn rate.
- The highway has its own mix, `HIGHWAY_TRAFFIC_WEIGHTS`: no city buses, but lorries, coaches and pickups. Elsewhere only the pickup is new. This is a two-line change in `src/game/traffic.ts`.
- Vehicle types without a car on screen are no longer submitted for drawing.

**Dead end.** The first coach came out torn, with 46,000 triangles. Its sloping nose had pushed the last body sections behind the ones before them, so the body folded and every cut into it failed. The sections are now further apart, and `dryrun.py` reports folded bodies before a build. The pickup's tail lamps also lit its flanks at first.

**Seen.** One look by day on the motorway: each vehicle from behind the player and from the rear, lorry and coach also from the front. They stand on their wheels, and the trailer sits on the tractor while changing lanes.

The picture was removed: it showed lettering that has been replaced since.

**Open.**
- The lorry's hit box is one straight 16 m block that does not bend with the trailer.
- The trailer's tail may float or sink by up to about 15 cm where the slope changes quickly. This is an estimate from the earlier handover, not something I saw.

**Not tested.** Frame time, night, the city with pickups, the lorry in a tight bend or a crash, the front of the pickup in the game, the fade between levels of detail, `npm run build`, the full test suite and `npm run play`.
