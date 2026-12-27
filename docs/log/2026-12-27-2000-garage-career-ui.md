# Garage, career and new modes in the UI

## What was done

- **Cars:** choice with prices in the garage. The highlighted car shows its own figures; one that is too expensive says how much is missing. The race setup page now repaints the car after a change.
- **Upgrades and tuning** use the real kits and settings. The figures are measured again 250 ms after a slider rests, because measuring takes a moment.
- **Reputation:** the title shows credits, reputation and the event that opens next. The results list what has just opened. Needs two optional fields in the UI contract, `UiView.reputation` and `EventInfo.reputation`.
- **New modes:** the gap to the ghost under the clock, taking turns with the splits; a meter while the police are about to arrest; no "0:00.000" when no lap was finished.
- Reputation was added to the credits in the results. Fixed. Events without opponents say "Prize" instead of "First prize".

## Checks

Typecheck, 298 tests and the production build pass.

In the browser, in both window shapes: bought and fitted an engine kit, changed the final drive (kept after a reload), bought the hatch, raced it and the H7, retired. No console errors. Two runs, because the first script tried a setting that needs a kit. Fixed afterwards and looked at again: garage tabs were unreadable in portrait, and figures wrapped.

Not seen: rewards after a finished race, 'Now open', the ghost gap, the arrest meter. Frame times were not measured.

## Open

- An owned car that is not selected is shown in its standard paint while highlighted, because `CarOffer` has no look.
- The garage figures come as text in km/h, also for players who chose mph.
