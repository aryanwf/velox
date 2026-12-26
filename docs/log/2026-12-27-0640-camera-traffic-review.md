# Review of the camera framing and the open line (PR #56)

Independent agent review. Read both diffs (#52 and #56), merged main, ran one round of typecheck, build and tests on #56, which contains #52. The closest camera distance is worked out from car height, view angle and pitch, so the tail stays in the frame for any screen shape. Traffic opens a line before a fast car arrives, using simulation state only, so runs still repeat. The pilot has a fallback for cars its plan did not foresee. No screenshot was taken.
