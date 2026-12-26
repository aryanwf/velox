# Quality presets and dynamic resolution

Branch `feat/quality-presets`, on top of `feat/map-light`, for #17. **Typechecked and unit-tested, never run in a browser.**

- **Dynamic resolution** (`resolution.ts`): five steps from 100 to 56 %. It looks at the median of 45 frames, drops when that is above 17.6 ms, and tries a sharper picture after 6 s of smooth driving, waiting twice as long each time that fails. If a drop does not help, the processor is the limit, and the resolution goes back up.
- Each change allocates the render targets again, which may cost a visible hitch. That is why there are few steps. To be measured.
- It never acts in a frozen frame. `ctx.settings.dynamicResolution` or `dynres=0` turns it off.
- **Presets**: `low` draws at 70 % and `medium` at 85 % of the screen's resolution, with a smaller mirror and a street cube that is updated less often. Shadow maps, occlusion, blur, spray, splashes and smoke already had their own numbers per preset. `ultra` has a mirror of 75 % instead of 100 %.

A unit test with a pretend graphics card found that 55 fps was accepted as good enough; the limits were tightened.

Not known: what each preset costs, and whether `high` holds 60 fps with everything in place.
