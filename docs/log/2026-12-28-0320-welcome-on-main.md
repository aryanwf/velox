# The welcome of #141 reaches main

Team: Reviews and merges

PR #141 (a welcome for new players, race results that fit the screen) was merged on 27 December, but into the branch of #134 instead of main: the reviewer did not change its target after #134 was merged. Players therefore still saw results that were cut off at the top in 16:9. It was noticed in the browser run for #160.

This brings the same, already reviewed commits to main. All merged PRs were compared with main: no other one is missing.

All 127 gameplay, UI and vehicle tests pass. From now on the target of a PR is checked before the merge, and main is checked for its commits afterwards.
