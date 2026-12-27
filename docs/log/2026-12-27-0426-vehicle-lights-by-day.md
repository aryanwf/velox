# Vehicle lights shine by day

Branch `fix/vehicle-lights-by-day`, from the review of #71. Emissive parts followed `night`, so brake lights would have been black by day.

- `SurfaceExtension.ownLights` marks a material whose emissive parts are a vehicle's own lights. The hero and traffic set it.
- In the light pool, emitters of kind `vehicle` ignore `night`.
- The red glow behind a car no longer follows `night`. Headlight pools, lamps and signs still do.

Checked: typecheck only. No map uses daylight yet, so there is nothing to take a picture of; the first daylight PR will show it.
