# Testing the shipped skill (the sim loop)

The fixtures in `skills/jsmind/tests/` are one round each. A page that passes a single round can still
fail across a session, because every round inherits the state the last one left: an id that moved, a
default tone that makes the next instruction invisible, a tree too deep for a count taken at default
depth. The loop measures that, and it has no pass mark — its output is a friction table, not a verdict.

## Where the harness lives

`team/automations/skills/jsmind-skill-sim/SKILL.md` — the internal skills shelf, beside `jsmind-review` and
`weka-deploy`, and named in the row that `team/automations/README.md` devotes to that shelf. Three
neighbours it was tried in and must not go back to:

- **Not under `skills/`.** `scripts/assemble-site.ts` copies the whole directory
  (`cpSync(skills → _site/skills, {recursive: true})`), so every file below `skills/`, subdirectories
  included, is published to the docs site. A harness there becomes public documentation.
- **Not under `__tests__/`.** That tree means "runs under `node --test`": the runner's glob is
  `__tests__/!(ui)/**/*.test.ts`, so a harness there is never collected, never executed, and only
  mislabels what the directory is for. `team/README.md` is the honest home — internal material that no npm
  package, Pages build or product README links to.
- **Not at `skills/jsmind/tests/loop/SKILL.md`.** Skill-spec conformance is about the **install** location,
  not the repository path: a skills root holds directories named after the skill, each with `SKILL.md`
  directly inside. Three levels down inside a shipped skill is not a skill — the tell is that installing it
  needs a rename — while `team/automations/skills/jsmind-skill-sim/` installs with one copy:

```
cp -r team/automations/skills/jsmind-skill-sim <harness>/skills/
```

CI does not watch `team/`, so the harness's own `version:` is prose there. That is correct: the harness
version tracks the harness, not the CLI. Only the shipped page's `version:` follows the CLI's line.

## Designing the rounds

- **Keep the scenario disjoint from the page's own transcripts and from `skills/jsmind/tests/*.fixture.json`**
  — different topic, different labels, different action order. A prompt that reuses the worked example
  measures copying: the example already demonstrates `--side`, an id taken from output, validate-then-export.
- **Keep the prompts under-specified the way users are.** Do not write the flag into the prompt; a round
  that names `--default-tone warning` is a spelling exercise.
- **One round per mechanism, and a second pass over one of them.** Cover a level question (document style
  vs one node), a re-locate after a change, a delete that must take its subtree, a batch add under two
  parents, and a read-only question. Then repeat one earlier mechanism three rounds later: repetition
  under a longer context is where a rule the page states once actually gets tested.
- **Every write command the page teaches needs a round that requires it, not a round that asks about it.**
  "Record how you split the sides" produces a note and tests nothing: no round ever demanded a branch on
  the other side, so a page that named the wrong command for a side change survived run after run and was
  caught only because one subject happened to read `--help` on an unrelated errand. Take the page's action
  table and ask of each row which round goes red if that row is wrong; rows with no answer are untested
  prose, however good the friction tables look. Phrase the requirement as the user's outcome (把火星和地球
  分在两侧对比), never as the flag — naming the flag turns the round into a spelling exercise.
- **Ask for relative outcomes, never a memorised value.** 让地球和火星的颜色不一样 tests the thing the
  page is for — two nodes ending up visibly distinct — while 把火星改成红色 tests whether the agent
  recalled which tone is red: a lucky guess and a page that states the palette score the same, and so do
  a wrong guess and a page that does not. The same applies to sides: 分别放到左右两侧, not `--side right`.
  Both colour rounds used to name a colour, which made the harness a recall quiz; a later round that
  repeats an earlier assertion (same command, same outcome) is not the second pass — the repeat has to
  carry a new ambiguity, an id that moved, or a longer context to read through.
- **Record the choice, not just the outcome.** For an ambiguous request, the data is which reading the
  agent took (and whether it asked), so the round note has to leave both readings legitimate.
- **A round's verification has to be able to fail.** Folding six leaf nodes moves no pixels — a leaf has no
  subtree to hide — so an export comparison after that round is identical whether the flag worked or not,
  and the report ends up calling it either "expected" or a renderer bug. Fold a branch that has children,
  or verify the `folded` flags in the file and say in the round note that the picture cannot change.

## Running it

- Fresh profile holding exactly two skills — the page under test and the harness. Workspace: the input
  map only. No repo, no issue text, no friction table from an earlier run: a subject that has read "the
  locator is undiscovered" goes looking for it and the run measures nothing.
- Strip the harness file's runner section before handing it over; it names the analysis.
- The CLI is on `PATH` and already working. This run measures use, not installation — a hand-packed
  `dist/` loses the executable bit and every round then reports the environment instead of the skill.
- **Record which revision the subject read** — the commit sha of `skills/jsmind/SKILL.md`, or `working
  tree`. Two runs of the same prompts are only comparable on the same revision: a run against the
  committed page and a run against uncommitted edits disagree about what is documented, and neither
  report is wrong. When a friction claims a fact the current file already carries, check the revision
  before disputing the report.
- **The report opens with three lines of provenance**: the page's `version:` and sha, `jsmind --version`,
  and the harness's own version. Without them a report reads as being about the page in front of you —
  that is how a run against a committed 3.0.0 got read as a verdict on an uncommitted 3.1.0, and every
  friction in it was answered by "that sentence exists now". Same table, different subject, no way to tell
  from the table alone.

## Judging the report

- **Replay every claimed friction as a command before believing it**, then classify missing / wrong /
  CLI-defect. Only the first two belong in the page.
- **A self-reported CLI defect is nearly always a measurement error.** Reproduce it twice, from a
  different file name and directory. The classic is a stale snapshot: `rN.json` copied before the round's
  last write, so exporting it yields the previous round's pixels and reads as "the renderer ignores the
  flag". Compare `md5sum map.json rN.json` before every export.
- **Only the row changing counts as a fix.** Re-test with a fresh profile and a fresh context, then diff
  the two friction tables: the target friction gone *and* no new kind introduced. The agent that wrote the
  proposals cannot verify them — it already knows where the traps are, so its pass is a false green.
- A round whose friction is `none` is data too: it is the part of the page the next edit must not break.
