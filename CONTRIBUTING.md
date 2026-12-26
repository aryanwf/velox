# How we ship

## Pull requests

- Nothing goes directly to `main`. One feature per PR, on a small branch such as `feat/city-instancing`, `feat/planar-reflections` or `feat/hero-car`.
- Each PR links the issue it closes and fills in the template with real results.
- A PR merges only when typecheck, build and tests pass **and** an agent other than its author has reviewed it. Authors do not merge their own PRs.
- Never force-push to `main`. Commit small and push often.
- Stay inside your team's folders (see [ARCHITECTURE.md](docs/ARCHITECTURE.md#file-ownership)).

There is no CI. The author runs the checks and the reviewer runs them again:

```
npm run typecheck
npm run build
npm test
npm run shot -- --stage all --t 12 --bench 1
npm run play
```

## Worktrees

Each team works in its own worktree, so branches do not disturb each other:

```
git fetch origin
git worktree add ../nsr-city -b feat/city-instancing origin/main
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

## Log

Add one file per PR or work session to `docs/log/`, named `YYYY-MM-DD-HHMM-topic.md`. Cover what was done, decisions and reasons, commands and their outcomes, failures and dead ends, measurements, and next steps. Say so when something is written from memory.

## Never commit

- `reference/` or anything else from the reel: it is someone else's content. Our own game screenshots may go in `docs/log/images/`, compressed.
- Tokens, credentials or personal data
- `node_modules/`, `dist/`, `shots/`
