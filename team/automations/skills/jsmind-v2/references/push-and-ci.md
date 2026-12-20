# Pushing a branch, and what the local hook caches

`core.hooksPath=scripts/git-hooks`, so every pushed commit runs `format-check`, `type-check` and the
full `npm run test` first. Measured here: ~165 s, and the full suite is the slow one — `test-lite` is
the fast local signal, the hook does not use it.

## Give the push its own window

All of that time is spent inside the hook, so a tool-level timeout on `git push` kills the hook as
well as the transfer, and the hook's state file survives the kill — next section. Push in the
background with a completion notification, or with a window well past three minutes, and do not
re-run it in a loop while it is still working.

## A killed push poisons the commit

The hook keys its result on the pushed sha: `logs/pre-push/check-status-<sha>` (gitignored). File
exists with `PRE_PUSH_SUCCESS` inside → checks are skipped. File exists **without** that line → the
hook exits 1 at once with `❌ Pre-push checks failed for commit <sha>` and writes nothing further.
The log then stops growing, so the failure reads as "my change broke the build" when it actually
means "an earlier push was interrupted".

Tell: the status log ends mid-suite — no `# fail` line, no `Total elapsed`, no end-time block — while
the hook's stdout claims the checks failed.

Fix: delete the file and push again. To avoid paying for the checks twice, run the hook by hand once
with the ref on stdin, so it writes the marker the next push trusts:

```
sha=$(git rev-parse HEAD)
printf 'refs/heads/<branch> %s refs/heads/<branch> \n' "$sha" | \
  sh scripts/git-hooks/pre-push origin "$(git remote get-url origin)"
```

That takes the same ~165 s; run it in the background, then confirm `PRE_PUSH_SUCCESS` in
`logs/pre-push/check-status-<sha>` before pushing. Amending the commit changes the sha, hence the file
name, hence a fresh run.

## Branch, commit and PR shape

- Branch naming and the push flow: `team/conventions/branch-and-pr.md`. A branch named after the work
  instead of the artifact can be renamed while it is unpushed: `git branch -m team/<slug>`.
- Commit message and PR title in English as `<type>(<scope>): <subject>`; the PR description may be
  Chinese. The type table is in `team/conventions/commit-types.md`, the branch and PR shape in
  `team/conventions/branch-and-pr.md` — read them, do not restate them anywhere else.
- The case the table leaves implicit: `skills/**` and `team/**` changes are **not** `docs` (`docs`
  means `docs/{zh,en}/guide|reference`) and not `feat`/`fix` (no `src/` file touched, so no shipped
  artifact changed). They land as `team(<scope>)`.
- Do not add the `hubie` label on your own initiative — it is the switch that hands the PR to the
  agent review flow. Open the PR plain and let the owner label it, unless they asked for that flow.

## When the owner merges while you are mid-edit

This repo merges fast: the owner can squash-merge the PR and delete the branch between two of your
turns. Two symptoms, in this order:

- `git push origin <branch>` fails with `error: src refspec <branch> does not match any` — the local
  branch is gone; the remote not having it is a consequence, not the cause.
- `git status -sb` then reads `## master ... [ahead 1]`: a commit made after the merge landed on
  `master`, because the checkout was switched out from under the session.

Recovery keeps `master` clean and puts the commit back on a branch:

```
git branch team/<slug>          # the commit currently sitting on master
 git reset --hard origin/master  # master back to exactly what was merged
 git checkout team/<slug>
 git push -u origin team/<slug>  # new sha, so no cached hook marker: allow ~165 s again
```

Habits that make this cheap: `git status -sb` plus `git rev-parse --abbrev-ref HEAD` immediately
before every commit (a branch that moved under you is otherwise silent), and never push to `master`.

## CI after the push

`gh pr checks <n>` a couple of minutes later; `gh pr view <n> --json
mergeable,mergeStateStatus` gives `MERGEABLE` / `CLEAN` as the go signal. A prose-only change should
see two jobs pass — "Docs site" and "Format, types, tests, build" — with the optional ones (UI tests,
Render preview) skipped by change detection. `mergeStateStatus` is the field to quote back, not the
count of green ticks.

### Review feedback that is not there yet

`gh api repos/<owner>/<repo>/pulls/<n>/comments` lists inline review comments and
`gh pr view <n> --json reviews` lists submitted reviews. Both empty while the owner says they left
comments means nothing was **submitted** — a review still in draft is visible only to its author, and
no API call from this side will show it. Ask them to submit the review or paste the text; do not report
"there are no comments" as if the feedback did not exist.

## Two ways a push looks successful and is not

- `git push ... 2>&1 | tail -6` reports `tail`'s status, not `git`'s. Confirm the branch tip with
  `git ls-remote --heads origin <branch>` (compare the first 12 chars against
  `git rev-parse HEAD | cut -c1-12`) before telling anyone it landed.
- A push started in the background finishes after the turn that started it. Its completion notice is a
  receipt for work already reported, not a new event: check the remote sha instead of re-pushing or
  re-reading the message as a failure.
