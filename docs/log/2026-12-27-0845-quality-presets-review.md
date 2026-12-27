# Review of quality presets and dynamic resolution (PR #101)

Independent agent review. All 304 tests passed on main with #130; after #125 typecheck and the graphics and UI tests. The production build passed before the career and #130 came in.

Checked in the browser with frozen stills, no console errors, on a 1080p display that Windows scales:

| | Scene drawn at |
|---|---|
| `high`, 150 % and 125 % | 1920x1080 |
| Saved `low`, 150 % | 1344x756 |
| Saved `ultra`, 150 % | 2304x1296 |
| Saved `low`, `quality=high` in the address | 1920x1080 |

Added by the reviewer, not seen on screen:

- Switching dynamic resolution off, while the picture was lowered, left it blurry until the window changed size. It now gets its full size back at once.
- `SHIPPED.dynamicResolution` is on, so the switch shows in the settings.

**Open:** a screen that runs below about 57 Hz always looks too slow to the governor, so it tries a lower resolution about every 30 s, for good. The hitch of a change of resolution has not been seen by anyone. `npm run play` follows on main.
