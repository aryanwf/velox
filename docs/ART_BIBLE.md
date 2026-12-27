# Art Bible: the city at night

What the city should look like in rain at night, its standard look. The snow stage, the highway and the city's other weather have their own light: see [ARCHITECTURE.md](ARCHITECTURE.md#light-and-air-per-map).

- Percentages are of the width or height of the picture.
- Hex values are display colours in the finished picture, about ±8 per channel. Do not paste them in as material albedo.
- These are targets. Where the game differs, the logs say so.

## 1. The picture in one paragraph

A low chase camera follows the player's car down a one-way, three-lane street between tall buildings, at night, in rain. The frame is mostly near-black. The light sits in one place: a warm cream glow at the vanishing point, made by rows of street lamps and pale signs dissolving into haze. The wet road drags that light towards the viewer in broken vertical streaks. The player's car is the largest saturated object.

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
- Its paint is the most saturated large area in the picture, clear against the dark road.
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
- Reflections are the main thing lighting the road. Unlit road is almost black: `#08090C` to `#161B1A`.
- Low mist lies on the road between about 30 m and 80 m and hides the join between road and haze.

## 5. Buildings

- **Continuous street walls** on both sides. The sky is a narrow slot.
- **Two layers:** street-wall blocks of about 5 to 9 floors, then towers of 25 to 50 floors behind and at the end of the street.
- **Setbacks:** a heavy cornice above the ground floor; towers step back behind the wall. The line of the fronts varies by only 1 to 2 m.
- **Kinds of front:** masonry with punched windows, vertical fins or pilasters, a deep square grid, horizontal ribbon windows, and towers with small square windows.
- **Detail:** vertical pipes, air conditioners, balconies with railings, ledges, streaked and stained walls. Cables sag across the street.
- **Windows:** tall, often with mullions; lit ones show blinds, shelves or ceiling lights. Cream `#FAE4BE`, amber, a few cool blue-white.
- **Lit share:** 15 to 25 % of the street wall, 10 to 20 % of the towers. Lit windows clump, and some towers have whole lit floors.
- **Ground floor:** 4 to 5 m. Shop windows alternate with blank wall and shutters. Shops are warm and show goods, not a flat glow.
- **Wall colour:** near-black green-brown, `#15100E`, to `#494930` where haze catches it.

## 6. Street furniture

| Prop | Description | Spacing |
|---|---|---|
| Street lamp | dark tapered pole of 8 to 9 m, single arm over the road, flat horizontal bar lamp, cream-yellow | 25 to 30 m, both sides |
| Bollards | knee-high posts with a small amber cap; they form a dotted line along both kerbs | 3 to 4 m |
| Signal gantry | dark truss across the whole road, 6 to 7 m up, with three black boxes, each holding a mint-green glyph | 80 to 120 m |
| Footbridge | heavy enclosed bridge between buildings, with one warm strip of light or lit windows | 200 to 300 m |
| Cables | thin sagging lines, in groups | 20 to 40 m |
| Lit panel | upright white box at pavement level | 30 to 50 m |
| Cabinets, bins | small grey boxes against walls | occasional |

The signal glyph is `#B1C6BB` in haze and about `#5FFFD0` up close.

## 7. Signs

- **Tall blade signs dominate:** height 4 to 6 times the width, sticking out from the wall at floors 2 to 5. Smaller lightboxes sit above shops.
- **Two builds:** a bright panel with dark glyphs, or a dark panel with a thin glowing frame and glowing glyphs.
- **Glyphs** are our own script, drawn by `src/world/signs.ts`: simple strokes, hooks, circles and corners, often under an icon. No real brands and no real words.
- **Share of colours:** white and cream 50 %, amber and yellow 20 %, red and coral 15 %, cyan and blue 15 %. No purple or magenta wash.
- **Density:** 8 to 14 readable signs in view, merging into a continuous glow with distance.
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
