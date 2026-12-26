# Review of the hero car (PR #45)

Independent agent review: read the TypeScript and shader code, merged main, ran typecheck, build, 105 tests and one portrait shot at 200 km/h (139 draw calls, 568 k triangles, no console errors). The Blender scripts were not read or run.

- **Look, against the reel's t25.0:** very close. Spine with red LEDs, light bar with tick marks, outlined lamps, lit lower thruster arcs, dashed pods, grey-white left panel, antennas and plate are all there.
- **Weaker than the reel:** the 07 runs over the shoulder and only the 0 can be read from behind.
- **Fixed:** `SHIPPED` now turns on finish, wear, livery and number, so the garage offers them. A compiled Python cache file was removed and is ignored from now on; it stays in the history.
- **Not checked:** changing the config in the running game, damage, and other presets.
