# Host memory: which process was it, and what was it running

Answering "what killed it" on this box needs two independent facts: which binary the victim was, and what
the workers were doing at that minute. Neither is in the OOM line itself.

## Two browser stacks, two `comm` names

| `comm` in dmesg | binary | who spawns it |
|---|---|---|
| `chrome` | `<HERMES_HOME>/tools/chromium-*/chrome-linux64/chrome` | Hermes `browser_exec` (the review flow's CDP measurements) |
| `chromium-browse` | `/usr/bin/chromium-browser` (truncated at 15 chars) | this repo: `npm run test:ui`, `jsmind export`, `npm run render-preview` |
| `node` / `node-MainThread` | the bundled node | `npm test`, `tsc`, `docs:api`, a bundler |

`ls -la /usr/bin/chromium*` settles it in one call: when only `chromium-browser` exists, the CLI's
`BROWSER_CANDIDATES` list in `src/cli/browser.ts` falls through to it, which is why export and the UI
harness show the same name. Two names inside a single OOM event means two sources ran concurrently.

One Chromium instance is 6-10 processes (browser, renderer, gpu, utilities), so a victim count is not a
launch count. One `browser_exec` call is a chrome instance **plus** a python kernel measured at 250-290 MB
in the OOM task list.

## Where browsers enter this repo

- `npm run test:ui` → `__tests__/ui/helpers.ts` → `findBrowser()` → first of
  `$CHROME_PATH`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`, `/usr/bin/google-chrome*`.
- `jsmind export` → `src/cli/browser.ts`, same candidate list, CDP over Node's built-in WebSocket.
- `npm run render-preview` → `scripts/render-preview.ts`, wraps the CLI export with one retry (it exists
  because a shared CI runner sometimes fails to start chrome).
- `browser_exec` from a review/implement worker — `team/automations/skills/jsmind-review/SKILL.md` tells
  the reviewer to open the PR preview at a *different* window size than the implementer used and read
  transforms/rects over CDP. That is ten calls in two minutes when a viewport change is under review.
- my own visual review: `git show origin/<branch>:example/playground.html` plus the host's chromium.

## Counting what actually ran

Per-profile session databases hold every tool call. `~/.hermes/state.db` is the default profile;
workers are `~/.hermes/profiles/{cody,reed,scout}/state.db`.

```sql
SELECT date(timestamp,'unixepoch','+8 hours') d,
       sum(tool_calls LIKE '%"terminal"%' AND tool_calls LIKE '%npm run test:ui%')   AS test_ui,
       sum(tool_calls LIKE '%"terminal"%' AND tool_calls LIKE '%jsmind export%')    AS export_cli,
       sum(tool_calls LIKE '%"terminal"%' AND tool_calls LIKE '%render-preview%')   AS preview,
       sum(tool_calls LIKE '%"browser_exec"%')                                      AS browser_exec
FROM messages
WHERE date(timestamp,'unixepoch','+8 hours') >= '2026-11-20'
GROUP BY d ORDER BY d DESC;
```

Two traps in that query:

- **Without the `"terminal"` guard the count roughly doubles.** The same string appears in review
  comments and in `write_file` bodies that quote a command, so `LIKE '%test:ui%'` counts prose as a run.
- **Count a single day per hour to line up with kill timestamps**:
  `strftime('%H',timestamp,'unixepoch','+8 hours')` plus a `date(...)='<day>'` filter. A day of 32 kills
  is almost always two or three clusters, not uniform pressure.

## Recovering the kill list after a reboot

journald vacuums per-boot kernel lines, so after a reboot `journalctl -k` can show only the current boot
while `journalctl --list-boots` still lists the older ones — and a `--since` window silently returns
nothing rather than saying the data is gone. In that order, before concluding there is no record:

1. `zgrep 'Killed process' /var/log/messages-*.gz` — rsyslog keeps roughly four weeks, and the live
   `/var/log/messages` has already rotated past a days-old incident.
2. `sqlite3 ~/.hermes/state.db "SELECT content FROM messages WHERE content LIKE '%Out of memory: Killed
   process%'"` — anything already printed in a session is stored there.
3. A zero from a source that should have it is a query bug, not a finding: if the same grep over the whole
   journal and over a `--since` window disagree, the window filter is wrong.

Group the result by hour and by victim name; a cluster with no `browser_exec` and no `test:ui` call in the
same hour is the build/test class, whatever the morning's theory was.

## What each class means for the fix

- **Concurrency class** (`node`, `node-MainThread`): the caps in `~/.hermes/config.yaml` → `kanban:`, and
  a ceiling around any full suite — `systemd-run --user --scope -p MemoryMax=2G npm test`.
- **Browser class** (`chrome`, `chromium-browse`): lower `browser.inactivity_timeout`, keep two workers
  from driving chromium at the same time, and budget one `test:ui` launch as a browser start when reading
  headroom — CI already runs the same suite, so a local run is a duplicate cost unless the change touches
  `__tests__/ui/` or `dist/`.
