# Art Bible: the city at night

What the city should look like in rain at night, its standard look. The snow stage, the highway and the city's other weather have their own light: see [ARCHITECTURE.md](ARCHITECTURE.md#light-and-air-per-map).

- Percentages are of the width or height of the picture.
- Hex values are display colours in the finished picture, about ±8 per channel. Do not paste them in as material albedo.
- These are targets. Where the game differs, the logs say so.

## 1. The picture in one paragraph

**Cold air, warm rooms.** An old foundry port of copper and glass, at night, in rain. A low chase camera follows the player's car down a one-way, three-lane street between tall buildings. Outside, the light is cold: pearl-white street lamps in silver-blue haze under an indigo sky, brightest at the vanishing point. Warm light comes only from windows and shops, honey-coloured, low along both sides. Signs in five clear colours stand between the two. The wet road drags all of it towards the viewer in broken vertical streaks. Circles and arcs keep coming back: ring lamps, moon signals, round signs, arched windows and, over the Boulevard, the Orrery.

## 2. Camera

| Property | Target |
|---|---|
| Horizon and vanishing point | 42 to 43 % from the top, in portrait and landscape |
| Car width in landscape | about 21 % of the frame standing, 16 % at top speed |
| Car width in portrait | about 46 to 57 %, smaller when faster |
| Empty road below the car | bottom 23 to 28 % of the frame in portrait |
| Camera height | about 2.4 m |
| Distance behind the tail | 5.5 to 7 m, growing with speed |

- The roof stays below the horizon: we look slightly down on the car and see its rear deck.
- **Motion:** smooth. The camera lags the car sideways, the car leans into lane changes, and the horizon stays level.
- **Shake:** only a very small vibration at high speed.
- **Blur:** walls and things overhead smear along the direction of travel. The car stays sharp.

## 3. The player's car

- Models are built by the scripts in `tools/blender/`. Paint, number and livery are in `src/core/vehicleConfig.ts`, and the lettering in `src/vehicles/heroDecals.ts`. All makers, names and plates are invented.
- The car stays readable in the dark, as if a soft light sat above and behind it.
- The main car, the Tessark 31, is off-white with a dark green band. It is the brightest large shape in the picture, clear against the dark road; its dark parts must still stand out from the asphalt.
- Nothing beside it at road height is a large area of green, so the band stays its own.
- Tail lamps and light bar are orange-red after the grade, `#DC5930` with a peak of `#FF8759`. Their reflection is a dim red smear on the road.
- Wear is dirt in seams, chipped edges and light scratches. Worn paint is satin, not mirror gloss.

## 4. Road

- **Three lanes, all one way**, 4 m each.
- **Markings:** two dashed white lane lines, and a solid white edge line on both sides with a thin yellow line just outside it. They are grey, worn and partly lost under water.
- **Edges:** a low dark kerb, 3.5 m of pavement, then buildings.
- **Surface:** dark asphalt with fine grain, cracks, rectangular repair patches and tar seams.

### Wetness

- Patches of standing water with soft, irregular outlines, not one uniform mirror. Roughly 60 to 75 % of the road reflects, with matte asphalt between.
- Ripples break the mirror into **vertical columns of short horizontal glints**. Their width stays close to that of the light; close to the camera, ripples become visible rings.
- Reflections are the main thing lighting the road. Unlit road is a dark blue, almost black, but the kerb can always be seen.
- Low mist lies on the road between about 30 m and 80 m and hides the join between road and haze.

## 5. Buildings

- **Continuous street walls** on both sides. The sky is a narrow slot.
- **Two layers:** street-wall blocks of about 5 to 9 floors, then towers of 25 to 50 floors behind and at the end of the street.
- **Setbacks:** a heavy cornice above the ground floor; towers step back behind the wall. The line of the fronts varies by only 1 to 2 m.
- **Kinds of front:** masonry with punched or arched windows, vertical fins or pilasters, a deep square grid, horizontal ribbon windows, and towers with small square windows.
- **Detail:** vertical pipes, air conditioners, balconies with railings, ledges, streaked and stained walls. Cables sag across the street.
- **Windows:** tall, often with mullions; lit ones show blinds, shelves or ceiling lights. Honey `#F2B866`, some candle orange, very few cool ones.
- **Lit share:** 15 to 25 % of the street wall, 10 to 20 % of the towers. Lit windows clump, and some towers have whole lit floors.
- **Ground floor:** 4 to 5 m. Shop windows alternate with blank wall and shutters. Shops are warm and show goods, not a flat glow. In half of the houses their windows are arched.
- **Walls:** limewash, stone, slate, bone, oxblood and dark brick, sea green, blue plaster, all dark at night. Every third house has a ground floor of glazed tiles in sea green, oxblood or navy with a band of another colour.
- **Metal** is copper: dark where it is handled, verdigris where it has aged.

## 6. Street furniture

| Prop | Description | Spacing |
|---|---|---|
| Street lamp | slim copper pole whose neck swings over the road in one curve and carries a flat ring of pearl light, 8.5 m up | 32 m, both sides |
| Kerb posts | knee-high copper stems with a band of pearl light under a wide cap; they form a dotted line along both kerbs | 3.6 m |
| Moon signals | shallow copper arch across the road with a disc over each lane: a cobalt ring, a bone half moon and a marigold full moon | about 130 m |
| Footbridge | heavy enclosed bridge between buildings, with lit windows | about 250 m |
| Cables | thin sagging lines, in groups | 16 m |
| Poster column | round lit drum under a copper dome | 30 to 60 m |
| Cabinets, bins, boxes | small, enamelled in navy or oxblood | occasional |

**The moons** stand for the lanes from left to right: slow, middle, fast. Shape alone or colour alone must be enough to tell them apart at 200 km/h.

**The Orrery** stands over the Boulevard, 288 m after the start, in a square where the buildings step back:

- Two copper rings, 50 m across, stand side by side like a gate. Inside them hang three tilted orbits with six coloured globes around a pearl one.
- The globes move slowly and shine steadily. Nothing hangs lower than 9 m above the road.
- No bridge or cable crosses the street between the start and the square.
- On low quality it has fewer sides, and only the globes are mirrored in the road.

## 7. Signs

- **Blade signs dominate:** height 4 to 6 times the width, sticking out from the wall at floors 2 to 5. Smaller ones sit above shops.
- **Outlines:** capsules, arches, strings of discs and pennants with a cut end, besides a few plain boards.
- **Two builds:** a bright panel with dark glyphs, or a dark panel with a thin glowing frame and glowing glyphs.
- **Glyphs** are our own script, drawn by `src/world/signs.ts`: letters of one or two bows, with dots. Blades often begin with the picture of a trade, such as a cogwheel, a bell, a key or a fish. No real brands and no real words.

| Colour | In the picture | Share |
|---|---|---|
| Bone | `#F1E6D2` | 30 % |
| Vermilion | `#F0503A` | 20 % |
| Marigold | `#F5B32E` | 20 % |
| Cobalt | `#4C7DF0` | 15 % |
| Verdigris | `#6FD6C8` | 15 % |

- Verdigris is paler and bluer than the band of the main car, and large signs in it hang above the ground floor.
- No purple or magenta. Vermilion stays above the road, so that tail lamps are the only red on it.
- **Density:** 8 to 14 readable signs in view.
- Signs light the wall and haze near them: a large blue sign tints its whole front.

## 8. Traffic

- All traffic in the city drives in the player's direction, so we see tail lights only.
- 2 to 4 vehicles in view, mostly in the outer lanes, slower than the player.
- Each type can be told by its lights: the coupe has a wedge on each side, the van two square cells low in each corner, the box truck lamps in its rear bumper and amber markers along its sides.
- Bodies are dark; the red lights and their reflections identify them.

## 9. Atmosphere

- **Rain:** thin pale streaks, mostly vertical but fanning out from the vanishing point, at low opacity and in moderate number. Near streaks are long and few.
- **Lens drops:** 10 to 15 small round drops, each refracting the street. They stay put for a while.
- **Haze:** strongest at the vanishing point, warm, and hides everything past about 150 to 200 m. `#CEB290` to `#D6B896` there, thinning upward to a blue-grey sky.
- **Light cones:** each lamp has a soft downward cone, bright at the bar and faded before the ground. Lamp core `#FDF8D4`. The rows of cones form a V towards the vanishing point.
- **Bloom:** wide and warm. Glyphs near the camera stay readable; distant signs burn out to cream.

## 10. Color grade

Average colour at each brightness percentile, without the HUD. The city should fall between a bright and a dark place:

| Percentile | Bright place | Dark place |
|---|---|---|
| 2 | `#07090B` | `#040506` |
| 10 | `#0B0E0F` | `#06070A` |
| 25 | `#141616` | `#0D0B0D` |
| 50 | `#252B29` | `#2B2C26` |
| 75 | `#535C55` | `#5E5949` |
| 90 | `#B09370` | `#AB8F6B` |
| 98 | `#E8D0AC` | `#E2C79D` |
| Mean luma (0 to 255) | 63 | 60 |

Mean luma may range from 46 to 71.

**What the grade does**

1. Pulls the milky brown blacks of the haze down to near black.
2. Shifts shadows and sky from brown to **green-teal**.
3. Keeps highlights **warm cream**, never pure white.
4. Pushes yellow towards saturated gold and turns red lights orange-red.
5. Adds a vignette, strongest at the bottom and the corners.

The balance between cool and warm changes from place to place with nearby signs.

## 11. HUD

- White, bold digits in Space Grotesk. The driving display is a near-black plate that enters from the right edge: gear, speed and unit, with the engine speed as a line along its top. Map, tyres and damage are at the lower left.
- A light green accent marks the one thing that matters now, such as the moment to change gear. Red-orange is danger.
- With `hud=speed` only the plate with the speed is left.
- Everything else is in `src/ui/ui.css`.

## 12. The six stages

Development looks only: `?stage=0` to `5`. Players always get stage 6.

| Stage | What it adds |
|---|---|
| **0 Flat base** | unlit boxes with flat yellow windows, a blue gradient sky, a simple car |
| **1 Procedural instancing** | the dense street: fins, pipes, balconies, lamps, bollards, gantries, bridges, blank signs, cables, traffic, soft shading |
| **2 PBR textures** | stained walls, real windows, shop shelves, cracked asphalt, the finished car. Dry road, lights off, blue dusk |
| **3 Planar reflections** | puddles and a near-perfect mirror |
| **4 Emissive bloom** | night: signs, windows, lamps and car lights switch on and reflect |
| **5 Volumetric light** | haze, lamp cones, the glow at the vanishing point, road mist, rain and ripples. Blacks are still milky |
| **6 Color grading** | deep blacks, teal shadows, gold highlights, vignette, lens drops |

The line of a wipe is vertical and white with a soft glow. It moves from left to right, with the new stage on its left.

## 13. Judging checklist

Take a screenshot on a straight at about 200 km/h. Ordered by visual importance.

1. [ ] **Overall darkness:** mean luma 46 to 71, and at least a quarter of the pixels darker than about `#171512`.
2. [ ] **Single warm focus:** the brightest large area is a cream glow at the vanishing point, about `#D0B492`, not white and not purple.
3. [ ] **Wet road:** the light of signs and lamps runs down the road in broken vertical columns of horizontal glints.
4. [ ] **Framing:** the car seen from behind and slightly above, roof below the horizon, dark road below it. Horizon at 42 to 43 %.
5. [ ] **Car:** the largest saturated shape, clear against the road, with orange-red tail lamps.
6. [ ] **Street walls:** continuous on both sides, the sky only a narrow slot, towers behind.
7. [ ] **Lamp cones:** two rows of flat bar lamps with soft cones forming a V.
8. [ ] **Grade:** shadows and sky lean green-teal, highlights lean cream, blacks are not milky.
9. [ ] **Signs:** 8 to 14 visible, mostly tall blades, mostly white or cream, with some amber, red and cyan.
10. [ ] **Windows:** most are dark, lit ones clump and show content; shops show goods.
11. [ ] **Puddles:** matte patches of asphalt and worn lane dashes are visible between the mirrors.
12. [ ] **Rain:** thin streaks fan out from the vanishing point, plus a few lens drops, without hiding the scene.
13. [ ] **Traffic:** 2 to 4 dark vehicles, tail lights only, each with its own shape of light and a red reflection.
14. [ ] **Overhead:** a gantry or a bridge appears regularly, plus sagging cables.
15. [ ] **Kerb line:** small amber caps form dotted lines on both sides.
16. [ ] **HUD:** white, bold and quiet; the speed at the lower left.
