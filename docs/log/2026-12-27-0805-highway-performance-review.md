# Review of less work per frame on the highway (PR #126)

Independent agent review, by reading, merged with main: typecheck and the 13 highway tests pass. Not run in a browser by the reviewer; the author compared stills by night and day.

- **Lamps:** the two nearest posts are chosen correctly for both rows, which stand half a spacing apart.
- **Trees:** each block now lists its trees near the road first. The nearby models still read the original order, so nothing is mixed up.
- **Reflections:** blocks change layer as they come near. The main camera and the shadows see both layers.

Still open: the single long frame after about one load in five, and frame time with the shadows of #100.
