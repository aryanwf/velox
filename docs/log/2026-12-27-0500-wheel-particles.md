# Wheel particles and tyre tracks

Branch `feat/wheel-particles`, on top of `feat/sun-shadows`. **Written without running it**, like that branch.

- `tyreTracks.ts`: one texture that scrolls with the road, for all cars. Snow pressed down and piled up, rubber from sliding, and water pushed aside, which fills in again over about 11 s. After a restart or a jump, 36 m of tracks are laid behind each car, so frozen pictures show them.
- `tyreSmoke.ts`: smoke from sliding tyres that stays where it was made. It is remembered from frame to frame, so a frozen picture after a jump has none.
- `spray.ts`: the same particles become clumps and powder on snow.
- Slip and load come from `PlayerState.wheels` (#75); without them there is no smoke and no rubber from the player.
- What a wheel stands on is one function in `index.ts`. It knows asphalt and puddles today. **Snow is never reported yet**: that needs the track's surface kinds.
