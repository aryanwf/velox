# Review of the open-class races (#229), with one physics fix

Team: Review

- **Walls on Ringway:** about 175 simulated races with the whole field (no graphics card needed). Opponents touch the walls in grazes of about a second; the longest was 3.9 s (Night Finals), the most speed lost at a touch 16 m/s, and none stayed stuck. Not something a player would call a fault.
- **Fixed, older than this branch:** above about 11 times its resting load the tyre formula gave negative friction, which pushes a car along its slide instead of against it. The open-class review on the laptop saw a car accelerate without limit until the numbers broke; that run could not be repeated here, but pressing the hypercar's body to the bottom of its travel at 250 km/h shows the fault (250 to 65 km/h in under two seconds). The share of grip that load can take away now ends at 70 %, which only matters above 8 times the resting load.
- Sprint opponents on Works drivers reach 300 km/h; none left the road.

**Not tested:** a person driving these races.
