# Traffic on slopes, banking and corners: looked at in the browser

After the merge of main (b1b7f7b). One browser job of 137 s for this branch, `feat/wheel-blur` and `feat/street-paint`.

Cars were put at fixed places by a hook in temporary worktrees, because whitepine has no traffic of its own. So this shows how cars are drawn, not how they drive.

- **Slope** (whitepine, s=2408, about 6 %): wheels sit in their arches, front and rear; body, glass and plate stay together.
- **Banking** (whitepine, s=206): the car leans with the road and its wheels stay on it.
- **Sharp corner** (Lantern Mile, s=2044, radius 28 m): cars follow the bend, and the front wheels are turned into it.
- **Highway** (varnmoor, s=4225): cars stand correctly on the road. The van and the sedan still mirror a city street, which `feat/street-paint` fixes.
- No console errors in any view.

Whitepine still shows city buildings on this branch, because the snow map is not on main yet. Only its slope and banking were checked.

One reading on the boulevard with five cars placed close by, 1600x900, quality high: 8.63 ms mean, 11.60 ms p95.

Still wrong: there is no contact shadow, so cars look slightly lifted off a lit road; near models are over the triangle goal (`feat/traffic-trim`).

Nothing had to be changed.
