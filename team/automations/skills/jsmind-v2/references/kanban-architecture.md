# Kanban Agent Architecture Design Guide

Design principles and patterns for building an event-driven, Kanban-based
agent team for jsmind-v2. The architecture connects GitHub (human UI) with
Kanban (bot communication) through a webhook bridge, with the dispatcher
handling all worker spawns.

Read this before changing the webhook script, either SOUL, or how a card is
created — most defects in this flow come from assuming a kanban verb exists or
works on a state it does not.

## Architecture overview

```
GitHub                    Webhook script              Kanban board
------                    --------------              -----------
Issue opened+assigned ──→ kanban create ────────────→ card (ready)
PR comment             ──→ verb depends on card state (see matrix)
PR merged              ──→ new child card (cleanup)

Kanban board              Dispatcher                  Workers
-----------               ----------                  -------
card ready + assignee ───→ spawn worker ────────────→ Cody
card review + assignee ───→ spawn worker ────────────→ Reed
```

## Card lifecycle: a card is ONE unit of work, `done` is immutable

This is the rule the flow gets wrong most often. A card is not "the PR and
everything that will ever happen to it". When a card completes, its record is
history; follow-up work is a **new child card**, never a revived parent:

```bash
hermes kanban --board jsmind-v2 create "<follow-up title>" \
  --assignee cody --parent <done-card-id> --body-file <brief>
```

- A child whose parents are all `done` is created directly in `ready`; the
  parent's completion `summary` + `metadata` ride into the child's worker
  context verbatim under `## Parent task results`. That is the context channel —
  git state tells the child *what* the code looks like, not *why*.
- No `kanban` CLI verb reopens a `done` card (`edit` cannot touch status;
  `promote` takes only todo/blocked; `unblock` only blocked/scheduled;
  `reopen-review` only `review`). Dashboard drag/PATCH is the only done-reopen
  path, so on a CLI-only host treat `done` as terminal and plan for child cards.
- Same-card rework is the *other* mechanism and only exists while the card is
  live: `request-changes` (back to the implementer) or crash→reclaim retries.

**Decide the granularity before writing the flow.** Two self-consistent choices:

- **Card = one code change.** Reviewer ends the card with `kanban_complete`;
  "done" means "ready for a human". The merge and any later fix are out of band
  (merge → a cleanup child card; human feedback → a rework child card).
- **Card = one PR.** Create with `--completion-contract OWNER/REPO`, which makes
  `complete_task` verify the published PR's required checks before the card can
  close; review then ends with `kanban_block(kind=needs_input)` so the card waits
  for the human instead of closing. Needs branch protection / required checks on
  the repo, and the human side still has to unblock.

### Verb × state matrix (what actually wakes a card)

| Goal | Verb | State precondition |
|---|---|---|
| Implementation run | `create --assignee <coder>` / `assign` on `ready` | status `ready` |
| Hand a card to review | `request-review [--reviewer <p>]` | accepted from `ready` **and** `running`; review-lane spawns skip the `recent_success` / `active_pr` respawn guards |
| Reviewer sends it back | `request-changes <id> --reason …` | card `running` with a run claimed from `review` |
| Ask a human for a decision | `kanban_block(reason=…, kind=needs_input)` | any live card |
| Human answers / resumes | `unblock <id>` (+ `assign` if the profile changes) | blocked or scheduled |
| Nudge a parked card forward | `promote <id>` | todo or blocked |
| Follow-up after completion | `create --parent <done-id>` | parent `done` |
| Change assignee | `assign <id> <profile>` | any state except running+claimed; **changes no status**, so it does not wake a done/blocked card by itself |

### The human gate: why it is exactly two states

A worker's only terminal verbs are `complete`, `request_changes`, `block` — there
is no schedule tool and no unassign — so "stop and wait for the human" collapses
to `done` or `blocked`. Two consequences the matrix above does not spell out:

- **`complete` accepts `blocked` and `review` directly** (`running|ready|blocked|review
  -> done`); a non-review completion needs a non-empty `result`/`summary`. So a
  human approving a parked card runs `complete`, not `unblock` + `complete` —
  `unblock` restores the block's source phase (`review`), and the next 60 s tick
  re-spawns the reviewer before the human can finish.
- **Blocking is counted.** `block_kind` recurrences hit `BLOCK_RECURRENCE_LIMIT = 2`
  (untyped blocks count as one kind), and the second block routes the card to
  `triage` — not `blocked`. `unblock` deliberately keeps the counter; only
  `complete` clears it. A human-review gate therefore degrades to `triage` on the
  second round, and `triage`'s only CLI exit is `specify`, an aux-LLM call that
  rewrites title/body. Exiting without touching content: call
  `specify_triage_task(conn, task_id)` with no title/body (it lands `todo` and
  calls `recompute_ready`, so a parent-free card is `ready` at once).
- **Do not raise that constant in the source tree.** `~/.hermes/hermes-agent` is a
  git checkout and a local edit makes it dirty, which `hermes update` refuses
  (`update_cmd_git.py` returns `dirty`). Either exit `triage` deterministically as
  above or take a `kanban.block_recurrence_limit` config upstream.

A worker may only touch its own card, through the `kanban_*` toolset — the CLI
is the human/script surface, and CLI board mutations are fenced inside a worker
(`kanban_path_is_fenced` → `delegate_task child contexts cannot mutate Kanban
tasks via the CLI`). Any SOUL step written as `hermes kanban …` is a bug: rewrite
it as the tool call, or drop it if no tool covers it.

## What a re-spawned worker inherits (and what it does not)

Every dispatch is a new session. The session id derives from
`(profile, actor, request_id)` and `request_id` embeds the run id, so a new run
never resumes the previous run's transcript; only a re-submitted claim of the
*same* run reuses the session.

Continuity comes from the board instead. `build_worker_context()` assembles
header + attachments + **prior attempts** (each run's outcome, summary,
metadata) + **parent results** (`## Parent task results`, verbatim) + role
history + the whole comment thread, all char-capped. Nothing a previous run
read, ran, or reasoned about survives unless it was written into one of those
fields — so cross-round quality is a function of handoff discipline, not of the
framework.

Therefore both SOULs must demand a structured handoff rather than prose: end
with `summary` plus `metadata` carrying `changed_files`, `verification` (the
commands actually run), `decisions`, and `residual_risk`. A round that only says
"done" forces the next worker to re-derive the state from git and the reviewer
to invent its own acceptance criteria.

## Explaining the flow: claims the code contradicts

Phrasing this architecture for a reader (a design note, a brief, an article)
invites the same slips. The code decides, not the metaphor:

- **Columns do not carry a profile.** A column in `kanban_workflow.py` has only
  `key / label / icon / drag_target`; the role is `tasks.assignee` on each card.
  The review lane spawns whoever the card's reviewer is, and the dashboard's
  profile grouping is display only.
- **Nothing is dispatched from `todo`.** The dispatcher claims `ready` and
  `review`; `todo` means an unfinished parent. `running` is written by the kernel
  on claim, and there is no `doing` column for a worker to move itself into.
- **`request_changes` returns to the implementer**, and a manual review→todo move
  also lands in `ready`, so "sent back to todo" describes neither.
- **A comment wakes nothing.** It changes no status; it is read on the next run
  (comment injection while running, the reviewer's first `kanban_show`, worker
  start from ready). A `done` card never reads it.
- **Open-card lookup is wider than "running/blocked/ready".** The query is
  `status NOT IN ('done','archived')`, so `review` and `triage` count too. And the
  card that opened the PR is titled with the **issue** number while a rework card
  carries the **PR** number, which is why `branch_name` is the second key.

Use these when writing prose about the flow: a sentence that names a verb the
board does not have reads fine and costs a rework round.

## Component responsibilities

### Webhook script

Listens on a public port, verifies HMAC, and maps GitHub events onto kanban
verbs. **Every human action needs its own mapping, and the mapping depends on
the card's current state** — that state check is the part that rots silently.

| GitHub event | Card state | Action |
|---|---|---|
| `issues.opened` / `labeled` / `assigned`, label = target, assignee = bot | none yet | `create --assignee cody --idempotency-key gh-issue-<n>` |
| `pull_request_review` submitted by the owner with `changes_requested` | an open PR card exists | `comment` on that card with the new review; no second card |
| `pull_request_review` submitted by the owner with `changes_requested` | no open card for that number | `create --assignee cody`, title `[#<pr>] Rework …`, body = trigger snapshot |
| owner review arrives while a card is `running`/`review` | wrong phase | skip and log: two workers on one branch corrupt each other |
| `pull_request.closed` (merged) | any | no card: remove the worktree for `head.ref`, delete the local branch, `fetch --prune`; `complete` any card still open for that PR |

Treat the bridge as the flow's only self-rotting part: it holds one entry per
human action, and a missing entry fails quietly (the GitHub side already got
its 200). Keep a single table like the one above in the flow's README and change
it there, not in scattered `if` branches.

**Card lookup: the number in the title.** A card is keyed by the number of the
GitHub object that created it — `[#85] <title>` for an issue card, `[#86]
<rework title>` for a PR card. Rework cards are PR cards, so the key never has
to cross between the issue and PR numbering spaces; an agent that needs the
originating issue reads `Closes #N` in the PR body itself.

```sql
SELECT id FROM tasks
 WHERE title LIKE '%[#86]%'
   AND status NOT IN ('done', 'archived')
 ORDER BY created_at DESC LIMIT 1;
```

`[` and `]` are literal in `LIKE` (`%` and `_` are the wildcards), so the
brackets are the whole disambiguation `#86` needs against `#860`: no escaping,
no regex, no dependence on a comment body. Keep the URL in the card body for
humans to click — it is not a lookup key.

Two invariants make that query unambiguous, and the bridge enforces both:

- **One open card per number.** Run the query before creating a rework card; if
  it hits, append the new feedback as a `comment` on that card instead of
  opening a second one. That also gives idempotency for free when the human
  submits twice in a row.
- **Let the right event carry the trigger.** Create the rework card from
  `pull_request_review` with `state=changes_requested` by the human login — not
  from every PR comment. Free-form comments include thanks and questions, and a
  comment posted while the first card is still in `review` would put a second
  worker on the  same branch. Guard: skip while any card is `running`/`review`.

**Phase gate: PR labels (whitelist).** The state guard above still leaves two
holes: the gap between `request_review` and the reviewer's actual spawn
(dispatcher tick + worker start), and cody's rework window — in neither is a
card `running`/`review`, so a human review would still open a second card.
Carry the phase on the PR instead, and act only on presence:

| Moment | Who | Action |
|---|---|---|
| cody opens the PR, before `request_review` | cody | `+ai-reviewing` (strip `ai-working`/`ai-reviewed`) |
| reed approves | reed | `-ai-reviewing +ai-reviewed`, add reviewer, read the label back |
| reed requests changes | reed | `-ai-reviewing`, no `ai-reviewed` |
| human submits `changes_requested` | webhook | create the rework card only when `ai-reviewed` is present |
| cody starts a rework card | cody | `-ai-reviewed +ai-working` |
| PR merged | webhook | strip the `ai-*` labels |

A missing label means ignore, so a forgotten label stalls the flow visibly
instead of putting two workers on one branch; a blacklist ("act unless
`in-review`") fails the other way and duplicates the work. Labels ride in every
PR payload (`pull_request.labels`, `issue.labels`), so the check costs no API
call. A crashed run leaves a stale label — read the card's state before
trusting it.

**Card body = trigger snapshot.** The board only has to say why this worker was
woken; it never has to hold the work. Use a fixed shape so the worker starts
oriented without guessing:

```
PR: https://github.com/<owner>/<repo>/pull/86
Branch: <head ref>

[trigger]
event / actor / state / at

[review body]
<verbatim>

[review comments]
<path:line — body, one per line>
```

Anything deeper, the SOUL tells the worker to fetch itself: `gh pr view`,
`gh pr diff`, `gh api …/pulls/<n>/reviews`, and `gh issue view` via the
`Closes #N` in the PR body. Do not grow the body into a second copy of the PR.

### Dispatcher

The dispatcher runs inside the Hermes gateway (`dispatch_in_gateway: true`,
tick every 60 s). It watches the Kanban board and spawns workers. Its complete
responsibility list (expressed as input event → action):

| Input event | Action |
|---|---|
| Card status `ready` + has assignee | Spawn `hermes -p <assignee> --kanban-task <id>` |
| Card status `review` + has assignee | Spawn `hermes -p <assignee> --kanban-task <id>` |
| Card status `ready` + no assignee | Skip (record as `skipped_unassigned`) |
| Card status `ready` + profile at `max_in_progress` cap | Skip (retry next tick) |
| Worker PID dead (crashed) | Reclaim to `ready` — do NOT count as failure |
| Worker exceeded `max_runtime_seconds` | Reclaim to `ready` — count as failure |
| Worker no heartbeat within `dispatch_stale_timeout` | Reclaim to `ready` — count as failure |
| Consecutive failures ≥ `failure_limit` (default 2) | Auto-block the task |
| Worker exit code = rate-limit / quota | Release to `ready`, 5 min cooldown — NOT a failure |
| Worker exit code = auth failure | Auto-block (retrying wastes tokens) |
| PR URL in recent comment (24 h window) | Skip spawn (worker is still running) |
| Board dispatch lock held by another process | Skip entire tick |

**The respawn guard reads a column, not the last run.** `check_respawn_guard` answers from five
checks in this order: `infrastructure_cooldown`, `rate_limit_cooldown`, `blocker_auth`, then — ready
lane only — `recent_success` and `active_pr`; the review lane returns only at the end of
`blocker_auth`. `blocker_auth` matches a quota/auth pattern in `tasks.last_failure_error`, and
**nothing clears that column when a later run succeeds.** So one rate-limited run during
implementation blocks the review spawn for good: the card sits `review`, assigned to the reviewer,
with zero runs of its own, and no amount of ticking changes that.

Read the column instead of re-running the pipeline — board DBs are per slug, and
`~/.hermes/kanban.db` is only the `default` board:

```bash
sqlite3 -readonly ~/.hermes/kanban/boards/<slug>/kanban.db \
  "SELECT status, assignee, last_failure_error FROM tasks WHERE id='<task>'"
```

Clear that one field and dispatch; the dry run flipping from `Guarded` to `Spawned: 1` is the
confirmation that the guard was the blocker, not the card:

```bash
sqlite3 ~/.hermes/kanban/boards/<slug>/kanban.db \
  "UPDATE tasks SET last_failure_error = NULL WHERE id='<task>'"
hermes kanban dispatch --dry-run   # then without --dry-run
```

`hermes kanban log <id>` is cumulative across runs, so superseded failure text stays in it: a
`grep -c quota` on that log is never evidence about the run that is running now.

**Key principle: the dispatcher is the coordinator.** Do not insert an
intermediate coordinator agent (like Holt) between the board and worker
spawns. The dispatcher already routes by assignee. An extra agent adds a
wasted LLM call with no additional routing intelligence.

### Worker profiles

Each worker profile has a `SOUL.md` defining its identity, workflow, and
discipline. Workers are spawned on demand by the dispatcher and exit after
completing their task. SOULs describe what to do in **tool calls**; any
`hermes kanban` line in a SOUL is wrong surface (see the verb/state matrix).

#### Cody (coder)

- Reads card via `kanban_show()`
- Writes code, runs tests, opens PR via `gh pr create`
- Posts the PR URL as a `kanban_comment()` for the human trail — not as a join
  key (the webhook keys on the title's number)
- Hands off with `kanban_request_review(summary=…, reviewer="reed")`
- Cleanup is not its work on the issue card: when the PR merges, the webhook
  removes the worktree and local branch itself. A *rework* card starts from the
  existing PR branch and follows the branch-start procedure below.

#### Branch start procedure (PR-sourced cards only)

The dispatcher creates the worktree before the worker runs, and it only reuses a
branch that exists **locally** — otherwise it silently makes a new branch of the
same name off `HEAD`. A worker that must continue an existing PR therefore has
to verify and align, in this order:

```bash
gh pr view <n> --json headRefName,headRefOid        # branch + remote sha
git worktree list --porcelain                      # is the branch checked out elsewhere?
#   → yes, at a path that is not my workspace: git worktree remove <path>  (no --force)
#   → removal refused (dirty worktree): kanban_block, do not destroy the work
git fetch origin <branch>
git rev-parse --verify refs/heads/<branch>         # absent → git checkout -b <branch> origin/<branch>
git rev-parse origin/<branch>                      # differ → git reset --hard origin/<branch>
```

Compare shas, not `git status` prose. `reset --hard` is safe here because the
worktree was just created with no local work; if it holds changes, stop and
block instead. Two worktrees can never hold the same branch, so a follow-up card
whose predecessor's worktree still exists cannot start until that worktree is
removed — surface it rather than forcing the removal.

Then read the PR's whole history before touching code, oldest first: `git log
origin/<branch> ^origin/master`, `gh pr diff`, `gh api …/pulls/<n>/reviews`,
`gh api …/pulls/<n>/comments`, `gh pr view --comments`. Treat **every**
`state=changes_requested` review as an open item, not just the newest: later
rounds sit next to code fixed earlier, and reading only the last comment
re-breaks what was already settled.

Cody's `SOUL.md` must include: repo path (`$HG_REPOS/jsmind-v2`), the
requirement to comment the PR URL after opening, and the cleanup procedure.

#### Reed (reviewer)

- Reads card via `kanban_show()`, finds PR URL from comments
- Runs `gh pr diff` to inspect changes; may use a throwaway worktree to run
  checks
- Ends in exactly one of two ways:
  - `kanban_request_changes(reason="…")` — defect list; routes back to the
    implementer, no block accounting
  - `kanban_complete(summary=…, metadata=…)` — no must-fix items left; the
    human verdict and merge stay on GitHub
- Adds the human as PR reviewer (`gh pr edit --add-reviewer hizzgdev`) as a
  GitHub-side action. It never approves (`gh pr review --approve`) and never
  merges.

There is **no "clear my assignee" step**: no `kanban_*` tool unassigns, and the
CLI refuses board writes from a worker. The reviewer's ending is what stops the
dispatcher re-spawning it — `complete` closes the card, `request_changes` hands
it back. A SOUL that tells the reviewer to unassign itself is unimplementable;
if the flow truly needs the card to sit and wait for a human without closing,
the honest state is `kanban_block(kind=needs_input)`, and the bridge must then
`unblock` it when the human answers.

#### Which model a worker runs on, and how to change it

A worker's model comes from the profile named in the card's `assignee`. Each profile has its own
complete `config.yaml` — nothing inherits from `default`, so changing one profile's model leaves the
others where they were.

| Question | Command |
|---|---|
| Which config does this profile read? | `hermes -p <profile> config path` |
| What model does it resolve to? | `hermes profile show <profile>` → `Model: <model> (<provider>)` |
| Change it for every future card | `hermes -p <profile> config set model.default <model>` |
| …when the provider changes too | also set `model.provider` and `model.base_url`; all three come from that file |
| Pin a single card | `hermes kanban set-model <task> <model> --provider <provider>` (`none` clears it) |

- **Read the current model, do not recall it.** The profiles drift independently, and quoting a
  remembered model name to the owner is a retraction waiting to happen: both `profile show` and
  `config get model.default` answer in one call.
- **`set-model` and `config set` both take effect at dispatch.** A worker is a separate process that
  loads its config when spawned, so a card already running keeps its model; `set-model`'s own help
  says "takes effect on the next dispatch".
- **`HERMES_PROFILE=cody hermes config path` prints the ROOT config** — the env var does not select a
  profile for config commands. The switch is the `-p` / `--profile` flag; the `cody` and `reed`
  wrappers in `~/.local/bin` are exactly `hermes -p <name>`. Verify a profile write with `-p`, never
  with the env var, or a change lands in `default` while looking done.
- **The role doc is not the assignee.** Which profile runs a card is the card's `assignee` field; the
  webhook's `assignee` in `config.json` only sets the default for new issue cards, and the board's
  history can show a different profile doing most of the work. Read the card, not the SOUL.
- **A quota wall looks like a stalled card, not an error.** The card sits `ready` and
  `dispatch --dry-run` prints `Guarded (rate_limit_cooldown)`; `runs <id>` shows `rate_limited` with
  exit 75 and `log <id>` carries the provider's own words (usually a reset date). Fix the profile,
  then expect the 300 s cooldown to hold the card anyway —
  `HERMES_KANBAN_RATE_LIMIT_COOLDOWN_SECONDS=0 hermes kanban dispatch` clears it for that one pass and
  persists nothing. `rate_limited` never counts against `failure_limit`, so a card behind a quota
  wall retries every five minutes forever instead of blocking: nothing to unblock, something to fix.

## A closed issue is not a merge

`gh issue view <n> --json state` answering `CLOSED` means the *card* closed. The worker's commit can
still live only on `jsmind-v2/t_<card>-<issue>-…`, never merged: the card ends on the PR being opened and
reviewed, and the merge is a separate human step. So "issue #N is closed, therefore the code is in
master" is a false step, and reading the feature's source on the checked-out branch will show the old
behaviour — which looks exactly like a partial implementation.

Two commands settle it before any claim about what the code does:

```bash
git log origin/master --oneline -1          # what the mainline actually has
git branch -a --contains <sha>              # where the worker's commit lives
```

A `dist/` in the tree built from that worker branch makes the disagreement sharper: `node dist/cli.js`
shows the new behaviour while `node src/cli/index.ts` shows the old one. That divergence is the tell
that the build artefact is ahead of the checkout — quote neither as the tree's behaviour, and use the
source route for measurements. Reporting a missing implementation that in fact sits on an unmerged
branch costs a retraction and muddles the next decision (merge first, or write the issue against the
old text).

## Design methodology

When designing or modifying this architecture, express every component's
responsibilities as **input event → action** pairs. If a proposed component has
no unique input event that triggers it, eliminate it — it's redundant.

**Anti-patterns to avoid:**
- Answering a design question with an option menu. Walk ONE concrete flow end
  to end — states, who acts, which verb, what the human sees — state the
  verdict, then attach the alternatives as one-line costs. Re-listing the
  designs each turn reads as muddled, and the owner will say so.
- Inserting a coordinator agent that the dispatcher already subsumes
- Using cron/polling when a GitHub webhook can deliver the event directly
- Having bots interact on GitHub (comments, labels, reviews) when Kanban is
  the designated bot-to-bot channel — except for PR reviews that need a human
  trail
- Modelling a card as "the PR and its whole future": one card per unit of work,
  follow-ups as `--parent` children
- Writing `hermes kanban …` into a SOUL, or a step no kanban verb can perform
  (clearing the worker's own assignee is the classic one)
- Assuming `assign` wakes a card: it only changes the assignee, never the status
- Bridging a human action with whichever verb is nearest to hand instead of the
  one that the card's current state accepts
- Growing a lookup into machinery — a refs table, a side SQLite file, a
  breadcrumb-comment protocol — when a title convention plus a "one open card
  per number" invariant answers the same query in one `LIKE`. That reads as
  over-design and the owner will reject it, twice.
