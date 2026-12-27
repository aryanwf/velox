# Review of city weather and time of day, and falling snow (PR #138)

Independent agent review, by reading, merged with main after #119: typecheck passes. In the full run 330 of 331 tests passed; the race test went over its 30 s on the busy laptop and passed when the gameplay tests ran alone.

**The default, night rain in the city, has not changed.** In the code every new term is zero there. Two stills on the Boulevard (t = 2 and 12 s), main with #119 against this branch, differ by a PSNR of 83 and 84 dB, which nobody can see. Draw calls are the same.

- Signs keep 8 % of their light by day, on the highway and the snow map too.
- Light on the edges of dark cars stays off in the city at night.
- The mirror is left out on dry streets.

With #139 on main, the menu's choice, the picture and the grip agree on wet or dry in all 16 pairs of weather and time, checked with a throwaway test. Without a choice it is night rain with the full wet grip, as before. The 84 gameplay and 197 graphics, UI and city tests pass.

Open: nine of the 16 pairs of weather and time have not been seen; drizzle at dusk and storm by day follow in the next combined run. Frame times by day are not measured.
