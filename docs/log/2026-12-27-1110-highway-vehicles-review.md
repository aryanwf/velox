# Review of the lorry, coach and pickup (PR #149)

Independent agent review, by reading and with two stills on the highway by day: a lorry, a coach and a pickup in the tightest bend (radius 900 m), and the same three behind the player. No console errors. Merged with main after #145; typecheck and 27 traffic, contact and vehicle tests pass.

- **Hinge:** tractor and trailer are drawn from the kingpin, so slopes and bends cannot pull them apart. The trailer swings the right way in both directions.
- **Size:** contact, gaps while driving, shade and the search for a free lane use the full 16 m of the lorry, as one straight block.
- **Where they drive:** lorries and coaches on the highway only. The city gets the pickup; the snow map has no traffic.

Changed by the reviewer:

- New traffic left 22 m between the middles of two vehicles in a lane, which is 6 m between two lorries. They now start with at least 12 m between their bumpers. Cars are not affected.
- Traffic further back than 16 m was not drawn, so the view back (#142) showed an empty road. It is drawn up to 95 m now, about as far as the simulation keeps it.
- New tests for both rules above: who drives where, and the room at the start.

Not seen: a crash with a lorry, where the hinge could jump, and night. Frame time is not measured.
