# Art Bible: Neon Street Racer

Source: a 27.9 s, 1080×1920, 30 fps reel. Stills are in `reference/stills/`, close crops in `reference/crops/`, and an overview of the crops in `reference/crops_index.png`.

**How to read this**
- Pixel positions are for a 1080×1920 frame, origin top left. Percentages are of frame width/height.
- **[I]** = inferred, not directly visible. Every value in metres is [I]; the ratios beside them are measured.
- Hex values are sampled from compressed video. Treat them as ±8 per channel. They are display colours, so do not paste them in as material albedo.
- The captions, wipe line and starburst logo are video overlays, not part of the game. A dark gradient behind the captions also darkens the top third in captioned frames.

**Main anchors**

| Use | Still |
|---|---|
| Final look, cool and dark | `t25.0s`, `t27.0s` |
| Final look, warm and hazy | `t26.0s`, `t27.8s`, `t21.4s` (left of the line) |
| Car geometry and decals | `crops/car_pbr_detail__t11.2s.png` |
| Grade before/after | `t20.6s_wipe_5to6` |
| Bloom before/after | `t17.0s_stage4_bloom` |

---

## 1. The picture in one paragraph

A low chase camera follows a chunky yellow **hovercar** down a one-way, three-lane city canyon at night, in rain. The frame is mostly near-black. The light sits in one place: a warm cream glow at the vanishing point, made by rows of street lamps and white signs dissolving into haze. The wet road drags that light toward the viewer in broken vertical streaks. The car is the only large saturated object: yellow body, orange-red light bar, icy cyan rings.

## 2. Camera

| Property | Value |
|---|---|
| Horizon / vanishing point | y ≈ 815–830 (**42–43 % from the top**), x ≈ 520–570 on straights |
| Car on screen | Roof y ≈ 1030, lowest thruster y ≈ 1400–1480 |
| Car width on screen | About 500 px (46 %) at 205–213 km/h, 580–620 px at 143–167 km/h. Smaller when faster |
| Car centre x | Wanders between 37 % and 60 %; the camera lags the car sideways |
| Empty road below the car | Bottom 23–28 % of the frame |
| Camera height | 0.6 × lane width. **2.4 m** with 4 m lanes [I] |
| Distance behind the car's tail | **5.5–7 m** [I], growing with speed |
| Vertical FOV, portrait | **60–65°** [I] |
| Pitch | About 5° down [I, from the horizon offset] |

- The roof stays below the horizon: we look slightly down on the car and see its rear deck.
- For landscape, keep the horizon at 42–43 % and the car roof below it. Suggested vertical FOV is 50–55° and car width 22–28 % of the frame [I].
- **Motion:** smooth and floaty. The car rolls up to about 5° into lane changes (`t07.6s`, `t25.0s`) and returns to level. The horizon stays level in the stills viewed.
- **Shake:** none obvious. Use only a very small high-speed vibration [I].
- **Blur:** near side walls and overhead objects smear along the travel direction. The car stays sharp.

## 3. Hero car

**It hovers. There are no wheels.** Four round, flat hover pods sit at the corners and two jet thrusters sit in the tail. The reflection is detached from the car, which proves the gap. Hover height is about 0.25–0.35 m [I].

### Proportions (measured at `t11.2s`, full width = 1.00)

| Part | Width | Notes |
|---|---|---|
| Overall, across rear pod fenders | 1.00 | [I] about 2.0 m; roughly half a lane |
| Visible height, roof to diffuser fins | 0.73 | Includes the foreshortened deck, so not a true height |
| Cabin at the roof | 0.27 | Narrow, tapering upward |
| Rear haunches | 0.93 | Wide and bulging |
| Rear wing | 0.55 | Low and thin |
| Each thruster | 0.15 | Round; centres 0.31 apart |
| Each rear pod | 0.22 | Flat drum, seen nearly edge on |

Length is not visible: use about 4.6 m, height about 1.2 m [I].

### Parts, top to bottom

1. **Roof:** black, with two yellow L-shaped patches split by the spine, and a small fin at the front.
2. **Spine:** a thick dark bar from the roof, over the rear glass, to the engine deck. It carries a **short vertical stack of about 6 small red LEDs**.
3. **Rear glass:** steep, dark teal-black, split by the spine. Catches faint reflections.
4. **Front fenders:** visible past the cabin on both sides, yellow, with black caps.
5. **Haunches:** large faceted shoulders with panel seams, rivets and black louvre slots.
6. **Engine deck:** two black slatted grilles, one on each side of the spine.
7. **Left deck strip:** red-black cable bundle and **two thin whip antennas**.
8. **Right deck strip:** round filler cap, small black hatches and tiny warning text.
9. **Rear wing:** thin black blade with small pale lettering, close to the deck.
10. **Tail lip:** yellow with worn black hazard dashes.
11. **Light band** (see below), in a black recessed strip that dips toward the centre.
12. **Corner vents:** black slatted intakes framed in yellow under each tail light.
13. **Lower bumper:** yellow, scuffed, with small black lettering and a dark centre slot.
14. **Thrusters:** two dark metal nozzles with visible turbine blades.
15. **Plate:** pale, between the thrusters.
16. **Diffuser:** black, with 6–7 thin downward fins and rusty side brackets.
17. **Rear pods:** black finned drums, partly covered by yellow fender caps with dark mud flaps.

### Paint, decals, wear
- Yellow covers about two thirds of the bodywork. The **left haunch is a bare grey-white replacement panel**. This asymmetry is a key identifier.
- Right haunch: black stencilled **07**, large, distressed. Left panel: small **L/R 2**.
- The reference shows a small maker name and a plate reading about "H7 0731". Use our own invented name and plate.
- Wear: dark grime in seams and around rivets, chipped edges, light scratches, rust at the diffuser. The paint is satin, not mirror gloss.

### Lights

| Light | Shape | Before grade | Final |
|---|---|---|---|
| Light bar | Thin continuous line across the full tail, with **two banks of about 18 vertical red ticks** below it and a dark centre gap | `#CA2E3B`, peak `#E82F42` | **`#DC5930`, peak `#FF8759`** (orange-red) |
| Tail lamps | Rounded-rectangle outline at each end, 3 small bars inside, some amber | same | same |
| Thrusters | **Only the lower arc glows** (a smile, about 140°) with a few sparks inside | `#B5EAEB` | `#D1EEFA`, peak `#E6FFFF` |
| Pods | One row of about 7 short dashes on the visible lower rim | same | same |

### Body colour

| State | Dark | Mid | Bright |
|---|---|---|---|
| Stage 4–5 | `#715B2A` | `#AA873F` | `#BA9654` |
| **Final** | `#6D510D` | `#B98512` | `#E1AD31` |
| Stage 0, unlit | – | `#E4C433` | `#FCDE36` |

The car stays readable in the dark, as if a soft light sits above and behind it. Add such a fill light [I].

## 4. Road

- **Three lanes, all one way.** Total width about 5.3 × camera height: **12–13 m** [I], 4 m per lane.
- **Markings:** two dashed white lane lines; a solid white edge line on both sides with a **thin yellow line just outside it**. Dash about 3 m, gap about 6–7 m [I]. In the final look they are grey, worn and partly lost under water.
- **Layout:** long gentle curves and occasional side streets.
- **Edges:** low dark kerb, 3–4 m pavement [I], then buildings directly.
- **Surface:** dark asphalt with fine grain, cracks, rectangular repair patches and tar seams (`crops/road_dry_cracks__t11.2s.png`).

### Wetness
- Patches of standing water with soft, irregular outlines, not one uniform mirror. Roughly 60–75 % of the road reflects [I]. Between them is matte asphalt (`t17.0s`, around the car; `t25.0s`, right of the car).
- **Stages 3–4:** almost perfect mirror. Sign glyphs are readable upside down; only slight wobble.
- **Stages 5–6:** rain ripples break the mirror into **vertical columns of short horizontal glints**. Width stays close to the source; length is 200–500 px. Close to the camera, ripples become visible rings and curls.
- Reflections are the main thing lighting the road. Unlit road is almost black: `#08090C` to `#161B1A`.
- **Car reflection:** two blue rings (the pod undersides), two faint arcs and a dim red smear, 100–350 px below the car. Blue `#2A7FA0`-like [I], much dimmer than the source.
- Low mist lies on the road between about 30 m and 80 m [I], hiding the join between road and haze.

## 5. Buildings

- **Canyon:** continuous street walls on both sides. Sky is a narrow slot, about 25–40 % of the frame width at the top.
- **Two layers:** street-wall blocks of about 5–9 floors, then towers of 25–50 floors behind and at the end of the street [I].
- **Setbacks:** a heavy cornice above the ground floor; towers step back behind the wall. Facade line varies by only 1–2 m [I].
- **Facade kinds seen:** (a) masonry with punched windows, (b) vertical fins or pilasters, (c) deep square grid, (d) horizontal ribbon windows, (e) tower with small square windows.
- **Detail:** vertical pipes (some rusty orange), AC boxes, balconies with railings, ledges, streaked and stained walls. Overhead cables sag across the street.
- **Windows:** tall, often with 2×2 or 2×3 mullions; lit ones show blinds, shelves or ceiling lights. Colours: cream `#FAE4BE`, amber, a few cool blue-white.
- **Lit ratio [I, by eye]:** street wall 15–25 %, towers 10–20 % as small dots, some towers with whole lit floors. Lit windows should clump.
- **Ground floor:** 4–5 m [I]. Shop windows alternate with blank wall and shutters. Shops are warm and show **rows of shelves with goods**, not flat glow. A small lightbox sign often sits above.
- **Final wall colour:** near-black green-brown, `#15100E` to `#494930` where haze catches it.

## 6. Street furniture

| Prop | Description | Spacing [I] |
|---|---|---|
| Street lamp | Dark tapered pole about 8–9 m, single arm over the road, **flat horizontal bar lamp**, cream-yellow | 25–30 m, both sides |
| Bollards | Knee-high posts with a **small amber lit cap**; form a dotted line along both kerbs | 3–4 m |
| Signal gantry | Dark truss across the whole road on two posts, about 6–7 m up, with **3 black boxes each holding a mint-green walking-figure-like glyph** | 80–120 m |
| Footbridge | Heavy enclosed bridge between buildings; one warm light strip or lit windows | 200–300 m |
| Cables | Thin sagging lines, in groups | every 20–40 m |
| Lit panel | Upright white ad box at pavement level | 30–50 m |
| Cabinets, bins | Small grey boxes against walls | occasional |

Signal glyph: `#B1C6BB` when hazy, about `#5FFFD0` up close [I].

## 7. Signs

- **Vertical blade signs dominate**: height 4–6 × width, sticking out from the wall at floors 2–5. Smaller horizontal lightboxes sit above shops. A few large picture billboards in orange tones hang high up.
- **Two builds:** (a) *solid lightbox*, bright panel with dark glyphs; (b) *outline*, dark panel with a thin glowing frame and glowing glyphs.
- **Glyphs:** invented, a mix of simple strokes, hooks, circles and corners, stacked vertically, often topped by an icon (crescent, spiral, ring). Keep them invented; use no real brands or real words.
- **Colour share [I]:** white/cream 50 %, amber/yellow 20 %, red/coral 15 %, cyan/blue 15 %. No purple or magenta wash.
- **Density:** 8–14 readable signs in view, merging into a continuous glow with distance.
- Signs light nearby wall and haze: a large blue sign tints its whole facade (`t25.0s`, upper left).

## 8. Traffic

- **All ground traffic seen moves away from us**, so we see tail lights only. No headlights are visible.
- 2–4 vehicles in view, mostly in the outer lanes, slower than the player.
- **Types:** low hover coupe (thin full-width red bar); boxy van (two vertical red bars plus a red strip on top); large box truck (thin red outline up both sides, red dotted line along the lower side). The van clearly floats on lit pods; apply hovering to all.
- Bodies are dark in the final look; the red lights and their reflections identify them.
- **Flying vehicles:** 3–8 small dark boxes in the sky slot, each with one short light bar, **red or white**. They sit in loose lanes along the street.

## 9. Atmosphere

- **Rain:** appears at stage 5. Thin pale streaks, 40–250 px long, mostly vertical but fanning out from the vanishing point. Low opacity (15–35 % [I]), moderate count. Nearby streaks are long and few.
- **Lens drops:** about 10–15 small round drops, 10–25 px, at **fixed screen positions**, each refracting the scene. Clearly seen in stage 6.
- **Haze:** strongest at the vanishing point, warm, and hides everything past about 150–200 m [I]. Colour there: `#CEB290` to `#D6B896`. It thins upward to blue-grey sky.
- **Light cones:** each lamp has a soft downward cone, bright at the bar and faded before the ground. Lamp core `#FDF8D4`. The rows of cones form a V toward the vanishing point.
- **Bloom:** tight glow on car lights and signs at stage 4; wide and warm once haze is on. Sign glyphs near the camera stay readable; distant signs burn out to cream.

## 10. Color grade

Average colour at each brightness percentile, with captions and speed readout masked out:

| Percentile | Stage 5, before (`t20.0s`) | Stage 6, after (`t25.0s`) | Stage 6, after (`t27.8s`) |
|---|---|---|---|
| 2 | `#332A25` | `#07090B` | `#040506` |
| 10 | `#392F2B` | `#0B0E0F` | `#06070A` |
| 25 | `#3D332F` | `#141616` | `#0D0B0D` |
| 50 | `#5B473F` | `#252B29` | `#2B2C26` |
| 75 | `#796B62` | `#535C55` | `#5E5949` |
| 90 | `#A3917C` | `#B09370` | `#AB8F6B` |
| 98 | `#DAC3A7` | `#E8D0AC` | `#E2C79D` |
| Mean luma (0–255) | 87 | 63 | 60 |

Across the final stills mean luma ranges from 46 to 71.

| Spot | Before | After |
|---|---|---|
| Near road (`t20.6s`) | `#392F2D` | `#0A0A07` |
| Wall (`t20.6s`) | `#6A5E53` | `#494930` |
| Sky | `#675D5D` | `#3E515B` |

**What the grade does**
1. Pulls the milky brown blacks down to near black.
2. Shifts shadows and sky from brown-mauve to **green-teal**.
3. Keeps highlights **warm cream**, never pure white.
4. Pushes yellow toward saturated gold and **turns the red lights orange-red**.
5. Adds a vignette, strongest at the bottom and the corners.

The balance between cool and warm changes from place to place with nearby signs.

## 11. HUD

- The only game HUD visible is the speed: `205 km/h`, lower left. No minimap, score or gauge.
- Left edge x = 98 px (9 %). Digit baseline y ≈ 1630 (**85 %**). Digits about 60 px tall (3.1 % of height); unit is about half that size, 15–18 px to the right, on the same baseline.
- White, bold digits; the unit is medium weight. Soft dark shadow, no box.
- Typeface: looks like **Space Grotesk** (the flagged "1" and the "g" match) [I].
- Observed range is 141–214 km/h, changing smoothly.
- Captions, if we reproduce the stage demo: same typeface; "n/6" counter at y ≈ 257, title at y ≈ 345 (about 75 px caps), body at y ≈ 440. Accent yellow is about `#FFD21F` [I].
- **Wipe line:** vertical, white, 8 px, with a soft glow about 30 px wide. It moves left to right, the new stage appearing on its left. Each wipe takes about 1–1.5 s.

## 12. The six stages

Stage times are approximate. The game keeps running through each wipe.

| Stage | Time | What is visibly added | What is still missing |
|---|---|---|---|
| **0 Flat base** | 1.5–6.5 s, 22–24 s | Unlit boxes: orange `#BA7C3C`, red `#935042`, teal `#2A6670`, blue `#4E5781`; flat yellow windows `#E3B76F`; road `#435065`; blue gradient sky; simple wedge car with cyan discs and a red strip | Props, signs, traffic, shading |
| **1 Procedural instancing** | 6.5–9.5 s | Dense street: fins, pipes, balconies, lamps, bollards, gantries, bridges, blank signs, cables, traffic, flyers. Soft shading and distance fog. The car gains a large wing, fenders and diffuser | Texture; windows are dark blue, colours still toy-like |
| **2 PBR textures** | 9.5–12 s | Stained walls, real windows, shop shelves, cracked asphalt. **The car becomes the detailed final model.** Palette drops to grey-brown | Road is dry; lights are off; blue dusk sky |
| **3 Planar reflections** | 12–16 s | Puddles and a near-perfect mirror road | No glow, no rain; looks dead |
| **4 Emissive bloom** | 16–18.3 s | **Scene turns to night.** Signs, windows, lamps, bollards, signals, car and traffic lights switch on and reflect | Air is clear, no beams |
| **5 Volumetric light** | 18.3–20.3 s | Haze, lamp cones, warm glow at the vanishing point, road mist, **rain and ripples** | Blacks are milky brown, low contrast |
| **6 Color grading** | 20.3 s on | Deep blacks, teal shadows, gold highlights, vignette, lens drops | – |

The mean luma drops from about 100 (stages 0–1) to 86, 76, 62, rises to 83 with haze, then falls to about 60.

## 13. Known gaps in the evidence

- The car's front, sides and underside are never shown. Design them freely in the same language.
- No crash, menu, braking or start state is shown.
- Metres, FOV and spacing are estimates. Match the **screen positions in section 2** first and adjust metres to suit.
- Video compression has removed fine texture, so the real materials may be sharper than they look.

---

## 14. Judging checklist

Compare a gameplay screenshot, on a straight at about 200 km/h, with `t25.0s` and `t27.8s`. Ordered by visual importance.

1. [ ] **Overall darkness:** mean luma 46–71, and at least a quarter of the pixels are darker than about `#171512`.
2. [ ] **Single warm focus:** the brightest large area is a cream glow at the vanishing point (about `#D0B492`), not white and not purple.
3. [ ] **Wet road:** sign and lamp light runs down the road in broken vertical columns of horizontal glints.
4. [ ] **Car framing:** seen from behind and slightly above, roof below the horizon, dark road below it. Portrait: 46–57 % of width.
5. [ ] **Car colour:** saturated gold-yellow (mid about `#B98512`), the largest saturated shape, clear against a dark road.
6. [ ] **Light bar:** full-width thin line plus two banks of vertical ticks, orange-red, with an outlined lamp at each end.
7. [ ] **Cyan accents:** two thruster arcs lit only at the bottom, and a dashed row on each rear pod.
8. [ ] **It hovers:** no wheels, a visible gap, and a detached reflection with blue rings and a red smear.
9. [ ] **Canyon:** continuous walls on both sides, sky only a narrow slot, towers behind.
10. [ ] **Horizon** at 42–43 % from the top.
11. [ ] **Lamp cones:** two rows of flat bar lamps with soft cones forming a V.
12. [ ] **Grade:** shadows and sky lean green-teal, highlights lean cream, blacks are not milky.
13. [ ] **Signs:** 8–14 visible, mostly tall blades, mostly white/cream, with some amber, red and cyan; both lightbox and outline types; invented glyphs.
14. [ ] **Car identity:** grey-white left haunch, black "07" on the right, black spine with a red LED stack, two antennas.
15. [ ] **Windows:** most are dark, lit ones clump and show content; shops show shelves.
16. [ ] **Puddle variation:** matte asphalt patches and worn lane dashes are visible between mirrors.
17. [ ] **Rain:** thin streaks fan out from the vanishing point, plus a few fixed lens drops, without hiding the scene.
18. [ ] **Traffic:** 2–4 dark vehicles, tail lights only, each with its own red light shape and a red reflection.
19. [ ] **Overhead layer:** a gantry with 3 mint-green glyphs or a bridge appears regularly, plus sagging cables.
20. [ ] **Kerb line:** small amber bollard caps form dotted lines on both sides.
21. [ ] **Sky:** a few small flyers with red or white bars against blue-grey.
22. [ ] **HUD:** only the white speed at lower left, bold digits with a small "km/h".
