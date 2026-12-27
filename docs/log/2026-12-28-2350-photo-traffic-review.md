# Review of the photo camera in traffic (PR #217)

Independent agent review, by reading, by comparing old and new places of the camera all the way round, and with a replay in the browser. Typecheck and the photo and replay tests pass on current main.

- **Empty road and walls:** the camera moves as smoothly as before and stays as far inside the walls.
- **Changed in the review:** from high above, the own car pushed the camera up to 2.4 m outwards even without traffic, so nobody could look down on the car. The arm is never made longer than asked for now. The tests with dense traffic and a pile-up still pass.
- **Replay, seen:** 25 pictures of a car that scrapes along the barrier through the place of a roadside camera. The camera hangs above it from the start, and the car passes below. No page errors and no message from the sound device.
- **A black picture** on the Boulevard, taken before this change, fits a camera inside a car that had just been overtaken.

**Not tried:** portrait and a gamepad.
