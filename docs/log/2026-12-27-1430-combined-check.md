# Combined check before the finished copy: street reflections after a change of size

Checked on da2aa24: production build passes; all 385 unit tests pass, three of them only when run again, because they ran out of time on the busy laptop. `npm run play`: 16 of 18; the other two are the known small differences between frozen frames (#122).

## Two faults, fixed here

- **The wet street lost its reflections and turned black** once the picture changed its size: when a player resizes the window or goes fullscreen, and when dynamic resolution lowers the picture. It stayed so until the page was loaded again. three.js leaves the old size in a depth texture. The road reads the mirror's depth before the mirror is drawn again, so it was allocated at the old size, for good.
- **The hint to rewind stayed on screen after a rewind**, until the clock had passed the moment of the crash again.

## How it was checked

- The first with a window that grows and shrinks again: five kinds of complaints from the graphics card before, none after, and the reflections are back in the picture.
- The second with a new test.

No unit test covers the first: it needs a graphics card.
