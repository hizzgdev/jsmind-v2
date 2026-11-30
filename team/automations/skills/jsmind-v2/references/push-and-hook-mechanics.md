# Pushing in this repo: the hook, and how to wait for it

The pre-push hook is a gate that runs the whole suite. It is also the most common way a push fails for a
reason that has nothing to do with the code.

## The hook caches one verdict per commit

`core.hooksPath=scripts/git-hooks`, so every push runs format-check, then type-check, then `npm run test`
(all of it), then writes `logs/pre-push/check-status-<full-sha>`:

- file exists **and contains `PRE_PUSH_SUCCESS`** — checks are skipped and the push goes straight through;
- file exists **without that marker** — the hook exits 1 at once with `❌ Pre-push checks failed for commit
  <sha>`, prints the same path, and appends nothing to it.

That second branch is the trap. A run that was killed mid-flight — a foreground command timeout, a closed
session — is indistinguishable from a genuine failure, and every later push of that commit fails in under
a second. The tell is that the log's mtime and line count do not change.

## Recovering, and not re-poisoning it

1. Delete the stale file: `rm -f logs/pre-push/check-status-$(git rev-parse HEAD)`.
2. Do not retry the push in the foreground with a short timeout. The suite takes ~165 s here (413 tests
   across 42 files on a 4 GB box), plus the formatter and compiler ahead of it, so a 120-180 s ceiling
   kills it again and leaves the same poison. Run the push in the background with notify, then poll:
   - `grep -c PRE_PUSH_SUCCESS "logs/pre-push/check-status-$(git rev-parse HEAD)"`
   - `git ls-remote --heads origin <branch> | cut -c1-12` equals `git rev-parse HEAD | cut -c1-12`.
3. To settle whether the code is at fault without pushing, drive the hook yourself. A pass writes the
   marker, so the next push is instant:

```
SHA=$(git rev-parse HEAD)
printf 'refs/heads/<branch> %s refs/heads/<branch> \n' "$SHA" \
  | sh scripts/git-hooks/pre-push origin github_hermes:hizzgdev/jsmind-v2.git
```

## Two ways a push looks successful and is not

- `git push ... 2>&1 | tail -6` reports `tail`'s status, not `git`'s. Confirm the branch tip with
  `git ls-remote` before telling anyone it landed.
- A push started in the background finishes after the turn that started it. Its completion notice is a
  receipt for work already reported, not a new event: check the remote sha instead of re-pushing or
  re-reading the message as a failure.
