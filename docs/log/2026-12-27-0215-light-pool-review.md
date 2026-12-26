# Review of the light pool and shader warm-up (PR #26)

Independent agent review: read the diff, merged main, ran typecheck, build, tests and one portrait shot at stage 6 (no console errors). Lights fade to zero before they lose their slot, the pool size stays fixed, and hero lights never fade. The first-visit stall was not measured again. No changes were needed.
