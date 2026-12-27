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

Cold air outside, warm rooms behind the glass. The air is part of the city's light: it takes the colour of the street lamps and never adds warmth of its own.

- **Sky:** deep indigo, `#0C1022` overhead to `#26284A` at the roofs, with a trace of violet at the horizon.
- **Haze:** silver-blue, about `#8FA6BC` between the lamps and up to `#AFC1D2` around them. Densest at the far end of the street and thinning upward. Traffic must be recognisable 150 m ahead in rain. Drizzle and clear nights have less, a storm has more.
- **Light cones:** pearl, bright at the lamp and faded before the ground. They take the colour of the lamp.
- **Rain:** thin pale streaks that fan out from the vanishing point as the car speeds up. It never hides the road, not even in a storm.
- **Spray:** a thin veil behind the wheels, lit by what is around it. It is never brighter than the lamps.
- **Lens drops:** a few small round ones that bend the street behind them. None in the cockpit, where the rain lies on the windscreen.
- **Bloom:** tight around tail lamps and signs, wider in haze. Signs near the camera stay readable.

## 10. Color grade

The numbers are in `src/render/grades.ts`, the light and the air in `looks.ts` and `conditions.ts`.

**What the grade of the night city does**

1. Keeps a little detail in the shade: dark blue, about `#0A0D16`, in which kerbs and dark cars can still be made out.
2. Leaves highlights a neutral pearl, about `#E6ECF0`. Warm light comes only from windows and shops, so it has to look warm next to everything else.
3. Keeps colours of signs and tail lamps strong, and mutes them in the shade.
4. Raises the contrast of the middle tones and darkens the corners slightly.

**Targets for rain at night**, measured on a screenshot without the HUD:

- Mean brightness 45 to 80 of 255.
- An eighth to two fifths of the picture darker than 21 of 255.
- The off-white car is the brightest large shape in the lower half. Its green band can be told from its black parts.

Clear nights use `clearNight`, which is a little cooler. Dawn, day and dusk have grades of their own and should look like the same city at another hour. By day the road in the sun is a mid grey, darker than the off-white car.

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

Take a screenshot on a straight in rain at night, at about 200 km/h. The first five matter most.

1. [ ] **The road can be read:** its edges, the next bend and the traffic 150 m ahead are clear at a glance.
2. [ ] **The car stands out** from the road and the walls, with its tail lamps as the clearest red in the picture.
3. [ ] **Cold air, warm rooms:** street light, haze and cones are pearl to silver-blue, and only windows and shops are warm.
4. [ ] **Wet road:** lamps and signs run down it in broken streaks, with matte patches of asphalt between them.
5. [ ] **Dark, not black:** the targets of section 10 are met, and the shade is blue, not brown or green.
6. [ ] **Depth:** the street gets paler and cooler with distance, and its end stays the calm, bright focus.
7. [ ] **Signs** glow in clear colours, and those nearby can be made out. None has the colour of tail lamps.
8. [ ] **Spray, rain and smoke** look thin and never hide the road.
9. [ ] **Speed:** walls and lamps streak past while the car and the road ahead stay sharp.
10. [ ] **Reflections on the car** show the street around it.
11. [ ] **HUD:** white, bold and quiet; the speed at the lower left.
