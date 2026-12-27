# 2026-12-27: contact in bends, the mirror on slopes, and the guides

## Contact between cars

Distances were taken along the centre line, which in a tight bend is up to 22 % off. On the inside of Copperyard's tightest right-hander a rear-end hit was missed altogether.

- `Track.relative(a, b, out)` gives the true position and direction of one place seen from another. It works over any number of laps, so a lapped car can be hit.
- `collideOn` in `src/game/contact.ts` moves both cars into the straight frame of the first one, uses the existing contact code there, and moves them back.
- On a straight it gives the same result as before, to six decimals.
- Not changed: distances for traffic behaviour, near misses and barriers still use the centre line. They are judgements by drivers or measured across the road, where the error is small.

## The mirror on slopes

![A wet downhill stretch before and after](images/2026-12-27-mirror-slope.webp)

The road mirror is one level plane. On a slope it showed the wrong place, so the reflection now fades with the lean of the road and its distance from the plane. Two stills:

- **Flat, Copperyard:** identical to the byte.
- **4.5 % downhill, Whitepine with city content:** the false reflection is gone. The wet road looks drier there; a stand-in from the reflection cube is an idea for Graphics.

## `Track.relief` (#95)

Checked by running it on Snow's own field: the road is unchanged, height and slope agree, 2 us more per call. The review is on the PR. One finding: Gameplay's snow bank and the relief would both push the car back.

## Guides

`docs/ARCHITECTURE.md`, `README.md`, `CONTRIBUTING.md` and the PR template describe the racer with three maps. The stages from flat to finished are now a short note on development looks.

## Checks

Typecheck, 219 unit tests and the build pass. No race with cars side by side through a bend was watched.
