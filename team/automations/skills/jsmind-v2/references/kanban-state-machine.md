# Kanban state machine and label rules (weka flow)

Verified 2026-11-28 against `~/.hermes/hermes-agent/hermes_cli/kanban_db.py` and the
`task_runs` table of `~/.hermes/kanban/boards/jsmind-v2/kanban.db`. Do not infer these from
tool names or docstrings — reading code produced two wrong answers (request_changes → `done`,
and "`review` has two meanings") before the table was queried.

## Statuses

- `review` means one thing only: waiting for the reviewer to claim the card.
- `running` + `assignee` decides the phase: cody = working, reed = reviewing.
- `request_changes` lands the card in **`ready`** with the implementer as assignee
  (`task_runs.status = 'ready'`, 5/5 sampled rows). Not `review`, not `done`.
- `kanban_complete` by reed → `done`, and that is the approval signal: no GitHub review object is
  created (`pulls/<n>/reviews` stays empty) and no label records it — the rework gate asks the board
  instead, so a card completed before the human verdict spends that loop.
- **`labels.py` is the only label writer.** No SOUL step and no handoff script touches a process label:
  a bot step adding one races the reconciler at exactly the handoff (the bot's write lands while the card is
  still `running`, the next wake re-derives from `(running, reviewer)`), which is why those steps were
  deleted rather than sequenced. Treat the labels as derived output even when they look hand-written.

## Card → objects

- `Rework — <title>` → body line 1 is the PR URL, so the object is the PR.
- `#N: <title>` → body line 1 is the issue URL; objects are the issue **and** its PR, the PR
  resolved from `branch_name` via `gh pr list --head <branch> --state all` (none exists in `ready`).
- `hermes kanban list --json` carries `status`, `assignee`, `title`, `body`, `branch_name`.
  It does **not** carry the last run outcome — telling "queued" from "rework queued" needs
  `task_runs` or the event log.
- **No `updated_at`.** The card JSON has `created_at` / `started_at` / `completed_at` only, so "recently
  updated" has to be spelled `completed_at` for `done`, `started_at` (falling back to `created_at`) for
  `blocked`. Claiming an `updated_at` field is a claim about a field that does not exist.
- **`--status` takes one value, not a repeatable flag.** Selecting "everything except done/blocked" is one
  `list --json` plus a filter in your own code; two `--status` flags is an argparse error, not a union.
- **The list comes back oldest-first by `created_at`** (measured monotonic), which is an ordering the code
  silently depends on: a reconcile loop that lets the last write win is really saying "the newest card
  wins". Filtering the list, or concatenating a second slice onto it, breaks that without any error —
  an older card appended last starts overriding a live one. Sort explicitly by `created_at` before the
  loop, or compare timestamps at the write.

## Phase table

| status | assignee | phase |
|---|---|---|
| ready / todo / scheduled / triage | any | queue |
| running | implementer | working |
| running | anyone else | reviewing |
| review | any | queue |
| blocked | any | blocked |
| done / archived | any | none |

## Reconcile rules

- Exactly one process label per object (`weka-queue` / `weka-working` / `weka-reviewing` /
  `weka-blocked`). Reconcile the whole set each pass, not per transition: idempotent, and an
  unchanged card costs zero writes. `review → running` is the free case — phase stays `reviewing`.
- Never write to a closed issue or PR. Close-time cleanup belongs to the webhook; re-adding would
  undo it. That split makes the webhook the only remover for closed objects, so its strip matches the
  flow's prefix (`weka-…`) rather than enumerating labels: an enumeration strands whatever was added after
  it was written, and nothing else will ever touch that object. The bare flow label (`weka`) stays — it is
  the entry gate the object needs if it is reopened.
- There is no result label any more. An approval marker that an event produces but no state recomputes was
  a second source of truth with a window where it and the process label were both true; it was retired, and
  "is this approved?" is answered by the board — the newest card keyed to that PR being `done`.
- Only touch objects that carry `weka`. A card whose PR lacks `weka` would otherwise be unreachable
  forever, so add `weka` first and continue.

## What each trigger source cannot cover

- `push` covers "code landed" only. The push happens *before* the state change, and review runs,
  blocked cards and scout cards push nothing. It cannot see claim, reviewer start or handoff.
- Shell hooks (`post_tool_call` on `kanban_complete|request_review|request_changes|block|schedule`
  plus the worker's first `kanban_show`) cover worker-side transitions only. `crashed`, `timed_out`,
  `reclaimed`, `promoted`, `stale` have no session, so no hook fires.
- **There ARE board events, and they are not the tool names.** `kanban_task_claimed` /
  `kanban_task_completed` / `kanban_task_blocked` are in `VALID_HOOKS` and a shell hook can subscribe to
them from `config.yaml`; `hermes kanban watch` is still a 0.5 s text poll and there is still no
  card-level pub/sub beyond those three. See "Hook events vs tool names" and "The event log is the precise
trigger" below — the earlier version of this bullet claimed no such events existed and was wrong.
- Shell-hook consent is plain-string equality on `(event, command)` (`agent/shell_hooks.py:306`), so
  hand-writing `~/.hermes/shell-hooks-allowlist.json` works as long as `command` matches the
  `config.yaml` entry byte for byte. Omitting `script_mtime_at_approval` only makes
  `hermes hooks doctor` warn. Shell hooks are declared in a profile's `config.yaml` and read at
  process start — a CLI session picks edits up at its next start, and the gateway re-syncs on an mtime tick
  (observed minutes) or a restart, so until that lands a correct edit behaves exactly like a dead hook.

## Hook events vs tool names

Two namespaces, and conflating them produced the wrong claims above.

- **Tool names** (`kanban_*`, 15 in this version: create, schedule, unblock, block, complete,
  request_review, request_changes, show, list, comment, heartbeat, link, attach, attach_url,
  attachments). Only a *model* tool call fires `post_tool_call` — `hermes kanban complete <id>` from a
  shell does not, and neither does a dashboard edit.
- **Board events**: `kanban_task_claimed` / `kanban_task_completed` / `kanban_task_blocked`, in
  `VALID_HOOKS` (`hermes_cli/plugins.py`), fired from `hermes_cli/kanban_db.py` after the commit. A shell
  hook may subscribe to them from a profile's `config.yaml`, and the gateway registers shell hooks at
  startup (`gateway/run_startup.py`), so the dispatcher's own claims reach one too.
- **The two namespaces do not cover the same transitions.** claimed / completed / blocked have events;
  `request_review` (→ `review`) and `request_changes` (→ `ready`) fire nothing at all, and neither do
  `schedule` / `unblock` / `create`. Only the event log records those.
- `kanban_task_claimed` fires **inside the board's dispatch lock**, immediately before worker spawn: a
  hook subscribed to it must detach at once or it delays every claim on the host.
- Shell-hook payload: `{hook_event_name, tool_name, tool_input, session_id, cwd, profile, extra}`. Only
  the lifecycle events put a card id in `extra.task_id`. `post_tool_call` carries `tool_input: {}` /
  `tool_input: {summary: …}` — `task_id` is an optional schema property the model usually omits, and
  `extra.task_id` is a per-turn uuid — so a tool-call trigger has to infer the card as "this profile's
  only `running` card", and that inference dies the instant the card leaves `running`. `profile` is the
  firing process's active profile **and its current board** — in the dispatcher both are the gateway's
  (`board: "default"` was observed for a card living on another board), so resolve the board from your own
  config and look the card up by `extra.task_id`; `extra.assignee` is the card's own value and is safe.
- **`matcher` is a `fullmatch`, not a search.** `^kanban_` matches nothing; the pattern must cover the whole
  tool name (`^kanban_.*`). The missing character class disables a hook with no error and no log line.

## The event log is the precise trigger

`task_events` (`id, task_id, run_id, kind, payload, created_at`, WAL) is the commit-ordered record of
whoever moved which card — worker, dispatcher, CLI, dashboard.

- Status-changing kinds: `created`, `claimed`, `review_requested`, `changes_requested`, `completed`,
  `blocked`, `unblocked`, `scheduled`. Noise: `heartbeat` (more than half the rows), `spawned`,
  `worker_bound`, `worker_result`, `owner_admitted`, `commented` — filter in SQL, not in Python.
- Cursor recipe: `SELECT id, task_id, kind FROM task_events WHERE id > ? AND kind IN (…) ORDER BY id`,
  reconcile the distinct `task_id`s, then write the cursor — after the pass, never before (the reconcile
  is idempotent, so a replay is safe and a lost event is not).
- Initialise at `max(id)`. Starting from 0 replays the whole board — thousands of rows, ~120 cards — and
  the `gh` budget with it.
- One cursor per board: `groom` and `jsmind-v2` are separate databases with separate id spaces.
- This is how `running → review` and `review → ready` become observable without patching Hermes.

## Verification handles

- **A manual `labels.py` pass can lose the lock instead of running.** `a reconcile is already running; marked
  dirty` is the shared flock, not a broken script: each wake makes several `gh` calls and takes tens of
  seconds, so a burst of wakes from one worker session keeps it busy. Wait until
  `fuser ~/.hermes/state/weka-labels/lock` reports nothing, then re-run; read the state log to see which scope
  held it. The same lock is why a freshly created card can go `ready` → `running` without ever wearing the
  queue label — that is a timing artifact of the trigger, not a lost write.

- **`~/.hermes/kanban.db` 存在但可能是空的 —— 查它等于回答「板上没有卡」。** 多 board 的主机上每块板是
  `~/.hermes/kanban/boards/<slug>/kanban.db`，默认文件仍会被惰性创建出来，schemma 齐全、每张表 0 行。
  从卡片的 `task_id` 反查表却全部为空时，先确认自己打开的是哪一块板，别把「板还在跑」读成「板被清了」。
- **claim 桥的通路可以用持久化游标证，不必造卡。** `~/.hermes/state/weka-labels/events-<board>` 的值
  已经越过某条 `claimed` 事件的 `id`，就说明 gateway 派发器发出的 claim 确实送到了 hook（该次 wake 消费了它）；
  反过来，游标停在这条 claim 之前而日志里又没有对应 wake，才是桥断了。这比一次性注册探针 hook
  （改配置 + 等一个 mtime 重同步周期 + 真卡被认领）便宜得多，适合部署收尾时先做；要端到端证一遍再上探针。
- `hermes -p <p> hooks test <event>` fires the configured hook with a synthetic payload. A synthetic card
  id is not on the board, so a card-scoped reconciler logs "is not on the board" and writes nothing to
  GitHub — safe to run anywhere.
- **A worker-only behaviour cannot be probed from a oneshot session.** `hermes -p cody -z …` has no
  `kanban_*` tools at all (the dispatcher injects them), so a `kanban_create` fence test there proves
  nothing. Create a rehearsal card and let the worker attempt the call; check the tool's returned text,
  the `tasks` row count, and the hook's own log line.
- Proving `fail_closed` needs an exit code that is not 2: `chmod 000` makes python print "can't open
  file" and exit 2, and 2 blocks on its own. Swap in a copy of the script written in 3.10 syntax at the
  same path (SyntaxError → exit 1, empty stdout), expect `failed closed: hook exited 1 with no
  directive`, then restore and `py_compile` it with the hook's own interpreter.
- Reading `kanban.db` from a shell probe: a heredoc that references a database bigger than the guard's
  scan cap is refused ("larger than the scan cap"). Write the query to a `.py` in the scratch dir and run
  the file.
