# Review of drawing near things first (PR #209)

Independent agent review, by reading and by looking, merged with main after #210: typecheck, the graphics tests and the production build pass. This note was left out of the merge by mistake and follows with a later one.

**The picture stays the same.** Main and this branch were compared at 1920x1080 in four places, before #210 was merged in: the Boulevard in the rain, the Frozen Lake Stage by evening and by night, and the motorway by day. Only scattered pixels differ (PSNR 66 to 82 dB).

**The garage still moves.** Positions are now updated once per frame, so the garage was opened: the view keeps turning, and choosing another car puts it on the stand.

Not tested: photo mode, the replay, `ultra` and `low`. The time saved is the author's measurement and was not repeated.
