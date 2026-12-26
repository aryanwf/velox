# Review of motion blur, rain details and occlusion (PR #59)

Independent agent review. Read the diffs of #47, #55 and #59, merged main, ran one round of typecheck, build and tests on #59, which contains the other two. Blur, spray, drops and splashes are worked out from the simulation, not from the previous frame, so frozen frames repeat. The new rain keeps the `uShelter` rule from #50. The mirror image is unbound while it is being drawn, so vehicles can read it safely. Turned on the `SHIPPED` flags for motion blur and lens drops, so the settings can offer them.
