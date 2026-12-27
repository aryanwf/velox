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

**Mistakes on the way:** the beam first began at its far end; the spiral on the tower had steps until its faces turned with it.

**For a picture:** `node scripts/snow/look.mjs --at 1670 --t 1 --speed 40 --size 1280x720`, car at 1,680 m.
