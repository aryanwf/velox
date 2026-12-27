# 2026-12-28 22:00: night on the motorway, worked out afresh

![Cloudy night on the left, clear night on the right, at 250 km/h](images/2026-12-28-highway-clear-night.webp)

What it has to do: road and lines readable at 250 km/h, cars and barriers standing out, and lamps that fit the violet night and their winged shape.

- **Road:** real reflectances instead of factors by feel. Tarmac bleached by salt and frost throws back 10 to 16 % of the light, paint 58 %. The asphalt picture is divided by its own mean, so the numbers mean what they say.
- **Lamps:** strength 340, worked out for the darkest spot of any lane, halfway between two posts next to the median. Asphalt there stays clearly lighter than black, and snow under a post keeps its texture. Ivory over the median, lilac white along the verge. All of it is in `LAMPLIGHT` and `REFLECTANCE` in `section.ts`.
- **Headlights on the road** are neutral white.
- **Clear night:** violet like the cloudy one, with a brighter moon.
- **Town on the horizon:** a closed row of houses with a few taller buildings, a little brighter than the sky. The far hills open up in front of it; they had hidden its feet, which made the windows float.

## Results

Judged on screen together with #203, which is not part of this branch: road, lines, barriers and traffic are clear at 250 km/h on both nights. The two lower pictures are from before the last change to the town, which does not show in them. `tsc` and the highway tests (25) pass.

The reflectances hold by day as well, so the asphalt may be a little lighter then. Day and dusk were not looked at. Frame time was not measured.
