# Second review of the snow from the wheels (#215)

- Looked at the author's pictures after the repair (slide before dark trees, two evening scenes, lake shore, night): no straight edges, no dashes, no dark specks on snow or paint, no coloured crumbs. One soft, uneven puff can still be told apart before dark trees, which is accepted.
- Merged with main: typecheck, the 21 graphics and snow tests (`--maxWorkers=1`) and the production build pass.
- Cost: the particle pass on the graphics card, snow switched on and off from frame to frame, four cars in the Frozen Lake rally, 1920x1080, `high`, dev server: 0.11 ms (main 0.04 ms). No console errors.
- Not tested: `low`, `ultra`, full test suite, `npm run play`.
