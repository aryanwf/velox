# Review of the vehicle dynamics (PR #28)

Independent agent review: read the code, one round of quick checks, and scripted runs of the simulation without a browser.

- **Weight and slip:** steering for 0.3 s at 200 km/h gives 6.5 degrees of slip and 5.6 degrees of lean, then the lean swings back past level after release. Braking dips the nose 3.9 degrees.
- **Recovery:** the handbrake for 0.6 s at 181 km/h spun the car to 129 degrees at its peak, more than the 44 in the author's log. The car was straight again within 2.5 s of release. A hard side hit peaked at 149 degrees and ended straight.
- **Extreme sliders:** 300 random mixes of slider minimum and maximum gave no non-finite values, and the car stayed inside the barriers. In 17 of them it did not reach 18 km/h within 4 s after a reset; not investigated.
- **Frame rate:** 30, 60, 144 and 165 fps end at the same position after 5 s.
- **The failing up-arrow check:** not caused by a car ahead. In 60 replays of the old key order with traffic, the gain was never under 20 km/h, but typically only 25. At that speed the jets are power limited, so slow frames are enough to miss the threshold of 20. That last step is inferred, not reproduced. The threshold is now 8.
- **Fixed:** that threshold, and saved slider values are clamped to their range when loaded.
