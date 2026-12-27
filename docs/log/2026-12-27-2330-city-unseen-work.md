# City: no work for what nobody sees

A follow-up to the new city, which first looked 1 to 2 ms slower than the old one.

- **Empty street parts are invisible.** They used to cost their state changes in the picture, the mirror and the probe. Their shaders are still built while loading, because three.js compiles hidden objects too.
- **The probe gets near parts only.** Its camera sees 160 m but was given every part up to about 700 m.
- **Rooms behind far windows are not traced.** Only their average colour was ever shown there.
- Four random values per front are worked out in the vertex shader instead of for every pixel.

## Measured

GPU timer, Lantern Mile, 1920x1080, `high`, rain at night, two versions in turn:

| p25 per frame | First | Second |
|---|---|---|
| Control: old city against itself | 4.23 ms | 4.40 ms |
| Old city against new | 3.97 ms | 4.15 ms |
| Control: new city against itself | 4.04 ms | 4.12 ms |
| New city against an earlier version of this change | 3.99 ms | 3.96 ms |

- **The new city is not shown to be slower,** and **this change is not shown to be faster.** Every difference is about as large as that of its control.
- The last row still included simpler shading in the mirror and the probe. It saved nothing and changed reflections, so it was taken out. What is left was not timed again.
- **The graphics card changes its speed by itself:** the same old city took about 4 ms, and 11 ms two minutes later. A comparison needs both versions in turn and a control.

## Checks

- Typecheck, build and all 413 tests.
- Five stills against `main`, by night in rain, on a clear night and by day: four are identical, one differs by at most 1 of 255. No console errors.
- Not run: `npm run play`.
