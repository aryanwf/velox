# Traffic on wheels, with signals

## Done
- All six types stand on wheels that fit `TRAFFIC_SPECS`. Pods and flyers are gone: code, GLB and Blender source.
- Six wheel designs in one GLB: three alloys, a van steel wheel, a heavy front wheel and a heavy twin rear wheel. One instanced mesh per design.
- Spin comes from the distance driven, front steer from the turn rate and wheelbase. The body rolls and pitches; the wheels stay on the road.
- Round arches with liners, standing brake discs and calipers, exhausts, axles, leaf springs on the truck.
- Signals: brake lights, indicators, hazards, stuttering lamps on wrecks, scrapes, dents and cracked glass with `damage`, a number plate per vehicle, and a dithered fade between levels of detail.

## Decisions
- Bodies are still drawn at their old heights and lowered onto the axles at the end, so no outline had to be redrawn.
- Brake discs belong to the body, because they do not turn with the wheel in this model.
- Plates use a small glyph texture drawn at start-up.

## Models
| Type | Near + glass | Middle | Far | GLB |
|---|---|---|---|---|
| coupe | 27,326 + 1,604 | 5,195 | 1,104 | 1,131 KB |
| van | 28,828 + 1,780 | 5,102 | 929 | 1,137 KB |
| truck | 23,090 + 762 | 5,247 | 927 | 1,022 KB |
| sedan | 28,328 + 1,755 | 5,224 | 1,034 | 1,167 KB |
| suv | 29,611 + 2,236 | 5,674 | 1,078 | 1,212 KB |
| bus | 32,274 + 2,000 | 5,544 | 930 | 1,249 KB |

Wheels, triangles each: coupe 4,436, sedan 4,436, suv 5,492, van 6,418, heavy 6,992, dual 7,592. One GLB, 1,060 KB.

## Performance, stage 6
| 1920x1080, high | t=24.75 | t=119.25 |
|---|---|---|
| Draw calls without / with traffic | 116 / 132 | 117 / 149 |
| Triangles without / with traffic | 606k / 765k | 602k / 978k |
| Mean ms without / with traffic | 6.25 / 7.52 | 6.30 / 7.82 |
| p95 ms without / with traffic | 8.10 / 9.20 | 7.70 / 9.60 |

Measured before the last merge of main. "Without" leaves traffic, parked vehicles and their wheels out of the scene.

After merging #77 (road car) the whole game at t=119.25 takes 9.87 ms mean and 13.20 ms p95, with 173 draws and 1,096k triangles. That run has no "without traffic" partner.

## Checks
- Typecheck and build pass; 147 tests pass, all after the last merge.
- Indicators on both sides were seen on screen with cars that the game itself was driving.
- Brake lights, hazards, failing lamps and dents were seen by forcing the values. A search of 240 s of play found no hard-braking or wrecked car 3 to 16 m ahead.
- The brake light views were taken before the wheels went on; the lamp code has not changed since.
- Steering of the front wheels was not checked on screen.
- Not tested: `npm run play`, other quality presets.

## Failures and dead ends
- Interpolated fade values just under 1 let the dither eat into lamps that should be solid. The threshold is now 0.999.
- Punching the steel wheels gave empty meshes until ring and cutters were closed solids.
- A merge conflict went unnoticed and cost one failed screenshot run.
- Every Cycles job ran on the GPU. Blender's Python, booleans and decimation run on the CPU.

## Known problems
- **Over the triangle budget in busy spots:** traffic and parked cars add 376k triangles at t=119.25, mirror included. The budget for all vehicles is 400k. Near models have 23-32k triangles plus glass and wheels.
- Fast wheels can seem to flicker or turn backwards: there is no blur on the spokes.
- Beyond 20 m (11 m for parked vehicles) the wheels are part of the body model and do not turn. The mirror always shows these.
- A wreck keeps round tyres, and its dents look wavy up close, most of all on the bus.
- There is no contact shadow under traffic. It needs the contact shade from `feat/car-rendering`.
- World still lowers parked vehicles by 0.7 x `hoverHeight`. `traffic.ts` adds that back (`PARKED_SAG`); remove both together.

## Next
Articulated lorry, coach and pickup, then the police road car.
