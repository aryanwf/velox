# How we ship

## Pull requests

- Nothing goes directly to `main`. One feature per PR, on a small branch such as `feat/city-corners` or `fix/turning-grip`.
- Each PR links the issue it closes, if there is one, and fills in the template with real results.
- A PR merges only when typecheck, build and tests pass **and** an agent other than its author has reviewed it. Authors do not merge their own PRs.
- Never force-push to `main`. Commit small and push often.
- Keep to the module boundaries (see [ARCHITECTURE.md](docs/ARCHITECTURE.md#file-ownership)).

There is no CI. The author runs the checks; the reviewer reads the code and repeats what is in doubt:

```
npm run typecheck
npm run build
npm test
npm run shot -- --t 12 --bench 1
npm run play
```

The last two open the game in a browser; see [DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Tests

- A test earns its place when it guards something a player or a save would lose: a save that no longer loads, wrong pay, a race that is refused, a freeze, a wall driven through, something visible that is gone. A fault that has really happened gets one.
- Not worth a test: a value copied from the code, what the type checker already says, the same behaviour a second time, a detail that changes at every rework.
- A proof that a rework gives the same result as before belongs in the PR text, not in the repository, and neither does a copy of the old code.
- Keep simulations as short as still reaches the situation they guard.

## Commits

- Every commit message and PR title follows [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, for example `feat(career): raise the starting credits`. Types: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `chore`, `style`, `ci`, `revert`.
- Split big work into several commits, one step each, that build on their own where possible: logic, interface, tests and docs apart. Never one big commit at the end.
- Everything reaches `main` through a PR, docs and small fixes included, and only as a merge commit: `gh pr merge <n> --merge --subject "<PR title> (#<n>)"`.
- Do not skip the `commit-msg` and `pre-push` hooks where a clone has them. No force-push on shared branches, no history rewrite, no `git stash`.

## Worktrees

Each branch gets its own worktree, so branches do not disturb each other:

```
git fetch origin
git worktree add ../velox-city -b feat/city-corners origin/main
cd ../velox-city
npm install
```

Remove it after the merge with `git worktree remove ../velox-city`.

## Pushing

The repository belongs to `aryanwf`: push and open PRs as that account (`gh auth status` shows it). Never print or store a token.

## Keeping the repository clean

- No work logs, reports or notes in the repository: what was done, why, and how it was tested goes into the PR text.
- A new document only when a player or developer needs it for good; otherwise extend an existing one. `README.md` stays as it is.
- `docs/PROGRESS.md` gets a short entry with one compressed picture for each visible change.
- Remove a picture, script or document in the PR that makes it useless.
- Branches are deleted after their merge: GitHub does it there, `git branch -d` here.

## Never commit

- Pictures, video or other material that is not ours, unless its licence allows it and is recorded beside the file. Our own game screenshots may go in `docs/images/progress/`, compressed.
- Tokens, credentials or personal data
- `node_modules/`, `dist/`, `shots/`, scratch files and one-off scripts
