# Review of the pilot where a lane ends (PR #108)

Independent agent review. Both limits on the lane are right: the plan looks 20 m ahead, where there can be fewer or more lanes than at the car. Build passed; typecheck and the 25 gameplay tests pass, two of them new for this.

The unused `podTilt` left with this PR.

**Not tested:** the game in the browser. Two autopilot runs past the highway's ramps were stopped before they started, because memory was short.
