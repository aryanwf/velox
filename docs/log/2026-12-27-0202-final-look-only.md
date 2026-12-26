# Players see the final look only

The user: "no need to show the stages! just show the final perfect version only as the prod ready game."

- Number keys, the stage label and the hint are gone, in development too.
- `?stage=`, `?wipe=` and `__game.setStage` work in development builds only. `scripts/shot.mjs` and `scripts/play.mjs` run on the dev server, so they keep all stages.
- A production build compiles the shaders of stage 6 only.
- The stage code itself stays: the feature teams use it to compare.
- `npm run play` now starts the wipe through `__game.setStage` and checks that number keys do nothing.
