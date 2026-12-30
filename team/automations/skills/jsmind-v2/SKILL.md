---
name: jsmind-v2
description: "Use when developing jsMind V2 — PRs, CLI code, milestones."
version: 1.16.0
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
  (`grep -n tester teams/weka/scripts/github-webhook.py` in ethos).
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
- **Files moved into the repo from outside it carry host details — scan before publishing.** Internal
  files accumulated under `~/.hermes/` may contain cloud API endpoints, exact hardware specs, log file
  paths, and server configuration. Before committing into a public repository, grep for host paths
  (`/home/`, `~/.hermes/`), cloud-specific URLs, and exact memory/swap numbers, and either generalize
  or remove them.
- **This file is mine to maintain, not the owner's to commission.** A session that changes the repo's
  shape leaves the lines that describe it wrong, so correct them before finishing and say in one line
  what changed. Asking whether to update my own instructions is a round trip that buys nothing — the
  answer is always yes, and a stale line here is what makes the next session confident and wrong. The
  repo file (`team/automations/skills/jsmind-v2/`) is the source of truth; the installed copy under
  `~/.hermes/skills/software-development/jsmind-v2/` is a deploy artifact that the `weka-deploy` skill in
  ethos (`teams/weka/skills/weka-deploy/SKILL.md`) overwrites from master. Edit the repo file and commit, then
  deploy — a patch to the installed copy is a draft that does not survive the next deploy.

## Standing rules for a request in this repo

**The repo carries this now: `team/conventions/repo-conventions.md`.** Command naming and namespace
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

- **The deliverable in this repo is an issue, not a diff.** Non-trivial change here means: work out
  what has to change, why, and what done looks like — then file it and stop. Before filing, follow
  the process in ethos's `teams/issue-writing.md` (eight steps + seven-block format rules + self-check)
  and the jsmind-v2 supplement in `team/operations/writing-issues.md`, then create:
  `gh issue create --title "..." --body-file /tmp/issue-body.md --assignee hizzgdev` — no `--label`.
  Do not edit files directly when the deliverable is an issue.
  The one exception is the owner saying "你来弄" about that specific work.

- **Never transcribe a fact that lives in the tree — point at it.** Which steps the pre-push hook runs,
  which jobs a ruleset requires, what a config value is: copy them here and they silently rot, and a rotted
  copy is worse than nothing because it drives an action (`--no-verify` to dodge a hook that had already
  shrunk from 165 s to 19 s; "every red check can be merged over" while two rulesets were requiring four).
  Write the pointer plus the judgement that survives a change (`required binds to the job's name: string`,
  `an if:-skipped job still reports success`), and re-derive the number when you need it.

- **Extend the topical reference; do not open a second file on the same subject.** This skill has repeatedly
  bloated in exactly this way — at its worst, nine reference files on the weka flow, six on authoring the
  shipped skill, three on the push gate — because every session that learned something wrote a new one. Wording
  differs enough that a text-similarity check calls them distinct, yet they answer one question: nine files on
  one flow scored 1–9 % against the repo's own document on that flow and against each other, so "they overlap"
  never shows up as a number — the duplicate is at the level of the question answered, not the words used. Before
  adding a file, `ls references/` and grep it for the subject; if one is close, put the lesson inside it. A SKILL.md
  over 100 k characters is also refused by the skill tooling, which is the same pressure arriving as a hard stop.
  The 2026-12 reorg deleted three already-redundant references — `weka-flow` (stale: described the retired
  `weka-reviewed` label), the skill's `npm-release` (duplicate of the repo doc), and `push-and-hook-mechanics`
  (merged into `push-and-ci`) — and pointed the skill at the canonical repo docs; the remaining weka/kanban
  references are slated for the same, per the "proof, not claim" rule below.

- **Moving knowledge out of this skill needs a proof, not a claim.** When a section should live in the repo
  instead, extract it, then compare the moved text against the new file and account for every gap: character
  n-grams at k≈16 give a coverage figure, and each missing span must reduce to something you did on purpose
  (heading level, a reference path that does not exist inside the repo, a rewritten header). Anything else is
  content you dropped. Extend the same proof to the other direction — a low similarity score is evidence the
  two files are NOT copies, so "it is already in the repo, delete mine" is the wrong move on that number.

## Project navigation

- `team/development/milestones.md` — what to do, by beneficiary (Agent → User → Enrichment)
- `team/development/roadmap.md` — how to do it, by technical layer (S1–S14)
- `docs/requirements/v2-cli.md` — CLI command spec
- `scripts/assemble-site.ts` — builds `_site` for GitHub Pages from a checkpointed source tree: the site root gets the front page, `playground.html`, `jsmind.umd.js`, `jsmind.interact.umd.js`, both icons (`favicon.svg`, `favicon.png`), `skills/`, `llms.txt` and `examples/` (recent tutorial thumbnails), and `docs/` is the VitePress site. The root `index.html` is **not** checked in and **not** generated from the README; do not reintroduce a hand-written or README-rendered landing page (an earlier README-to-HTML renderer was deleted for that reason).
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

## Host and CI

Pre-push hooks and CI gates: see `references/push-and-ci.md`.

## weka flow

The flow's mechanism, runtime semantics and diagnostics live in ethos, not here:
`teams/weka/workflow.md` (the flow itself) and `teams/weka/skills/weka-deploy/SKILL.md`
(how to build/rebuild and deploy it). The weka/kanban files under `references/` predate that
consolidation and are being folded into those, so read them as last-resort coordinates, not as the
current state — `weka-flow.md` was already deleted as a stale duplicate (it described the retired
`weka-reviewed` label).

## npm release

Staged publishing, version bump rules, release notes and dist-tags: `team/operations/npm-release.md`.

The site ships with the Release, not with master; the preview site follows master on its own host: `team/operations/site-release.md`.


The type table is `team/conventions/commit-types.md` — read it there, do not restate it here. The trap that
catches every session: `skills/**` and `team/**` are not `docs` (which means
`docs/{zh,en}/guide|reference`) nor `feat`/`fix` (no `src/` file touches the shipped artifact) — check the
table for the type. A mislabeled type becomes a false release-note entry, since `notes.mjs` groups by the
prefix.

**An issue title is the same artefact as a PR title: English `<type>(<scope>): <subject>`, with no CJK characters — not even a Chinese term quoted for contrast — and the body follows the input language.** The single source for that language rule is `team/conventions/branch-and-pr.md`, and its title rule names only the PR title and the commit message, so the rule does not fire when the
thing being created is an issue — and every issue title in this repo is already English, which is what makes
a Chinese one read as a lapse rather than a choice. The language of the body never decides the title's
language, and a term under discussion belongs in the body: the title says in English what the disagreement
is. Fixed with `gh issue edit <n> --title "…"` in the same turn it is noticed; retitling is free, so
there is no reason to leave one behind while the body is still being written. The full rule and its
self-check live in ethos's `teams/issue-writing.md`「标题语言」, with the jsmind-v2 title notes in
`team/operations/writing-issues.md`.

**A body reference outlives the branch.** Squash-merge folds each commit's body into master, so a
`Refs #<n>` typed while thinking about a different task stays in the permanent record and cross-links two
unrelated pieces of work. Amend it away before the push (`git commit --amend`), not with a follow-up
commit. The check is one line: `git log -1 --format=%B | grep -o '#[0-9]\+'` and confirm every hit names
a task this change is actually part of.
