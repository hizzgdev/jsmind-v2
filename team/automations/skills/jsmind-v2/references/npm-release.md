# Dual-line npm release (v1 stays `latest`, v2 rides a dist-tag)

Design for shipping jsMind v2 to seed users without touching v1. Dropping a
dist-tag can be reversed; renaming a package cannot — that is the asymmetry the
whole plan rests on.

## Check the current state before proposing anything

```bash
curl -s https://registry.npmjs.org/jsmind -o "$TMPDIR/m.json"   # versions, dist-tags, main, files
curl -s https://api.npmjs.org/downloads/point/last-week/jsmind
npm view jsmind dist-tags
```

Read `$TMPDIR/m.json` with Python (`json.load(..., strict=False)` — the payload
carries control characters and plain `json.loads` fails). Pull out: version
count and latest version + date, v1's `main`, whether it has a `bin`, the
download numbers. Do not quote figures from memory; they decide whether a rename
is even arguable.

## Naming the channel tag

Tag names share the version namespace, so npm rejects anything semver parses as
a range, throwing `Tag name must not be a valid SemVer range: <tag>` from
`lib/commands/publish.js`. That covers `v1`, `v2`, `2`, `1.x`, and bare years
(`2027` parses as a major version). Check any candidate against npm's own
semver before proposing it:

```bash
node -e "const s=require(require.resolve('semver',{paths:['/usr/lib/node_modules/npm']}));console.log(s.validRange('v2'))"
```

Pick the name for what the line **is**, not for its position in a queue or for
a date:

| Kind | Example | Why it fails |
|---|---|---|
| stage | `next`, `preview`, `beta` | expires the day `latest` moves; old docs then point somewhere else |
| schedule | `2027` | illegal, and a false promise the moment the flip slips |
| position | `gen2` | legal and durable, but still counts rather than describes |
| identity | `rewrite`, `successor` | survives to the end of the line; says why two lines exist |

**Decided: `v2-preview`.** The deciding constraint is the npm package page's tags
list, which prints the tag with no room for a gloss, so a stranger has to parse
it instantly. That kills every codename, pinyin or letter code alike, and also
kills stage names that can be misread as position (`next` = "the next v1").
`v2-preview` carries version + stage in one token and opens a `v2-*` namespace
(`v2-stable`, `v2-beta`) for later channels. It is legal: a hyphenated major is
not a version, so semver does not read it as a range.

v1 needs no tag of its own — v1 **is** `latest`, and a bare `npm publish` from
the v1 tree keeps it there. Codenames (芯, 有来有去 …) stay in release notes,
where there is room to explain them.

The tag is publish routing, not the user-facing instruction. Docs advertise
`npm i jsmind@2`: a range keeps its meaning forever, while a channel name
eventually points at the following major.

## The rules

- `latest` stays on the newest 0.9.x for at least a year. v2 never takes it.
- v1 maintenance: plain `npm publish` (latest follows the newest 0.9.x — right).
- v2: staged publishing only — a published GitHub Release triggers the workflow, a maintainer approves.
  Never `npm publish` from the v2 tree: a bare publish silently upgrades every v1 user, and the Trusted
  Publisher is authorised for staging only. The exact run is under "Ship a patch release" below.
- Version shape: plain `2.0.x`, no prerelease suffix. A `-beta.N` version stops
  `^2` ranges from resolving, so every user would have to type the tag forever.
- Patch = bugfix only; breaking changes go in the minor. This is what makes
  `~2.0.x` a safe pin during the preview year. Say so in the README.
- **On the preview line a break is a fact, not a promise.** For 2.x the owner's standing rule is
  that nothing promised compatibility yet, so a removed or replaced flag or command gets no major bump and
  no `### Breaking` section: it is one entry in `## What changed` saying what used to happen and what to
  type instead. The decision order under "Judging the bump" still decides patch vs minor — do not spend a
  release arguing the break, and do not build a section the owner declined.

## How users install

| Spec | Resolves to |
|---|---|
| `npm i jsmind` | `latest` → v1 |
| `npm i jsmind@<channel>` | head of the v2 line, frozen into package.json as `^2.x.y` |
| `"jsmind": "<channel>"` in package.json | re-resolved on every install — truly follows the channel |
| `npm i jsmind@2.0.3` | that exact version, forever |
| `npm i jsmind@~2.0.3` | highest 2.0.x — the safe stable pin |
| `npm i jsmind@^2.0.3` | highest 2.x — picks up minor breaking changes |

Measured on a package with a real channel tag: `npm i pkg@<channel>` records
`"pkg": "^<resolved version>"`, never the tag word. So "installed with the tag
once" is not "follows the channel" — state that in the README rather than
letting seed users discover it.

Also verified: `*` and an empty spec resolve to `latest`, not to the highest
version (`npm-pick-manifest` with `latest=0.9.1` and a `2.0.0` present returns
0.9.1). A sloppy range is therefore not an accidental upgrade path.

## Registry facts that decide the README strategy

- **One readme per package.** Per-version documents carry no `readme` field, and
  `npm view pkg@4.0.0 readme` and `npm view pkg@5.0.0 readme` return identical
  text even when those releases documented different things. The npm page
  refreshes on publish, so **every** v2 publish rewrites the README v1 users
  land on. Fix it in content, not by ordering releases: open each README with a
  line naming which line it describes and pointing at the other.
- **Everything else is per-version.** `repository`, `bugs`, `homepage`, `main`,
  `exports` come from the version object, so a 2.x version page shows v2's own
  repo even while `latest` is v1.
- **Per-version READMEs are still reachable** off the tarball, which is the only
  reliable way to show line-specific docs:
  `https://unpkg.com/jsmind@2.0.1/README.md` (or the jsDelivr equivalent).
- Because `latest` never moves, unpinned `<script src="unpkg.com/jsmind/...">`
  URLs keep serving v1 for the whole preview period. Do not "fix" that by
  pointing `latest` at v2 early.

## Ship a release (2.x) — the run that works

The trigger is a published GitHub Release, not a local publish command, and the bump is driven by two
scripts: `npm run release:prepare` and `npm run release:publish`. Do not hand-roll `npm version` +
`git tag` + `gh release create` — the scripts carry the version-ref, pack and "equals origin/master"
assertions that a manual run silently skips.

1. `npm run release:prepare -- <patch|minor>` — bumps `package.json` (and the lock's version fields),
   commits `chore(release): <x.y.z>`, pushes `chore/release-<x.y.z>`, opens the PR and **stops there**. For a
   minor, that PR is also where `Since: 2.<minor>.0` markers are added (see
   `team/development/versioning-conventions.md`); a stray three-part version number anywhere outside a
   `Since:` marker fails `version-check` in CI. The body it writes (path printed at the end, under `tmp/`)
   groups commits by type — Features / Fixes / Docs / Other — while the notes convention below groups by
   surface, so treat the generated body as a draft and regroup when the release is user-facing.
2. Let CI verify the PR and merge it.
3. `npm run release:publish` on master — tags the merged commit and creates the GitHub Release. It refuses
   when `package.json`'s version and `origin/master` disagree, so "tag points at an unmerged commit" is
   structurally impossible here.

   **When it refuses with `releases/<ver>.md exists but is not committed`, verify the file before believing
   the sentence.** The check that produces it (`isTracked()` in `scripts/release/publish.mjs`) calls
   `git(['ls-files','--error-unmatch',path], { stdio: ['ignore','ignore','ignore'] })`, while `git()` in
   `scripts/release/lib.mjs` ends in `.trim()` — with stdout ignored the call returns `null`, `.trim()`
   throws, and the catch reports "not committed" for a file that is tracked. Confirm with
   `git ls-files --error-unmatch releases/<ver>.md` plus `git cat-file -e HEAD:releases/<ver>.md`, and if
   both agree the file is there, publish through the override the script already documents:
   `npm run release:publish -- --notes-file releases/<ver>.md`. Do not fix the script on the way out the
   door — file a card for it. The bypass is the supported path and leaves the tree untouched.
4. The workflow applies its own guards (release is a stable 2.x tag matching `package.json`, `latest` is
   still 0.9.x, CI passes) and stages over OIDC. Success reads `npm notice 📦 jsmind@<x.y.z>` in the run
   log.
5. Staging is invisible until a maintainer approves with 2FA: `npm stage approve` (npm >= 11.15; below
   that the flag does not exist, so hand the command to the owner). Do not upgrade npm globally mid-release
   to get it — `npx npm@latest stage approve <stage-id>` runs from an older npm. The stage id is printed by
   the workflow's `Stage publish` step: `+ jsmind@<ver> (staged with id <uuid>)`. Only after approval does
   `npm dist-tag ls jsmind` show the new version on `v2-preview`; before approval `v2-preview` still names
   the previous version and `npm view jsmind@<ver>` 404s — that pair is the correct staging state, and
   reporting it as a failed publish is the mistake, not the state.

## Handing a release to a weka worker

A release is the one brief where the copy *is* the deliverable, so it is filed last, not first: the card
snapshots the issue body at creation and nothing later reaches the running worker.

- **Write the final text in the issue.** The exact `## What changed` block, verbatim, plus a `file:line`
  inventory for any docs edit. A worker handed "regroup the notes" rewrites prose you then have to review
  twice; a worker handed the paragraph reproduces it and the reviewer diffs intent.
- **State the boundary, because a worker's default is to finish the flow.** No merge, no `git tag`, no
  `gh release create`, no `npm publish`, no `npm stage approve` (the last needs 2FA the worker does not
  have), and `latest` stays on 0.9.x. Also forbid hand-rolling `npm version` + `git tag`.
- **A prohibition is not a criterion.** "Do not add a `### Breaking` section" in the body reads as advice a
  worker may improve on, and it will — the instinct is to deliver the more complete artefact. Only an
  acceptance row that can fail holds the line: "the committed `releases/<ver>.md` contains no `### Breaking`
  heading". Decide which prohibitions actually matter and buy an acceptance row for each; the rest are
  comments, and you find out they were ignored after the work is merged.
- **File it as one call** — `gh issue create --label weka --assignee zzgbot --body-file <path>` — then
  confirm exactly one card (`hermes kanban --board jsmind-v2 list | grep -c '#<n>:'`). Write the body to a
  file rather than inlining it: notes contain backticks, and backticks in `--body` are command substitution.
- **Acceptance criteria that can fail**: preflight green on `release:prepare --dry-run`, `version-check`
  and `format-check` exit 0, `pack:check` passes, per-file `Since:` counts equal the expected numbers, the
  committed `releases/<ver>.md` matches the issue text byte for byte, and `package.json` + lock carry only
  the version change.

## The minor's `Since:` pass

`release:prepare` bumps the version and opens the PR; the markers are the work that PR still owes, and
`team/development/versioning-conventions.md` is the rule they follow. Shape: a table gains a version
column where old rows read `—` and the new ones read `Since: 2.1.0` (backfilling `2.0.0` onto old rows is
noise); in prose the marker follows the name it labels. An unmarked entry silently claims "2.0 had it",
which is why this is not optional polish.

Where a marker goes depends on whether the page is written or generated:

| Page | How |
|---|---|
| `docs/requirements/v2-cli.md`, `docs/requirements/v2-data-format.md` | hand-written — add the column or marker directly |
| `docs/{zh,en}/guide/cli.md`, `docs/{zh,en}/reference/image-export.md` | hand-written — same |
| `docs/{zh,en}/reference/api/*.md` | **generated — do not edit** |

The API reference pages come from `dist/jsmind.d.ts` via TypeDoc (`scripts/docs/generate-api-docs.ts`,
whose header says the output is not hand-editable). English descriptions are the JSDoc preserved in the
typings; Chinese ones come from `scripts/docs/api-translations-zh.json`. So an API marker rides in two
inputs — the JSDoc on the field or interface, and its `summary` in the translations file — and the pages
are regenerated:

```bash
npm run docs:api                       # builds the library, then regenerates both locales
git status --porcelain                 # only pages whose inputs changed may appear
```

The generator has no `Since` concept and needs none: `Since: 2.1.0` in the JSDoc lands in the rendered
description verbatim. If the regeneration rewrites a page you did not mean to change, revert that page
and find the input that made it differ — never hand-patch the generated output, it comes back.

Verify before pushing, and read the exit codes rather than the tail:

```bash
npm run version-check > /tmp/vc.log 2>&1; echo $?        # 0 — three-part numbers only inside Since:
git add <paths> && npm run format-check > /tmp/fc.log 2>&1; echo $?
```

**A missing marker is invisible; a count is not.** `version-check` only fails on a three-part number outside
a `Since:` marker — it cannot notice an entry that never got one. So enumerate the additions by surface
(every new flag, output field and command in the window), then read each one's marker in
`docs/requirements/*.md` and `docs/{zh,en}/guide/*.md`. The recurring gap is the *last* commit of the
window, whose docs were written before the marker pass started. Take a per-file baseline so the pass has a
check that can fail:

```bash
grep -c 'Since: 2\.<minor>\.0' docs/requirements/v2-cli.md docs/zh/guide/cli.md docs/en/guide/cli.md
```

Handing that pass to a worker: put the `file:line` rows, those baseline counts and the expected counts in
the issue, and require the real `grep -c` output back — "markers added" is otherwise a claim no test backs.
State the mutation check too (delete one marker and the numbers must disagree), because a count that was
never run gets reported as passing.

The generated release-notes body says nothing about markers, so append a section to the PR naming which
item got which marker and where. A reader of the release PR should not have to diff the docs to learn what
changed for them.

## How the release notes are generated

One data source, no changelog file, no GitHub auto-generated notes, no PR-body scraping:
`git log --oneline --no-merges <latestTag>..HEAD`. Four steps in `scripts/release/notes.mjs`:

1. drop subjects matching `^chore\(release\):` — a **prefix** match, so a real change that happened to use
   that prefix is dropped too (check the window's diffs for anything notable that vanished);
2. group by prefix — Features `^feat(\(|!|:)`, Fixes, Docs, Chores, everything else `Other`; empty groups
   are omitted;
3. one bullet per commit, subject **verbatim** minus the sha — the file argues that rewriting the subject
   is how notes start disagreeing with `git log`;
4. wrap in a fixed template: `# jsMind <ver>`, an intro picked by patch/minor/major, Install
   (`npm i jsmind@2` + "`npm i jsmind` still installs v1"), `## What changed`, Links incl. the compare
   URL, and the Node floor from `engines.node`.

So the grouping is by **commit type**, not by user-visible surface. Regrouping into CLI / Playground / Docs
a section at a time is hand work on top of the generator, not something the script does.

Two consumers, one artefact, and the artefact is a file in the tree:

| Moment | What it does |
|---|---|
| `release:prepare` | writes the generated draft to `releases/<version>.md` and adds it to the release commit; the PR body only points at it |
| the author | curates that file in the PR diff — deletes, adds the Breaking block, corrects renamed commands |
| `release:publish` | reads `releases/<version>.md` and sends it to `gh release create --notes-file` verbatim; refuses when it is absent, untracked, or headed for another version |

`--notes-file <path>` overrides for a re-run or a hand-fix; it is the exception, not the mechanism.

Why not regenerate at publish time (the previous design): the two generation moments produced two documents,
so the reviewed text and the shipped text could differ — and in 2.1.0 they did. Why not a `CHANGELOG.md`:
the test is "delete it and rebuild it". The generator rebuilds the 33-entry log; it cannot rebuild the 7
curated entries, because selection, the Breaking prose and the renamed-command correction exist nowhere in
git. Regenerable means cache; this means source.

Consequences worth keeping:

- **The generator has no `!` / BREAKING concept.** A `feat!:` subject lands in Features unmarked, while the
  minor's fixed intro says "carries breaking changes, so read the list below" — a promise the list does not
  keep. On the 2.x preview line the owner declined that block: state the replacement inside the entry that
  carries the subject (`context --focus` is gone, replaced by `--highlight` …) and leave the intro as
  generated — the entry is what makes the intro's promise true. Reserve a `### Breaking` section for a line
  that has actually promised compatibility.
- **The generator drops any subject matching `^chore\(release\):`** — a prefix match, so a real change that
  used that prefix vanishes (one did). Check the window for anything notable that disappeared.
- **Never hand-edit the Release body after it is created.** Change the file instead. Editing the page makes
  the repository and the page disagree with nothing to detect it.

## What belongs in the notes: only what reaches the artifact

The owner's rule, stated while settling a minor's notes: **write in what a user of the shipped artifact can
feel; leave out everything else.** Production is exactly what `package.json` names —

```
files: dist/jsmind.js, dist/jsmind.cjs, dist/jsmind.umd.js, dist/cli.js (+ .map, + d.ts)
bin:   jsmind -> ./dist/cli.js
dependencies: (empty)
```

so the CLI counts (a `fix(cli)` is release content) and `dependencies` being empty means **no dependency
change can ever be**, dev or otherwise. Not release content: the docs site, the playground, tests,
`scripts/`, `team/`, `skills/`, CI. A window of 35 commits that produced four notes lines is normal.

**Select by changed paths, never by commit type — but the type is not the liar; truncated output is.** Every
`feat(cli)`/`fix(cli)` commit in this repo does touch `src/` (15 of 15). The one that looked like tooling was
read through `git show --stat | head -10`, which cut the list before a new `src/cli/*.ts` line. A
`refactor(cli)` can still rename a command users type, so the diff decides content and the type only decides
the group. Build the candidate list from git:

```bash
git log --format='%h %s' --no-merges v<last>..origin/master        # every commit in the window
for sha in <shas>; do printf '%s ' "$sha"; git show --name-only --format= "$sha" | grep -c '^src/'; done
```

- **Never answer "does this commit touch X" from a truncated `git show --stat`.** Piping it through
  `head -N` cuts the file list mid-way and the missing lines read as absence — that is how a production
  fix gets filed as tooling and dropped from a release. `--name-only` prints the whole list; count or grep
  it, and if the output needs browsing, page it rather than truncating the command.
- **A commit that touches `src/` is production even when most of its diff is docs and tests.** Mixed PRs
  are the normal shape here; the type names the production change and the accompanying docs belong to it.
- **Regrouping beats verbatim when the reader would act on it.** Keep subjects verbatim, but: move a
  breaking subject out of Features into an entry that writes the sentence the subject omits
  (what used to happen, what happens now, what to type instead); drop the Features bullet you moved so the
  change is not listed twice; and where a subject names a command that a later commit renamed, append the
  parenthetical (`(#131, renamed to `mind set-style` in #141)`) or the reader types a command that does not
  exist. That is one deliberate deviation, not a licence to rewrite subjects.
- **Dependencies, if kept at all, get one footnote** (`Dev-only dependency bumps in this window: …`), never
  a section, and only when the owner asks for the record — by the rule above they are out.
- **The file is what ships; the window does not rewrite it.** A squash-merge collapses the branch's own
  commits and dependency PRs may land after `prepare`, but `publish` sends the merged file unchanged. If a
  newly merged item belongs in the notes, edit the file in the release PR (or pass `--notes-file`); the
  Release page never drifts from the file on its own.

Settle the content **before** publishing, in the pull request, where the diff is the review. To draft the
exact generator output in a scratch copy without touching the tracked file:

```bash
node --input-type=module -e "
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { parseLog, renderNotes } from './scripts/release/notes.mjs';
const entries = parseLog(execSync('git log --oneline --no-merges v<last>..origin/master', {encoding:'utf8'}));
writeFileSync('tmp/release-notes-<ver>.md', renderNotes({
  version: '<ver>', kind: 'minor', previousTag: 'v<last>', entries,
  repositoryUrl: 'https://github.com/<owner>/<repo>', nodeRange: '>=22.12.0',
}));
console.log('entries', entries.length);
"
```

Curate it, then copy it to `releases/<ver>.md` and commit it with the bump — that is what `publish` reads.
Passing `--notes-file tmp/...` to `publish` also works, but it bypasses the review-in-the-diff the file
exists for.

Before any of this, `git fetch origin master` and re-read state: `prepare` and `publish` can be hours apart,
someone else may have merged the release PR and the dependency PRs in between, and `publish` tags the master
it finds — never the one you remember.

2FA with `auth-and-writes` on the account is the second layer: publishing then needs an explicit OTP that
a stray script cannot supply.

## Bad releases

Registry data is immutable. Unpublish is allowed within 72 hours when nothing
depends on the package; after that it needs <300 weekly downloads and a single
maintainer. `jsmind` has thousands of weekly downloads, so unpublish is never an
option — the only tool is deprecation, which keeps the version installable with
a warning on install and on the package page:

```bash
npm deprecate jsmind@2.0.3 "Broken release, use 2.0.4"
```

Budget for this: a year of iteration will ship at least one bad version.

## Judging the bump (patch vs minor)

"Is it enough for a small bump?" is answered from the tag, not from memory:

```bash
git fetch -q --tags origin
git tag --list | tail -3                       # what the last release actually was
git log --oneline v<last>..origin/master       # every commit in the window
git log v<last>..origin/master --format='%s' | sed -E 's/\(.*//' | awk '{print $1}' | sort | uniq -c
git diff --shortstat v<last>..origin/master    # size, for the sentence after the verdict
```

Decision order:

1. **Any `feat` → not a patch.** A feature in a patch is the definition of a minor here, however small and
   additive it looks.
2. **Anything that can make a working invocation fail → not a patch.** Judge behaviour, not the commit
   type: `add-child --side` on a non-root parent was accepted by an earlier release and is exit 2 now, and
   no `feat:`/`fix:` label advertises that.

   A claim about what an invocation does now is worth exactly the command that was run to get it, and it
   is not inducible from the option table. Deleting a *string* option removes the value's home as well: the
   flag becomes unknown **and** its argument falls back to `positionals`, so `context x.json --focus X`
   answers `Unexpected arguments: X` and exits 2 — it does not "quietly fall back to the unfiltered tree".
   Run the invocation (`node --experimental-strip-types src/cli/index.ts …`, then `echo $?`) before writing
   the sentence, and re-run any behaviour claim a worker wrote rather than adopting it: the release page is
   the one artefact nobody can edit afterwards.
3. **Ask whether each removed or renamed command ever shipped.** `git ls-tree --name-only v<last>
   src/cli/commands/` plus `git show v<last>:docs/requirements/v2-cli.md | grep -n '^###'`, against the
   same at `origin/master`. Something born and died inside the unreleased window (added in one PR,
   renamed in another, neither tagged) is invisible to users and is therefore not breaking — that reading
   is what keeps a busy window at a minor instead of a major.
4. **Only an all-fix window is a patch**, and then confirm there really is no new API, command or format
   field before writing `2.0.x`.

Deliver: the window (commit count, files, `--shortstat`), the additions grouped by surface (CLI / API /
playground / distribution), the one behaviour change that can fail a caller if there is one, the verdict
with the rule it rests on, and what the release PR still owes (`Since:` markers). Two follow-ups people
ask next: whether `metadata.jsmind.cli` in the shipped skill still covers the new minor, and the
release-notes line that warns about the behaviour change.

## Pre-release checklist

- `npm run pack:check` (wraps `npm pack --dry-run`) — confirm the tarball is exactly the built `dist/`
  files plus LICENSE, both READMEs and package.json.
- `engines` — verify whether the library actually needs Node 22; npm only warns,
  so a too-new `engines` installs fine and then fails at runtime.
- README — remove "not published to npm yet", add the preview status line and
  the `npm i jsmind@2` entry point; make the v1 README point forward at v2 in
  the same release, since whichever publishes last owns the page.
- First publish is a free rehearsal: nothing on v1 moves while 2.x has no
  versions, so the tag pipeline, OTP and assertions can be exercised on a
  throwaway version and deprecated afterwards.

## The skill does not ride in the package (decided)

`files` lists only `dist/`, and the owner rejected adding `skills/` to it: the skill may grow `scripts/`
or assets, which do not belong in a library tarball, so `npm i jsmind@2` must never be offered as a way to
obtain the skill. Distribution is the docs site — `assembleRootSite` copies `skills/` into `_site`, which
makes `hizzgdev.github.io/jsmind-v2/skills/jsmind/SKILL.md` a plain HTTPS fetch — with the Gitee mirror as
a fallback channel that lags on a schedule.

Two numbers in the skill's frontmatter do different jobs: `version` is the skill's own semver (bumped on
any wording edit), `metadata.jsmind.cli` is the CLI range it is written against (`">=2.0.1 <3"`, asserted
against `package.json` in CI). Do not pin them equal — skill wording and releases move on different
clocks, so equality either blocks an urgent copy fix behind a release or leaves CI red between them.

`jsmind --version` exists and prints the bare `package.json` version, which is what lets a user answer
"which CLI am I actually running".

## Reaching users who cannot fetch GitHub

Probe before writing any URL into docs — one request each, from a mainland host:

| Channel | Result |
|---|---|
| `raw.githubusercontent.com/<repo>/<ref>/<file>` | TLS reset in ~0.25 s: blocked, not slow |
| `cdn.jsdelivr.net/gh/<repo>@master/<file>` and `@<sha>` | 301 to `raw.githubusercontent.com`, so it does not help from here |
| `ghproxy.net/https://raw.githubusercontent.com/...` | 200, byte-for-byte with the repo file |
| `gitee.com/<owner>/<v2 repo>` | no such mirror; the v1 repo does exist there |
| `gitcode.com/gh_mirrors/...` | 200, but a v1 file — a false positive if you only check the status code |
| `registry.npmmirror.com/jsmind/<ver>/files/<path>` | 200 for any file inside the tarball |

So the durable answer is the package, not a mirror list: the npm tarball plus npmmirror's per-file
endpoint serves the skill in-country with zero maintenance once `skills/` ships. Keep at most one
proxied raw URL as a documented fallback, labelled third-party and unpromised — a mirror list is
maintenance debt that decays into wrong documentation, and a whole-repo tarball through a proxy is the
wrong shape anyway (large and slow; two markdown files come back instantly).

Checking a mirror means checking the bytes, not the status code: compare the size against the repo file,
because a mirror of an older project by the same name answers 200 with content that will validate fine
and teach the reader the wrong API.
