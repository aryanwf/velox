# How we ship

## Pull requests

- Nothing goes directly to `main`. One feature per PR, on a small branch such as `feat/city-corners` or `fix/turning-grip`.
- Each PR links the issue it closes and fills in the template with real results.
- A PR merges only when typecheck, build and tests pass **and** an agent other than its author has reviewed it. Authors do not merge their own PRs.
- Never force-push to `main`. Commit small and push often.
- Stay inside your team's folders (see [ARCHITECTURE.md](docs/ARCHITECTURE.md#file-ownership)).

There is no CI. The author runs the checks and the reviewer runs them again:

```
npm run typecheck
npm run build
npm test
npm run shot -- --t 12 --bench 1
npm run play
```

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

Each team works in its own worktree, so branches do not disturb each other:

```
git fetch origin
git worktree add ../nsr-city -b feat/city-corners origin/main
cd ../nsr-city
npm install
```

Remove it after the merge with `git worktree remove ../nsr-city`.

## Pushing as aryanwf

The repository belongs to `aryanwf`, but another account may be active in `gh` on this laptop, and other sessions rely on it. **Do not run `gh auth switch`.**

**git** is already set up in this clone and all its worktrees: `git push` just works. For a new clone, run once in PowerShell:

```powershell
git config --local --add credential.https://github.com.helper ''
git config --local --add credential.https://github.com.helper '!f() { test "$1" = get && echo username=aryanwf && echo "password=$(gh auth token --user aryanwf)"; }; f'
git config --local credential.https://github.com.username aryanwf
```

The empty first entry turns off the global helper for this repository. The token is fetched at push time and is never stored in a file or URL.

**gh** needs the token in the environment of the one command that uses it:

```powershell
$env:GH_TOKEN = gh auth token --user aryanwf
gh pr create --draft --fill
Remove-Item Env:GH_TOKEN
```

Never print the token.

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
