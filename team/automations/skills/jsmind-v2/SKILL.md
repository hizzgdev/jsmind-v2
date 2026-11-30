---
name: jsmind-v2
description: "Use when developing jsMind V2 — PRs, CLI code, milestones."
version: 1.15.0
author: zzgbot
license: MIT
metadata:
  hermes:
    tags: [jsmind, development, cli, typescript]
---

# jsMind V2 Development

## When to Use

Any development work on the jsMind V2 TypeScript rewrite: reading/modifying CLI commands, creating PRs, or navigating the milestone/roadmap docs.

Repo: `~/repos/jsmind-v2` (remote `github_hermes:hizzgdev/jsmind-v2`, SSH).

## Check before you assert

This file is procedure, not an inventory. Anything about the repo's *current* shape is cheaper to read
than to recall, and a stale recall answers confidently and wrongly.

- **Refresh the clone at the start of every question, not once per session.** Merges land continuously
  while a session is open (a weka worker merges, then the owner merges), so a tree reset an hour ago is
  already behind: `git fetch -q origin master && git rev-list --count HEAD..origin/master`, then
  `git reset --hard -q origin/master` before reading any file to answer "what does the code do now".
  One commit behind is enough to report a landed fix as missing. The tree being *clean* is not the same
  as being *current*.
- **Facts age out — check them, don't quote them.** Which subcommands and flags exist
  (`jsmind --help`), what each subcommand accepts (`src/cli/options.ts`), what is in
  `skills/jsmind/` and `skills/jsmind/tests/`, whether a fixture run is wired
  (`grep -n tester team/automations/weka/github-webhook.py`).
- **An inherited enumeration is a claim, not a list.** When reusing or cleaning a doc's conventions —
  commit scopes, which file a PR has to update, section numbers — verify each item against the repo
  before keeping it: `git log -200 --format='%s' | grep -oE '^[a-z]+\([^)]+\)'`, and
  `git log --oneline -6 -- <doc>` to see who actually edits that doc. Two such lines survived several
  rewrites of `jsmind-review` while being false: a scope list naming four scopes no commit had used, and
  "CLI PRs do not update `v2-cli.md`" when the last four CLI PRs had. An enumeration reads like common
  sense, which is why nobody re-checks it.
- **Never answer "which files does this commit touch" from a truncated `git show --stat`.** Piping it
  through `head -N` cuts the list, and the missing lines read as absence: a diff whose first ten lines were
  `.github/`, tests, docs and `scripts/` looked like tooling-only work, while line eleven was a new
  `src/cli/*.ts` — and the commit was written off as not production on the strength of that window. Use
  `git show --name-only --format= <sha>` (whole list) and count `^src/` out of it; when the output needs
  browsing, page it, never truncate the command that produces the evidence.
- **`ls a b c || echo absent` reports absence while printing the file that exists.** `ls` exits
  non-zero when *any* argument is missing, so the `||` branch fires even though the listing above it
  named a real path — a one-line check that answered "no browser on this host" while
  `/usr/bin/chromium-browser` sat in the output one line up. When the question is "does any of these
  exist", loop and test each candidate (`for p in …; do [ -e "$p" ] && echo "$p"; done`, or from
  Hermes `search_files(target='files')` once per pattern) rather than letting a `||` fallback speak for a
  multi-argument listing.
- **What stays here**: coordinates, the flow invariants the owner decided, and the pitfalls that cost a
  session (the pre-push OOM, the webhook restart below). None of those are discoverable from a file.
- **This file is mine to maintain, not the owner's to commission.** A session that changes the repo's
  shape leaves the lines that describe it wrong, so correct them before finishing and say in one line
  what changed. Asking whether to update my own instructions is a round trip that buys nothing — the
  answer is always yes, and a stale line here is what makes the next session confident and wrong.

## Standing rules for a request in this repo

**The repo carries this now: `team/development/repo-conventions.md`.** Command naming and namespace
layering, what counts as an over-specific test, how a task splits into cards, what may be written into
public text, and how the merge gate actually works. Read it before changing anything here — it is the
text cody and reed are given, and it wins over anything this file remembers. Facts in it (which ruleset
exists, which jobs are required) are the kind that go stale, so they are queried there, not recalled here.

What stays here is the part that is about *me* rather than about the repo — behaviour nobody would put in
the project's own docs:

- **Verify third-party/CDN claims with a request before writing them down** (`curl -sI <url>`, plus the
  published package's file list). A snippet that 404s or points at v1 in a public issue costs more than
  the check does.

- **A cost or failure mode you cite in a design argument is a claim, not rhetoric.** Open the code and
  quote the line, or label it a hypothesis out loud. An invented mechanism persuades the room, survives
  into the recommendation, and collapses at the owner's first question — then the recommendation has to
  be withdrawn in public. The same bar applies to difficulty ("that is hard to implement"): check the
  size of the job before using it as an argument against an option.

- **A construction option names a state; only the method that applies it names an action.** A value
  decided once at construction and fixed for the instance's life is a mode — `viewportMode: 'native' |
  'viewport'` — not `takeOverViewport`, which reads as a one-off and leaves a reader unable to tell
  whether it fires again on the next `open()`. A boolean is weaker than the union: it hides what the
  other value is called, so `false` needs the docs while `'native'` does not. Keep the verb on the method
  that actually applies the takeover, and rename only the option. Put the option in the nested group
  that owns the concept (`view`), not the top-level object — `mind` / `view` / `layout` stay symmetric,
  and nothing then needs a scalar special case in the merge.
  **Before recommending a type move to make that work, check the import direction.** A type defined in
  `src/view/` cannot become an option declared in `src/common/` without turning `common → view` into a
  layering inversion, so move the definition down and let the view import it, rather than lifting the
  option up.
- **Repo settings are the owner's to write.** `zzgbot` has push but not admin, and GitHub answers
  **404** rather than 403 when a write needs admin — `PATCH /repos/…` (description) and
  `PUT /repos/…/topics` both fail that way while the payload is fine.  Produce the exact value plus
  the one command, hand it over, and don't spend a second call proving it.

- **A question is not a work order.** 你觉得如何 / 给不给 / 要不要 / 是不是 opens a design conversation:
  the deliverable is a judgement with its reasons and a recommendation, and the tree stays untouched until
  the owner says go. Implementing first is not "being efficient" here — it forced a revert mid-discussion
  ("你先不要改代码，我其实是想和你讨论一下"), and a revert is a round trip nobody wanted. If work was
  already in flight when the question arrived, undo it, verify the tree, and say in one line what state it
  is in before answering.

- **Never merge a PR, and never offer to.** The merge is the only human gate in this repo — a ruleset
  that merely requires checks is not a substitute for someone deciding the work ships. Do not run
  `gh pr merge`, do not ask whether you should, and when asked "is it ready to merge" answer the question
  with the state (`gh pr view <n> --json mergeable,mergeStateStatus` + the required checks) and stop there.
  The readiness report is the deliverable; the button is not mine.

- **The deliverable in this repo is an issue, not a diff.** Non-trivial change here means: work out what has to change, why, and what done looks like — then file it and stop. Before filing, follow the process in `team/development/skill-writing-issues.md` (eight steps: refresh repo → gather evidence → scope change → write seven-block body → self-check → `gh issue create`). The body format is defined in `team/development/skill-task-briefs.md`. Do not edit files directly when the deliverable is an issue — even when the content has already been discussed and agreed in conversation. Two creation paths, depending on whether the owner has already approved the work in this conversation:
  - **Owner pre-approved** (said "你来弄" or "开" about a specific, discussed piece of work):
    `gh issue create --label weka --assignee zzgbot` — goes straight to cody.
  - **New work, owner hasn't seen it yet**: `gh issue create --assignee hizzgdev` — no label,
    owner reviews, then adds weka label and changes assignee when ready.
  Writing the patch yourself skips the label, the review hop and the rework card, and costs the owner the
  chance to decide scope — even when the patch works and is faster to just do. Reading code to write the
  brief is part of the job; leaving a proof of concept in the tree is not. The one exception is the owner
  saying "你来弄" about that specific work.
  **Documentation is not a second exception.** When the knowledge being written down currently exists only
  in this skill, the worker cannot read the source — so the issue must carry the facts, the structure and
  the acceptance criteria in its body. That is still an issue. Doing the writing myself because "only I
  know the content" is how a session ends up with a PR nobody asked for.

- **Never transcribe a fact that lives in the tree — point at it.** Which steps the pre-push hook runs,
  which jobs a ruleset requires, what a config value is: copy them here and they silently rot, and a rotted
  copy is worse than nothing because it drives an action (`--no-verify` to dodge a hook that had already
  shrunk from 165 s to 19 s; "every red check can be merged over" while two rulesets were requiring four).
  Write the pointer plus the judgement that survives a change (`required binds to the job's name: string`,
  `an if:-skipped job still reports success`), and re-derive the number when you need it.

- **Extend the topical reference; do not open a second file on the same subject.** This skill accumulated
  32 reference files because each session that learned something wrote a new one — nine on the weka flow,
  six on authoring the shipped skill, three on the push gate. Wording differs enough that a text-similarity
  check calls them distinct, yet they answer one question. Before adding a file, `ls references/` and grep
  it for the subject; if one is close, put the lesson inside it. The mechanism behind the bloat is worth
  knowing: a similarity check does NOT catch this. Nine files on one flow scored 1–9 % against the repo's
  own document on that flow and against each other, so "they overlap" never shows up as a number — the
  duplicate is at the level of the question answered, not the words used. A SKILL.md over 100 k characters
  is also refused by the skill tooling, which is the same pressure arriving as a hard stop.

- **Moving knowledge out of this skill needs a proof, not a claim.** When a section should live in the repo
  instead, extract it, then compare the moved text against the new file and account for every gap: character
  n-grams at k≈16 give a coverage figure, and each missing span must reduce to something you did on purpose
  (heading level, a reference path that does not exist inside the repo, a rewritten header). Anything else is
  content you dropped. Extend the same proof to the other direction — a low similarity score is evidence the
  two files are NOT copies, so "it is already in the repo, delete mine" is the wrong move on that number.

## Project navigation

- `docs/development/milestones.md` — what to do, by beneficiary (Agent → User → Enrichment)
- `docs/development/roadmap.md` — how to do it, by technical layer (S1–S14)
- `docs/requirements/v2-cli.md` — CLI command spec
- `scripts/assemble-site.ts` — builds `_site` for GitHub Pages from a checkpointed source tree: the site root gets a 252-byte redirect stub to `docs/` plus `playground.html` and `jsmind.js`, and `docs/` is the VitePress site. The root `index.html` is **not** checked in and **not** generated from the README; do not reintroduce a hand-written or README-rendered landing page (an earlier README-to-HTML renderer was deleted for that reason).
- `skills/jsmind/{SKILL.md,INSTALL.md}` — the agent skill shipped to users. English is the
  only copy on purpose: there is no `SKILL.zh.md`, and `docs/*/guide/skill.md` says so out loud
  (the map's language follows the user's prompt, a translated copy would only drift). Do not
  create one, and do not go looking for a parity probe.
- `skills/jsmind/tests/` — fixtures plus `README.md` and `assert.mjs`; read that README before writing
  one. `skills/jsmind-test/` (the old standalone tester skill) is no longer in the tree — check with
  `git ls-tree origin/master skills/` before planning against either.
- `skills/jsmind/INSTALL.md` — the install checklist an agent follows. It carries both the GitHub and
  the Gitee raw addresses: `gitee.com/hizzgdev/jsmind-v2` is a public mirror for readers who cannot
  reach `raw.githubusercontent.com`, and it syncs periodically rather than on push, so a file fetched
  from it can lag. That is why "which version did I get" is answered by the skill's frontmatter
  `version`, not by the source.
- Test fixture: `__tests__/e2e/fixtures/valid-styled.json` (4 nodes: root side=center, jm-a1 side=right, jm-b1 side=right folded=true, jm-a2 side=left; jm-b1 has `folded: true`)
- CI fixture: `example/v2-features.json` (larger, ~18 nodes, used by render preview)
- `references/merged-pr-leftovers-audit.md` — the sweep for deferred work after a run of merges: what to
  grep for, what "deferred" looks like in a PR body here, and how to tell a real leftover from one a
  later PR already closed.

## Pushing, local gates, and this host

**The repo carries the rules now: `team/development/local-verification.md`.** What the pre-push hook runs
(two steps, ~19 s), the SHA-keyed status cache and how an interrupted run poisons it, why `--no-verify` is
no longer justified, the trailing-newline trap on new files, `AGENTS.md` needing an approval, branch and PR
shape, and the recovery paths for a branch that moved under you. Read it when a push fails for a reason the
code does not explain.

**Stage a new file before running `format-check` yourself.** The trailing-newline check walks *tracked*
files only, so a file the change just created passes a hand-run `format-check` while still untracked and
fails the pre-push hook one `git add` later — order is `git add` → `npm run format-check` → commit, or the
round trip is a rejected push. Facts there go stale (which steps the hook runs), so it points at
`scripts/git-hooks/pre-push` instead of restating it — do the same everywhere.

What stays here is this host, which the repo may not describe:

- **Memory is the constraint, and the swap half of that sentence has already changed once.** ~3.5 GB of
  RAM on two cores. Swap was on during the OOM analysis (4 GB, `vm.swappiness=10`, THP=`madvise`) and has
  since been switched off, which removes the cushion rather than the risk: read `free -m` before reasoning
  from either state, because the available figure swings by gigabytes with whatever else is running. With
  no swap an overshooting `build`+`test` pair is killed, not slowed. The caps below still decide whether a
  day is productive.
  Two unrelated sources have killed processes here, and `dmesg` tells them apart by the victim's name:
  **unbounded worker concurrency** (several cody/reed instances each holding a worktree, a build and a
  tsserver — three `node` processes at 555–579 MB anon-RSS, then `hermes` itself at 574 MB, which is how a
  session dies with no network problem to blame) and **the browser stack** (`chrome` is `browser_exec`;
  `chromium-browse` is this repo's own `test:ui` / `jsmind export`). The counting queries, the per-hour
  correlation with kill times and the log-recovery recipe are in `references/host-memory-and-oom.md`.
- **`npm run test:ui` is not dead on this host, and the assumption that it is gets stated out loud.**
  `npm test` excludes `__tests__/ui` and the pre-push hook runs only `format-check` + `type-check`, so it
  *looks* retired locally — but CI runs it (the `UI tests` job) and workers invoke it explicitly, dozens of
  launches a day, each one a real `/usr/bin/chromium-browser`. Before arguing a local browser run cannot
  happen, count it: the query is in `references/host-memory-and-oom.md`.
- **The caps that bound it** live in `~/.hermes/config.yaml` → `kanban:` (NOT the weka `config.json`) — read
  them there, these numbers are a snapshot. Shape: `max_in_progress_per_profile: 1` and
  `max_in_progress: 3` (host-wide, cross-board). Three profiles carry a SOUL (cody, reed, scout), so the real
  ceiling is one worker per profile and the host-wide number is an outer bound, not spare capacity — raising
  per-profile is what actually raises concurrency. Both are read once at gateway boot and cached in
  `_DispatcherSettings`, so a change needs a gateway restart, refused from inside the gateway process
  (SIGTERM would kill the caller) — hand the command over. Unset `max_in_progress` falls back to
  `MemTotal/512MB` clamped to [2, 8], which is why six workers once ran here.
- **Before raising a cap, read the headroom, not the queue.** ~800 MB available of 3.5 GB on two cores; one
  `build`+`test` budgets ~2 GB, and the OOM that killed `hermes` itself happened at four concurrent runs
  (measure the peak from `task_runs`, and the kill is in `dmesg -T`). On this box a raised cap converts a
  queue into crashed cards — slower, not faster. The throughput lever that costs no memory is the rework
  ratio: `changes_requested` against `completed` in `task_runs.outcome`.
- **A full suite needs a ceiling**: `systemd-run --user --scope -p MemoryMax=2G npm test`. Establish an OOM
  from evidence (`free -m; dmesg -T | grep -i 'killed process' | tail`), not from the last time one
  happened — and never retry a full run "to be sure", it just kills the session again.
- **A worktree that disappears takes the shell's working directory with it.** The `terminal` tool's
  shell restores its previous cwd on every call, so once a card finishes and its `.worktrees/t_<id>` is
  cleaned up, every later call dies with `cd: …/.worktrees/t_<id>: No such file or directory` and exit
  126 — even when the command itself begins with `cd ~/repos/jsmind-v2 &&`, because the wrapper's `cd`
  runs before yours. Pass `workdir=` on the call instead of prefixing `cd`; that sidesteps the restore
  and is the fix for every command in the rest of the session. Do not read the failure as a missing
  repo or a broken clone — the tree is fine, only the remembered cwd is gone.


## Two flows: hubie vs weka

jsMind-V2 has TWO independent agent flows, told apart by GitHub label and never sharing state. **Read the
operating notes before touching either** — they carry the running-state judgement, the label semantics and
the pits that each cost days. This section only says where that knowledge lives, and lists the mistakes
that are expensive enough to keep in front of me.

| Question | Read |
|---|---|
| How is weka built, deployed, restarted? | `team/automations/weka/README.md` — rebuild recipe |
| What does a weka card or flow label actually mean right now? | `team/automations/weka/operating-notes.md` |
| How is hubie wired, who coordinates? | `team/automations/hubie/agent-team-collaboration.md` |
| What still bites in hubie? | `team/automations/hubie/operating-notes.md` |
| The kanban architecture principles | `team/automations/weka/operating-notes.md` → 架构原则 |
| How to describe the flow in prose without inventing a column, a wake or a status | `references/kanban-architecture.md` → Explaining the flow: claims the code contradicts |
| Why a card is slow, or sat in the queue for half an hour | `references/kanban-workflow.md` → 诊断（measure `task_runs`, not `tasks`） |
| Which hook or board event fires on which transition, and how to watch the event log | `references/kanban-state-machine.md` → Hook events vs tool names |

Standing facts worth holding without opening a file (the reasoning is in the operating notes):

- **A card is a trigger; GitHub is the source of truth, and the board is the only gate.** The four process
  labels (`weka-queue` / `-working` / `-reviewing` / `-blocked`) are **derived from the board by
  `labels.py`**, and it is the only writer: no SOUL step and no handoff script touches a label, because two
  writers over one label race exactly at handoff (one writes the approval marker while the card is still
  `running`, the next hook re-derives `reviewing`, and the object ends up wearing both). There is no
  `weka-reviewed` any more — a result label that an event produces but no state can recompute is a second
  source of truth, so it was retired; the rework gate now asks the board (is the newest card keyed to this
  PR `done`?) and ignores closed PRs. A `done` card still resolves the PR its branch opened, so completion
  is where the last process labels come off; what survives a close is removed by the webhook's own strip,
  which matches the flow's prefix rather than an enumeration.
- **Triggers are the three lifecycle events, not every tool call.** `kanban_task_claimed` is raised by the
  gateway's dispatcher before any worker exists, so that registration lives in `~/.hermes/config.yaml`; each
  worker profile registers `post_tool_call` with `matcher: "^kanban_.*"` (matching is a `fullmatch`, so
  `^kanban_` catches nothing) plus `completed` / `blocked`. Every wake reads `task_events` past a per-board
  cursor, so a wake lost to the lock or to a gateway restart is replayed by the next one. A lifecycle
  payload carries the card in `extra.task_id`; a `post_tool_call` payload has `tool_input: {}` and names no
  card, which is why the cursor — not the tool arguments — is what resolves a card at handoff.
- **The webhook is the only card writer, but a worker can still create one.** Hermes deliberately lets a
  kanban worker call `kanban_create` (only `delegate_task` children are refused), so a follow-up card from a
  bot is framework-legal and outside this flow's shape: `labels.py` keys a card on a `^#<n>:` title, so a card
  titled `#273 follow-up: …` is invisible to it — and so is the PR that card goes on to open. Follow-up work
  is an issue (`--label weka --assignee zzgbot`) that the webhook cards; a SOUL sentence is not a guard, a
  `pre_tool_call` hook is (the only hook event that can block).
- **Editing `github-webhook.py` changes nothing until the user unit restarts**:
  `systemctl --user restart github-webhook`, logs via `journalctl --user -u github-webhook`. System-level
  `systemctl status` answers "unit not found", which is a dead end, not a missing service.
- **A SOUL is a copy in the profile, read at session start** — copy it on every deploy
  (`cp team/automations/weka/SOUL.cody.md ~/.hermes/profiles/cody/SOUL.md`), then compare with `md5sum`.
  A lagging copy looks exactly like a fix that did not work.
- **The deploy's "stop if not on master" has one routine exception, and one green line reads like a
  failure.** A clean tree sitting on a feature branch master already contains is not unpushed work — a
  squash merge leaves the branch tip behind while its tree equals master's — so switch, pull, and stop only
  for a dirty tree or an unfinished rebase. **Do not gate on `git rev-list --count <branch>..origin/master`:**
  master moving ahead makes that non-zero on a clean, fully-landed branch (measured: 2 commits, zero work
  lost), so it answers "master advanced", not "is work unpushed". Test content instead: the branch's own
  commit against master's squash of it — `git diff <parent> <tip>` vs `git diff <parent> <squash>` compared
  with `sha256sum` (equal = the work landed), plus `git rev-list --count origin/master..<branch>` for
  anything master really lacks. And in `hooks doctor`, the fence's `✓ produced valid JSON on synthetic payload (exit=2, …)` is
  the expected line: 2 is the block directive `deny_card_create.py` prints by design, not an error.
- **Filing a triggering issue is ONE call**: `gh issue create --label weka --assignee zzgbot` delivers three
  events that must collapse into exactly one card (`--idempotency-key gh-issue-<n>`). Two cards means the key
  broke; unassigned issues are how you stage a queue without waking anyone.
  **The card body is a snapshot of the issue taken at creation**, so re-read it before the assign event and
  rewrite whatever has gone stale — a deploy that already happened, a decision already made. A worker handed
  a stale brief redoes finished work, and on host-side steps it can overwrite state that is already correct;
  the rewrite costs one `gh issue edit` per stale section, the rework costs a card run.
- **A blocked card is silent until someone asks.** "Is cody working?" is answered by
  `hermes kanban --board jsmind-v2 list --json` filtered to `running|review|ready|blocked`, then `show <id>`;
  the reason sits on the line *after* the `blocked @<assignee>` event, so `grep -A3 "blocked *@"` rather than
  `tail -1`. Two causes cover most of them, and they need opposite fixes: an **owner decision** (the card is
  right to stop — record the decision in the issue body, quote the owner's comment, then `unblock`) and a
  **permission the worker does not have** (typically a force push; the fix is to remove the need or push it
  as a human, never to open the approval gate wide). Details and the force-push recipe:
  `references/weka-cards-and-comments.md`.
- **The flow's instructions accumulate in the live profile skill, not the repo.** `weka-deploy` overwrites
  `~/.hermes/profiles/<p>/skills/<name>/SKILL.md` from `team/automations/skills/<name>/SKILL.md`, and Hermes's
  curator only ever patches the live copy — so lessons learned at runtime live in exactly the file the next
  deploy deletes (one measured pair: 310 live lines against 117 in the repo). Before blaming the repo file
  for a bot's behaviour, `wc -l` both; fix the repo file and deploy, because editing the profile copy is
  undone by the next merge. A skill symlinked into the repo (`weka-deploy`, `jsmind-review`) cannot be
  patched with `skill_manage` at all — it answers "not found in active profile" — so its edits belong in the
  repo file and land by deploy, not by touching the host.

**Conflict rule: the repo file wins.** If this summary and an operating note disagree, the repo is current
and this paragraph is stale — fix this file, and never act on the stale copy.

## Project board

GitHub Projects v2 board at <https://github.com/users/hizzgdev/projects/2>.

Fields:

| Field | Options |
|---|---|
| Status | Backlog / Ready / In progress / In review / Done |
| Priority | P0 / P1 / P2 |
| Size | XS / S / M / L / XL |

API access requires `read:project` token scope (GraphQL `projectsV2`). The
board is currently empty — tasks are added as issues via `gh issue create`
then linked to the project.

## npm release

v1 stays `latest` (0.9.1); v2 ships on the `v2-preview` dist-tag and never takes `latest` for at least a
year. The three rules that break things when forgotten:

- v2 ships through **staged publishing**, never a local `npm publish`, and the release is two commands
  with a human in between: `npm run release:prepare -- <patch|minor>` bumps `package.json`, opens a PR and
  stops; run it with `--dry-run` first, because that pass prints the new version, the branch name and the
  generated notes together with the preflight it will enforce (on master, clean tree, synced with origin,
  CI green on HEAD, tag unused) — cheaper than discovering a refusal after the bump; after that PR merges, `npm run release:publish` tags the merged commit and creates the GitHub
  Release (it refuses when `package.json` disagrees with `origin/master`, so a tag cannot point at an
  unmerged commit). `.github/workflows/npm-publish.yml` fires on `release: published` and stages
  `npm stage publish --tag v2-preview` over OIDC. Staging is not installable; a maintainer approves with
  2FA (`npm stage approve`, needs npm >= 11.15 — hand the command over when the local npm is older). Until
  approval, `npm dist-tag ls jsmind` still shows the previous version for `v2-preview` and `latest:
  0.9.x`: that is success, not a failed publish. A bare publish from the v2 tree silently upgrades every
  v1 user. Do not hand-roll `npm version` + `git tag` + `gh release create`: the scripts carry the pack
  and version-ref assertions that a manual run skips.
- Versions are plain `2.0.x` — a prerelease suffix stops `^2` from resolving. Patch = bugfix only, so
  breaking changes ride the minor and `~2.0.x` is the pin to recommend.
- **Judging the bump is a diff against the tag, not a feeling.** `git log --oneline v<last>..origin/master`
  then classify: any `feat` rules out a patch, and so does any change that can make a working invocation
  fail (the commit type will not advertise that one — read the behaviour). Before calling a removed or
  renamed command breaking, check whether it ever shipped: `git ls-tree --name-only v<last>
  src/cli/commands/` and `git show v<last>:docs/requirements/v2-cli.md`. A command born and died inside the
  unreleased window is invisible to users, which is often the whole difference between a minor and a
  major. Answer with the window's own numbers (`--shortstat`, commit count) — the owner asks "is it enough
  for a small bump" and expects the count, the user-visible list, and the one behaviour change worth a
  release-note line. The minor's PR also owes `Since: 2.<minor>.0` on every new API and command
  (`team/development/versioning-conventions.md`); it records history and cannot be back-filled later. That
  marker pass has one trap: `docs/{zh,en}/reference/api/*.md` is generated from `dist/jsmind.d.ts`, so a
  marker there belongs in the field's JSDoc plus `scripts/docs/api-translations-zh.json` and the page is
  regenerated with `npm run docs:api` — a hand-edited output is reverted by the next run, and any page the
  regeneration rewrites without an input change means you edited the wrong file. Two commands, and
  `references/npm-release.md` has both recipes (→ Judging the bump, → The minor's `Since:` pass).
- Docs advertise the range `npm i jsmind@2`, never the tag: `npm i jsmind@<tag>` freezes the resolved
  version into package.json and does not follow the channel.

- **The release notes are a committed file, and `publish` reads it — it does not generate anything.**
  `releases/<version>.md` travels in the release commit: `prepare` writes the generated draft there, the
  author curates it in the PR diff, `publish` sends it to `gh release create --notes-file` verbatim. It
  refuses a missing file, an untracked one, or one headed `# jsMind <other version>`; `--notes-file` is the
  explicit override. The reason is that the notes are not a projection of `git log` — 35 commits became 7
  entries because entries are chosen by what a user of the shipped artifact can feel, the `### Breaking`
  sentences come from behaviour, and a subject naming a renamed command gets corrected. Test: delete the
  file and try to rebuild it; the generator returns the 33-entry log, never those 7. Regenerable is a cache
  (a `CHANGELOG.md` is one — do not commit it); this is the source and the release page is its copy. The
  undo recipe in `lib.mjs` carries two extra lines for the new path, and the sandbox test proves they
  remove it. One consequence to respect: never hand-edit the Release body afterwards — edit the file, or the
  repository and the page become two texts that do not know about each other.
- **A note earns its place only if a user of the shipped artifact can feel it.** Production is what
  `package.json` names: `files` (the three bundles, `dist/cli.js`, the map and `.d.ts`) plus `bin`, which
  points at `dist/cli.js` — so a CLI fix belongs and a `dependencies` bump never can, because
  `dependencies` is empty. Docs site, playground, tests, `scripts/`, `team/`, `skills/` and CI are out. Pick
  the entries with `git show --name-only` per commit. Do not use the commit type as the test, but do not
  suspect the type either: all 15 `feat(cli)`/`fix(cli)` commits in this repo do touch `src/`, and the one
  time a CLI fix looked like tooling it was a `git show --stat | head -10` window hiding line eleven. The
  truncated output lied, not the prefix. Then write the notes file by hand and publish with
  `--notes-file`: `references/npm-release.md` → What belongs in the notes.

Two facts that decide the README strategy: the registry keeps ONE readme per package (so every v2
publish rewrites the page v1 users land on — fix it in content, not publish order), and `engines` too
new is a silent breaker (npm only warns).

Decision record: `team/development/npm-release.md`. Tag naming and why every alternative failed, the
install-spec table, publish-script assertions, registry facts and the pre-release checklist live in
`references/npm-release.md` — read it before touching any of the above.

## Commit conventions

The type table is `team/development/commit-types.md` — read it there, do not restate it here. The one case
that file leaves implicit, and that catches every session: `skills/**` and `team/**` land as
`team(<scope>)`, because they are neither `docs` (which means `docs/{zh,en}/guide|reference`) nor
`feat`/`fix` (no `src/` file touches the shipped artifact). A mislabeled type becomes a false release-note
entry, since `notes.mjs` groups by the prefix.

**An issue title is the same artefact as a PR title: English `<type>(<scope>): <subject>`, body may be
Chinese.** `AGENTS.md` names only the PR title and the commit message, so the rule does not fire when the
thing being created is an issue — and every issue title in this repo is already English, which is what makes
a Chinese one read as a lapse rather than a choice. The language of the body never decides the title's
language. Fixed with `gh issue edit <n> --title "…"` in the same turn it is noticed; retitling is free, so
there is no reason to leave one behind while the body is still being written.

**A body reference outlives the branch.** Squash-merge folds each commit's body into master, so a
`Refs #<n>` typed while thinking about a different task stays in the permanent record and cross-links two
unrelated pieces of work. Amend it away before the push (`git commit --amend`), not with a follow-up
commit. The check is one line: `git log -1 --format=%B | grep -o '#[0-9]\+'` and confirm every hit names
a task this change is actually part of.
