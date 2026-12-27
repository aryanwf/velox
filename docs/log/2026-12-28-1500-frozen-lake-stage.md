# 2026-12-28 15:00: the Frozen Lake Stage gets a face of its own

![The lighthouse in the frozen lake](images/2026-12-28-frozen-lake.webp)

![Forest, start, a sharp bend at night, the beam over the ice](images/2026-12-28-frozen-lake-stage.webp)

Original work only. Everything new is modelled in `tools/blender/snow/identity.py`: plain Python, no outside sources, no rendering.

| | Now |
|---|---|
| Landmark | a lighthouse, 37 m high, on a skerry in the lake, with a jetty and two boats frozen in; at night its beam sweeps over the ice |
| Start and finish | a timber gate of two log towers with lanterns, lettered FROZEN LAKE STAGE |
| Spectators | timber stands with pennants, fire baskets, rope rails with strips of cloth |
| Markers | birch posts with a teal band and a mustard plate |
| Buildings | dark A-frame lodges |
| Trees | groves of bare birch and mixed spruce, often open on one side |
| Fields | few boulders, stacks of cut timber |
| Horizon | broad table mountains |
| Colours | timber, cream, teal, mustard |

**Boards and markers throw headlights back**, as real ones do, and stand out a little by themselves in falling snow. The low beams end below them, so before this they were dark at night. All boards have the same bright ground; the frame tells how sharp the bend is.

**The evening** is by Graphics: a copper sun low to the right, teal sky and shade, snow that stays neutral white. The cloud is pale copper now instead of pink. (The picture of the start still has the earlier light.)

**Unchanged:** the road, the shape of the snow that tyres feel, and so the lap times. `tests/snow` drives the whole stage without a crash.

## Frame time

RTX 4070 laptop, 1920x1080, `high`, frames in motion, with the snow from the wheels (#185). Five conditions measured in turns, 50 frames each, five rounds. Other work on the laptop slowed the first two rounds to half speed, all five alike; the last two were quiet:

| | Quiet rounds | Draw calls | Triangles |
|---|---|---|---|
| Start, evening | 8.6 and 10.8 ms | 208 | 0.97 M |
| Start, night | 9.6 and 11.2 ms | 226 | 0.99 M |
| Lake, evening | 11.1 and 10.6 ms | 220 | 1.00 M |
| Lake, night with the beam | 10.9 and 11.4 ms | 240 | 1.02 M |
| Lake, snowfall | 10.0 and 12.3 ms | 221 | 1.02 M |

At seven places the triangles were 0.93 to 1.13 M; before the redesign 1.36 to 1.55 M. Single runs beside other work gave up to 25.9 ms and say nothing about the stage. The new evening changes only colours, so it was not measured again.

**Mistakes on the way:** the beam first began at its far end; the spiral on the tower had steps until its faces turned with it.

**For a picture:** `node scripts/snow/look.mjs --at 1670 --t 1 --speed 40 --size 1280x720`, car at 1,680 m.
