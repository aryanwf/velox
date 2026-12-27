# Review of the patrol car (PR #145)

Independent agent review, by reading and with one short pursuit in the browser. Typecheck, build and the vehicle and mode tests pass on main with #143 and #144.

**Changed in the review: the light bar flashes more calmly.** It gave two red and two blue flashes in 0.67 s, six changes of brightness a second, each car in its own rhythm, and paid no attention to the setting for less motion.
- Now one soft red and one soft blue flash take turns, 2.5 flashes a second together, below the limit of three for photosensitive players. A test holds that limit.
- All patrol cars flash in step, so that several do not add up to more.
- With reduced motion, chosen in the game or in the system, both colours stay on, dimmed.

**Seen:** traffic and the patrol car behind the player, its bar red and then blue, no console errors, 142 fps at 960x540 and medium quality. **Not seen:** the steady light with reduced motion, because the patrol car was still too far away in those pictures, and several patrol cars at once.

The lettering is invented ("City Warden", "WARDEN", 17); there are no emblems.

**Known:** the headlights do not light the road, and the body is longer than its physics.