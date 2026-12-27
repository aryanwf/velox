# A driving display of our own, and a green accent

**The driving display** is a near-black plate that enters from the right edge of the screen, the way the lines of the menus enter from the left. Gear in a frame, speed, unit, lamps of the driving aids. The engine speed is a line along the top that grows inwards from the edge, with the red zone at its end. When it is time to change gear, frame and line turn green. The map, tyres and damage moved to the lower left. The plate keeps the figures readable on snow, where they needed a shade before.

`hud=speed` shows the plate with the speed alone.

**The accent** is a light green, `#63e6a5`, instead of yellow. It is far from red-orange (danger) and from the pale blue of the ghost and cold tyres. The variable is called `--accent` now.

**Paint:** "Sage" took the place of "Works yellow". A saved colour is only a value, so cars painted yellow stay as they are; the garage calls it "Own colour".

**Checked:** typecheck clean, 15 UI tests. One browser session with races in the city at night and on snow, 1600x900 and 900x1600, without page errors. After it the plate moved down by 1.5 % of the height in portrait.

A second session on the newest main: "Tessark 31" fits in the garage, the setup and the results; the gear change turns frame and line green; the paint list fills two rows. The loading bar and the outline of the next route fill in green as well, because red-orange is for danger only. "Bone white" went, being nearly the factory white.

**Not seen:** `hud=speed`, and the outline of the next route in green.
