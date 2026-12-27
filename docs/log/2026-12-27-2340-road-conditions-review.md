# Review of grip by weather (PR #139)

Independent agent review, by reading and by driving the simulation. Typecheck and all 84 gameplay tests pass.

**Rain in the city and snow are unchanged:** 45 s of autopilot with traffic on Boulevard, Copperyard and Whitepine give the same place, speed and traffic as main, to the last digit. The highway differs, as intended.

**Opponents in the dry,** one lap from the grid: Copperyard 67.3 s instead of 71.1 s. They come to the corners about 5 km/h faster and start to brake at the same place or up to 13 m later.

**Results and ghosts** of dry runs are saved under names of their own; older ones count as wet. The weather is read before the opponents' speeds are worked out.

**Not seen in a browser.** The separate ghosts have no test of their own; that part was only read.
