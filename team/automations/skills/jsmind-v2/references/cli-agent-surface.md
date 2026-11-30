# jsMind CLI — agent-facing surface (verified)

Facts about `dist/cli.js` checked by running it or by reading the switch it dispatches
to; a claim that migrated from one to the other says which. Use this before changing
the CLI, the shipped agent skill (`skills/jsmind/SKILL.md`), or any advice that tells an
agent how to read the CLI. This file goes stale faster than the rest of the skill: when
a fix lands, correct the sentence in place instead of appending a note underneath.

**`SKILL.md` is already past `skill_manage`'s 100 KB ceiling, so a patch to it is refused outright.**
Until the umbrella is slimmed, new rules land here (or in another reference); this file is where
the next editor of the CLI surface looks anyway.

## Exit codes

| code | means | agent's next move |
| --- | --- | --- |
| 0 | ok | continue |
| 1 | data invalid (`validate` failures, bad JSON on disk) | fix the file/path named in the message |
| 2 | usage error (missing required option, illegal enum value, extra positionals) | fix the command line |
| 3 | IO / runtime (file missing, parent dir missing, crash) | stop and report |

Do not collapse 1 and 2. A skill that says only "exit code is not 0: stop" sends an
agent that mistyped a flag into repairing valid data.

An unknown **optional** flag is not exit 2: it prints `Unknown option` on stderr and the
command still runs, and only the global `--strict` turns it into exit 2. A
misspelled *required* flag fails with "Missing required option" and exit 2 either way.

## Help is dispatched per level

`jsmind --help` prints the index, `<group> --help` prints that group's block, and
`node set-style --help` prints the field table: `focusedHelp()` walks a written-out
ladder rather than a registry, and `__tests__/cli/help.test.ts` pins it so it cannot
collapse back to the index. The index itself is not a summary — it is a concatenation
(header, options, exit codes, then the per-command blocks pasted on), which is why it
runs to a couple of hundred lines and why one command can be missing from it entirely. Two consequences that still hold:

- A new subcommand needs its own help block, not just a `switch` case — the ladder is
  hand-written and does not pick the new command up on its own.
- `--help` stops at the group: `mind add-child --help` prints the same page as `mind --help`, because
  the ladder resolves the group word and no deeper. A page that promises `jsmind <command> --help`
  prints "that command's own block" is false for every subcommand of a group, and it is a live trap:
  it sends a reader looking for a page that cannot be reached.
- Illegal values are discoverable only by failing: `--tone nope` replies
  `--tone must be one of default, primary, success, warning, danger, info, accent`.
  The command list in `skills/jsmind/SKILL.md` is deliberately partial (most-likely-to-be
  -forgotten only, in agent priority order); do not read it as a complete flag map, and do
  not fatten it into one — `--help` is where to read it, with one exception: the
  concatenated `HELP` never interpolates `exportHelp`, so export's options are behind
  `jsmind export --help` and nowhere else.

## Changing the help text

Measure the thing the user complained about before opining on it, and run the CLI **from
source**, never from `dist/cli.js`:

```
node --experimental-strip-types --no-warnings src/cli/index.ts | wc -lc
```

`dist/` is a build artefact that can lag the tree: a count read from it describes the last
build, and quoting that count to the owner costs a retraction a turn later. It can also be *ahead* of
`master`: a worker builds in its own worktree, so a `dist/` copied from one shows behaviour the
checked-out source does not have yet — two commands disagreeing about the same file is the tell, and the
answer is always the source route. Building to find
out is the OOM path; `help.test.ts` spawns exactly that command, so the source route is the
supported one. Do not import `src/cli/index.ts` into a probe to read `HELP` — the module calls
`main()` at import time, so your probe prints the whole page into its own output and the
numbers arrive buried; spawn the source CLI and read stdout. If a probe has to import it anyway, set
`process.argv` to a stub before the import so `main()` sees no arguments, and write the composed page to a
file and diff or measure *that* file — reading a stdout range is how a `sed -n '/^jsmind v2/,$p'` window ends
up reporting the module's own print instead of the page you built. A *candidate* page is still cheap
to compose offline: the per-command blocks are exported from `src/cli/commands/*.ts` with no
import side effect, so import those, join them in the intended order and write the result to a
file. Keep that scratch file **outside** the repo — eslint lints untracked files, so a stray
`.ts` in the tree fails the pre-push hook while CI stays green. `diff -u before after` over two
such files is also the fastest way to show a rewrite. Three facts about the page that
any proposal has to respect:

- **Its length is a budget the shipped skill spends on purpose.** `skills/jsmind/SKILL.md`
  tells an agent that `jsmind --help` prints every subcommand in one place, so one call
  replaces five. Trimming that page buys tokens and costs round trips. When the request
  is "this is too much", shrink the entry point that asked nothing instead: a bare
  `jsmind` answering with the header alone, always at exit 0 — that is git's split
  (`git` prints a usage summary, `git --help` opens the manual), and a non-zero exit for
  "you typed nothing" reads as failure to an agent checking `$?`. Leave `help` and `--help` on the
  full page so the skill's sentence stays true. A mechanism paragraph — why an unknown flag still
  runs, what `--strict` is for — is manual material and belongs on the full page, not in the header
  a bare `jsmind` prints; that is the paragraph to cut when the header itself still reads long.
- **Do not defend "everything in one page" as fact — check it.** The concatenation omits
  a command block, so the completeness claim is an argument to verify, and the gap is
  itself the strongest evidence that index-plus-per-command-block is the real model.
- **A concatenation needs a test that asserts the union.** Every top-level command's block has
  to be a substring of the assembled page, and that test has to be able to fail: remove one
  interpolation and it goes red. The omitted block survived with nothing red anywhere, which
  is what makes this the fix and any prose about it a symptom. Insert a new block in the
  index's own command order so the page and the command table cannot disagree.

The help prose is a three-copy surface: the blocks, `docs/en/guide/cli.md` and
`docs/zh/guide/cli.md`, compared row-for-row by `help.test.ts`. A flag string edited in
one lands in the other two in the same commit. Both guides also name `jsmind --help` as
the one-shot reminder, so changing an entry point changes what those pages promise —
grep the docs and `skills/jsmind/` for the surface before proposing a change to it.

Wording that promises completeness is a claim about the page's contents, so it is testable:
"every subcommand in one place" and "the complete reference" both oblige the concatenation to
carry every block they imply — including the two `set-style` field tables, which are separate
pages and are not reached through their group block (`node`'s table is already duplicated
inside `nodeHelp`; `mind`'s is only pointed at). Either include them or word the promise as
one page per command.

### Two readers, one page each

Settled with the owner: bare `jsmind` prints the index (header, options, exit codes) and nothing more. It
is for a person who typed nothing, not for an agent, so it carries no per-command block and no mechanism
paragraph. `help` / `--help` prints the complete page, because that one call is where an agent learns the
whole surface. Two consequences follow:

- **Completeness is a requirement on the full page, not a nicety.** `export`'s block was absent from it and
  nothing anywhere went red; a page advertised as complete with a command missing is the worst of both.
- **The index's `-h, --help  Show this help` line becomes `Show the complete reference`.** Once the two
  pages differ, "this help" names a page that is no longer the one being printed.

### The header lists options; the manual explains them

The index's `Options:` block is a glance list — one line per flag, enough to pick one. It is not an
explanation, and the five flags whose behaviour is not obvious (`--json`, `--dry-run`, `--output`,
`--backup`, `--strict`) need a sentence each. That section is **manual-only**: it sits after the index's
`Exit codes` and before the first command block, which means it is concatenated *after* the index
constant, never inside it — the bare page keeps its own line count. Leave `--version` and `-h` to
their one-liners; expanding those for symmetry is the same fault as copying a field table into a page
that did not need it.

`--strict` earns its place because the default it overrides is invisible: an option the command does
not take is reported on stderr and then ignored, so the run continues, stdout stays parseable, and a
caller reading only stdout cannot see the warning. Word the row as that pair — refuse with exit 2, or
warn on stderr and continue — and drop the two sentences the old paragraph wrapped around it: "a
misspelt flag no longer looks like a successful run" is the history of the fix, not the current
behaviour, and "pass `--strict` when that blind spot matters" is advice the mechanism already implies.

- **`create` takes the global flags and ignores two of them.** `create --json` still prints
  `created <path>`, and `create --output /x.json` still writes the positional path — both names are
  in `GLOBAL_OPTIONS`, so `checkOptions` never warns. Word the `--output` row as "`create` takes its
  path as an argument" instead of implying it is honoured; the alternative is a page promising a
  result the command will not print. `--dry-run` and `--backup` do work for `create`: dry-run prints
  the whole document that would be written.
- **`--json` prints an object, not prose**: the node or edge the command touched (`{"id": "jm-3f2a"}`;
  a style write carries the new fields, `remove-node` carries the removed id), while `context`,
  `validate`, `export` and `mind find` print their own shapes.
- **Measure the bare page to its own last line, not to "just before the first command block".**
  Once a manual-only section sits between `Exit codes` and `jsmind create <file>`, that anchor
  reports index-plus-section — 43 lines where the index is 32. Count up to the end of `Exit codes`.

### Field tables: one constant, inlined by the group block

`nodeHelp` embeds `STYLE_FIELDS_HELP`, the same constant `setStyleHelp` interpolates, so `jsmind node --help`
and `jsmind node set-style --help` print one table from one source — the comment in `node.ts` says "One copy"
outright. `mind` does not work that way: its group block carries one usage line plus a pointer paragraph, and
the table exists only on `jsmind mind set-style --help`. Copy node's shape:

- Each group block inlines its own field table, from a constant that lives beside the field definitions.
  `MIND_FIELDS_HELP` belongs in `style.ts` — `mind.ts` already imports from there, so the direction is
  settled and there is no cycle to resolve.
- The standalone `<group> set-style --help` page keeps its title, scope sentences and validation note, and
  interpolates that same constant. It is a page, not a second copy.
- **Do not write a pointer sentence where the table could sit.** A pointer is code that says "the table is
  elsewhere"; once the table is also on the page, the sentence either repeats a sentence from the block it
  points at or states an arrangement that is false in the assembled page — the "the same way node set-style
  keeps one" clause inverted which group inlines its table. Delete the pointer rather than reword it; a
  "the two are identical, see the other one" rewrite is worse, because the tables are not identical (one
  field against twelve) and only the tone names actually coincide.
- Inlining is also the smaller manual: it drops a block heading and a separator, so the arrangement that
  kills the duplication is the shorter one too. Measure both instead of assuming the fuller page is bigger.

### State what exists, never what is missing

A help page names what the command does. A field with no writer, a flag that never shipped, a roadmap
sentence ("each joins this table when it gets one") spends the reader's attention on a gap and hands them
words they had no reason to hold. Delete it: the reader never knew those sections existed, so nothing needs
explaining. This is not a length argument — the sentence can be true and still wrong for its page.

The instance to remember: the mind block's inlined table carried "The other sections of `mind.style` (tones /
background / node / line / expander) have no writer yet ... Each joins this table as a dotted flag when it
gets one". It arrived by transplanting `mindSetStyleHelp` wholesale into the group block without re-reading
each sentence for that page's reader. The fact itself already lives in `docs/requirements/v2-cli.md`
(「目前只有 `--default-tone` 有写入器」), which is where gap and roadmap notes belong.

Second tell in the same paragraph: "any combination, applied in one write" is node-table phrasing. With one
flag there is no combination to make, so it describes a scenario that cannot occur — drop it rather than
carry it for symmetry with the twelve-field table.

### Auditing a page for what the reader does not need

Read the assembled page block by block and ask of each paragraph: does this hand the reader a word or an
object they did not already hold? Six kinds, with the owner's verdict on each — the split matters, because
blanket-deleting every explanation would have cut two paragraphs the owner wanted kept:

- **Why the commands are grouped** ("id, parent and children are readonly on the model … the group name says
  which object owns the field"). Cut. The page already tells the reader which group writes structure and
  which writes attributes, twice.
- **A cross-cutting behaviour restated in two blocks** ("every mutating subcommand validates the result and
  rolls back"). It appeared in `mind` and in `node` with two different wordings, which reads as two
  different scopes. State it once in the header, in the reader's terms: "Every write is validated first; a
  failed mutation leaves the file unchanged" — worded so it also survives `create`, which validates but has
  nothing to roll back.
- **What is *not* checked** ("Colours are not checked beyond being strings …"). Cut, and substitute the
  positive form with examples the reader can copy: "Colours accept any CSS colour: `#f97316`,
  `rgb(249 115 22)`, `orange`." The owner asked for the examples by name; an example carries more than any
  sentence about absence.
- **The model's storage rule** ("a style block records only what differs from the theme … no `unset`
  sentinel") — **kept**. The flags say `--clear` and `--reset`; only this paragraph answers what an absent
  key means. Rationale about the model is noise, an answer to "then how do I remove it" is not.
- **One rule stated in two blocks** (`--side` in `mind` and in `node`, five lines each, different wording) —
  **kept**. Each block is also a standalone page, where the rule has to appear; the repetition is what
  assembling the page costs, not an authoring mistake. Compressing both is open to discussion; deleting
  either is not.
- **Explanatory parentheticals inside an option paragraph** ("(not truncated, not just the levels `--depth`
  prints)", "rather than a guess"). Cut the aside, keep the behaviour: "a miss prints (no match)" stays,
  the design intent around it does not.

The tell underneath most of these: a sentence may explain the product (keep) or explain the implementation
and its history (cut). "Names the flag you typed rather than a JSON path", "the model clamps it", "this list
cannot fall behind" are the implementation talking, whoever they were written for.


## Proposing a change to this surface

The owner asking "too much?" / 你觉得呢 is commissioning a judgement, not a patch: the tree
stays clean until they say go. That holds for the wider question too — "anything else worth
changing?" / 还有没有值得修改的地方 is commissioning a *list*, and the answer is the list, not the
edit. A fresh friction report handed over with "看看还有什么值得改的" is that same question, not a
licence: the report measures the page, the list is your answer, and the edits wait for a yes.
Editing, committing and opening a PR in that turn is the failure this rule exists to prevent:
however obviously right the fix looks, the owner is left reviewing a fait accompli instead of a
proposal, has to say so, and the PR then has to be kept or closed on top of that. When the list is
already written, end the turn with it and one line naming what you would change where, then wait.
The reply has to be readable in one pass — the position first,
then each option as its own block carrying what changes / where / what it costs, and no
session-local identifiers as the anchor terms (a constant name, a test file, a measured line
count); name the page, the command or the block the owner already holds. A reply that opens
with the reasoning and defines its options halfway down gets "I cannot tell what you mean"
and the discussion restarts. Sizes come from source, per above: a figure that has to be
retracted undercuts the recommendation it was carrying.

Drive it one decision per turn. A reply that settles the whole path at once draws 咱们一步步来, so end each
turn with one choice for the owner plus the exact text or figure that choice turns on: the block as it would
print, or the measured before/after — never a summary of it. When the owner proposes a wording, check the
premise of the wording before the wording: "point at the other table and say the two are identical" is a
non-starter when the tables differ, and agreeing to fix the phrasing would have shipped a false sentence.

Do not propose a test that pins the two pages equal to each other. The owner refused "bare output equals the
opening of `--help`" as over-constraint, in the same class as the other structural assertions this repo
discards; the invariant behind it is fine to hold without a deepEqual.

"Before/after" means both versions printed in full, one after the other. A `diff -u` plus a description is
not that comparison — the owner diffs it themselves, and handing over a diff makes them reconstruct the
version they wanted to look at. Same for a candidate block: print it as it would ship, never as a summary.

### Ending the discussion: the issue is the deliverable

When the owner says not to implement, the work product is an issue in this repo: `--label weka` **and
`--assignee zzgbot`**. The label alone starts nothing — the webhook gates card creation on the bot login
being in `issue.assignees` — so that pair is what turns the body into a card without the owner touching
GitHub. Assign the bot, never the human owner; leave it unassigned only when the owner asks for that. Write it
for a worker that has none of the conversation:

- Background in two paragraphs: the current behaviour, and why it fails in both directions.
- A table of the entry points and what each must print, exit codes included.
- One numbered item per text change: file path, the current text, the replacement, verbatim. Prose is the
  deliverable here, so exact sentences are the requirement.
- The tests to add, each with the edit that has to make it go red.
- A **do not** list naming the paragraphs and behaviours the owner chose to keep — a worker who never saw the
  discussion will otherwise "improve" precisely those.
- Verification commands, with behaviour as the acceptance criterion and any line count labelled a sanity
  figure. A page advertised as complete is verified by the blocks it carries, not by its length.

Do not paste the whole target page. It invites re-creating an artefact instead of editing the handful of
spans that change, and the untouched text already lives in the exported block constants.

## Enum values

`--tone`: `default`, `primary`, `success`, `warning`, `danger`, `info`, `accent`
(source of truth `JmTone` in `src/model/data/style.ts`). Never restate this in the
CLI; interpolate `Object.values(JmTone)` into help and iterate it in tests.

The names do not say their colours, and a user asks in colours — 改成红色, "make it green". The
stock palette's fills: `default` white, `primary` #428bca blue, `success` #5cb85c green,
`warning` #f0ad4e orange, `danger` #d9534f red, `info` #5dc0de light blue, `accent` #9b59b6
purple. Anything that writes that mapping down owes the word *stock*: `mergeTonePalettes`
lets a theme move every one of them, so the table is true of the default theme only.
A near-miss worth knowing: `warning` renders orange, so "改成黄色" has no tone and needs
`--background`.

## Output shapes

`context <file>` — one line per node, id first, then indented text, then a
`{side=… folded tone=…}` block. `side` appears only for the root and its direct
children; labels are truncated with `…` past ~50 chars (`--full-text` disables it).

`context --json` — `{nodes, style?}`. Every node carries `id`, `parentId` (`null` on the
root), `level`, `text`, plus `side` for the root and its direct children, `folded` and
`style` when set; with `--highlight` a `highlighted` block comes first, mapping each
requested label to its node object or `null`. Read `emit()` in
`src/cli/commands/context.ts` for the exact envelope before parsing it.

`--ids-only` prints one id per line and is **mutually exclusive with text-mode
`--highlight`** (exit 2, "drop one of them, or add `--json`"); `--json --ids-only
--highlight` keeps the highlighted block but still returns every node. Pick the form by
what the reader needs, and know the price — on an 18-node map, measured:

| form | bytes | for |
| --- | --- | --- |
| `context` | 611 | seeing the tree |
| `context --highlight "<label>"` | 659 | **getting one id** — 48 bytes over the tree |
| `context --json` | 2305 | parsing structure |
| `context --json --highlight` | 2348 | parsing + one id |
| `context --ids-only` | 209 | feeding ids to a loop |

Locating a label is the text form, not `--json`: `--highlight` prints
`"<label>" -> "root"/…/<id>` above a `fullmap:` block, so the id costs two lines and the
tree comes along. Advising `--json` for a lookup spends 3.5× the tokens to answer a
question the text form already answered.

`create` prints `created <path>` and nothing else — no id. The root it makes carries the literal id
`root`, so the first `add-child --parent-id root` costs no lookup; a page that leaves that implicit
sends an agent to `context` for an id it could have typed.

`--version` prints the bare version string and nothing else — the cheap way to prove
which CLI an install produced. Writing document-level style is `mind set-style`, not a
nested `mind style set`.

`mind find <file> --node-id <id>` — pretty-printed JSON of one node.

`validate` failures — `CODE path` followed by one sentence each, exit 1:

```
bad.json: 4 problem(s)
  E_FORMAT  format
    Expected format "jsmind_v2", got "jsmind".
```

`export` prints `<path>: <w>x<h> (<size> KB)` and works headless — no browser
configuration needed on this host.

## Silent traps

- `add-child --side left` is legal only when the parent is the root; on any deeper parent
  it is exit 2 and the message names the root-level ancestor to move instead. `node
  set-side` below the root's children is exit 2 for the same reason — the field is stored
  but only read on the first level. `add-node` no longer exists: it was folded into
  `add-child`, which also takes `--position` and `--folded`.
- `mind move` takes no `--side`. Passing one is an unknown option: warned on stderr, dropped,
  exit 0 — so "move this branch to the other side" routed through `move` changes the file not at
  all and looks successful. Side is written by `node set-side`, one write, first level only.
  Any page that names `move` as the way to change a side is teaching a flag that does not exist.
- `--position` indexes the parent's children in document order with both sides interleaved, not
  within one side. On a root with A(left) B(left) C(right) D(right), `--position 1` puts the new
  child between A and B and it lands on the right, because a new root child defaults there.
- `create` does not create parent directories: `ENOENT`, exit 3. A skill that tells
  an agent to invent temp paths must also say the directory has to exist.
- `create` on an existing file refuses with exit 2 ("already exists. Use --force");
  `--force` overwrites, so it is never an edit path.
- `create` accepts `--json` and `--output` and honours neither (both are global, so nothing warns).
  See *The header lists options; the manual explains them* for how the help has to word it.
- `export` ignores `--output` too, and nothing catches that one: `--strict` refuses only names that
  are *not* global, and `--output` is global, so the miss is silent at every verbosity and no file is
  created at the named path. The image path is the second positional. `mind` and `node` are the
  opposite case — they read the positional and write to `--output`, leaving the source file untouched,
  which is the one place the flag does what its name says. **That asymmetry is the defect, not the
  wording**: the owner's reading is that `output` has no business in `GLOBAL_OPTIONS` — `validate`,
  `context` and `export` have no write target, and `create` already takes its path as the positional,
  so only `mind`/`node` should accept it. The remedy is to drop it from `GLOBAL_OPTIONS` and list it
  in the mutating groups' own tables; every other command then treats it as an unknown option (warn on
  stderr, exit 2 under `--strict`) instead of swallowing it. That is a `src/cli/options.ts` change and
  needs its own issue — do not "fix" the doc sentence and call it done.
- `--depth` defaults to 2 and applies to every form, `--json` included: on a four-level map
  `context --json` reports what is above level 3 and stops, with no error. A node count read from the
  default form is silently short — pass `--depth <n>` whenever the answer spans the whole tree.
- `export` renders `folded` nodes collapsed, so two exports differing only in fold flags produce
  different images. Identical bytes are a claim about the file you exported, not about the renderer:
  compare `md5sum` of the map and the snapshot before reporting a render bug.

## Teaching the shipped skill

`skills/jsmind/SKILL.md` is a step list an agent executes, not a flag dictionary it
consults. An action the agent actually performs never comes from a mention; it comes from a
numbered step with a pasteable command. Four failures, all of them cheaper to prevent than
to debug:

- **A conditional clause is not an instruction.** "Label does not match: add `--focus`"
  reads like help and behaves like nothing: it presumes the reader already holds a label and
  has watched a match fail. An agent's real state is the opposite — it has the user's wording
  and no id yet. The tell is that the sentence names a state the caller cannot be in. Promote
  the technique to the first action of the checkpoint, as a command plus the one line saying
  where the id sits in the output.
- **The worked examples teach harder than the rules.** `references/change-session.md` copied
  ids out of the text tree by eye while the body forbade exactly that, and neither
  walkthrough used the locator at all. An agent imitates a transcript more readily than the
  paragraph above it, so a technique is not taught until a worked example performs it. When
  adding a step, edit the example session in the same change.
- **`grep -c` the term before deciding what the defect is.** "The skill never mentions it"
  and "it is mentioned four times and still unused" call for opposite repairs — add the step
  versus rewrite the step — and the paragraph nobody follows is what guessing produces. Count
  the term in `SKILL.md` **and** in `references/`, because the examples are where a technique
  lives or dies.
- **Surviving a trim does not make a sentence worth keeping.** `git log --oneline --
  skills/jsmind/SKILL.md` with `wc -lc` per revision shows the file at 109 → 403 → 198 lines;
  the locate clause survived the halving because it was short, then grew into a 750-word
  paragraph two commits later. Read the sentence's history before trusting its shape, and when
  it inflates, ask whether the missing piece was a step rather than an explanation.
- **A hint about a partial match is a trap.** Label matching is whole-label, so "search again
  with a shorter label" can never succeed. Write "the full label, case-insensitive", and send
  a reader who does not know the exact wording to dump the labels once instead of guessing.
- **Recommend the semantic option first, and say what each primitive paints.** 把地球改成蓝色 names a
  colour, so an agent reaches for `--color` and gets blue text on the blue box that `--tone primary`
  would have filled: the flag that names a colour is not the flag that recolours a node. A tone is the
  theme's pair — a fill plus the text colour that stays readable on it — so it is both the shorter answer
  and the one that keeps contrast. List the raw flags as the exception, one part each, and carry the level
  rule that makes a tone invisible: a node wearing the document's own `defaultTone` changes nothing.

### One paragraph, one line

The page is read as source, so hard-wrapping at 100 columns costs the next editor a re-join and gains
nothing: every paragraph, bullet and numbered item is one line, however long it runs, and the
frontmatter `description:` is one quoted line rather than a `>-` block broken by hand. Do not cite a
file from a *different* directory as the style authority — a skill under `team/automations/skills/`
says nothing about `skills/jsmind/`, and arguing from it is how a wrap rule survives one more revision.

Unwrapping is a script, not a hand edit, and three traps decide whether it is safe:

- Skip the frontmatter block (between the two `---` lines). Treat it as prose and the keys join into one
  line, which the meta check then reports as a schema failure.
- Join CJK to CJK with **no** space, and CJK to a Latin word, backtick or digit **with** one. A blanket
  space puts artifacts like 文件权 限 inside Chinese words.
- Leave fenced blocks and table rows alone; their line breaks are content, not layout.

Then prove it: strip all whitespace from the old and new file and require equality apart from the
intended edits, and grep `[一-龥] [一-龥]` for stragglers.

### One recipe per action, and four of its claims are machine-checked

The unit of the page is one **action the user asks for** — add a child, rename, move, delete, colour one
node, restyle the whole map, export, answer a question — not a scenario. Every command is find → write →
validate, so *find* is written once, with its real output and its failure modes (no match, shared label,
case, display truncation), and each recipe refers to it by name. A scenario section (BUILD, CHANGE) costs
a heading and a paragraph to say what one table row says, and it re-teaches the find step every time; that
is where the page's length came from. Shape that survived the discussion:

- **A table of actions, one row each**: what the user wants → the command, with `<id>` standing for the
  find result. Rows stay one line; the handful that need more (a second id for a move, the new id inside
  `add-child`'s reply, a delete that takes the subtree) carry a short note under the table instead of
  prose inside the row.
- **Find is a section of its own, and it comes first.** Every edit takes an id the user did not give;
  that is the sentence agents were missing, not a footnote to the action table.
- **An invariant is stated once, and outside the action table.** Do not hand-write the JSON, the exit-code
  split, validate before export, tone precedence, the silent display default: one place each, in a short
  rules section rather than inside a recipe's note. Restating them inside every action is what turns the
  page back into rule prose.
- **The fallback is a behaviour, not a shrug.** "Not on this page → `jsmind <command> --help`, which
  prints one block" belongs in the page; a reader with no fallback guesses flags.
- **A transcript's output lines are claims.** Run every block for real and paste what came back — a
  size, an id or a JSON remainder copied from an older example is a false line in the most-copied part
  of the page. Say once, in the opening, that the ids and sizes are from real runs, instead of
  caveating each line.

Four claims in the file are machine-checked, and a rewrite has to satisfy them or CI is red:
`display_name` present, `version` a semver **on the CLI's own line** — the page versions with the
artifact it documents, so it stays `2.x` and moves within it as the page changes, never to a major this
project does not have — `metadata.jsmind.cli` covering `package.json`'s version,
and a `## Commands you are most likely to forget` heading followed by a fenced block whose every
non-empty line starts with a command the CLI has (read from `COMMAND_OPTIONS`). That block takes no
comment lines and no continuation lines — each would be parsed as a command. Run
`node scripts/check-skill-meta.mjs`, `node scripts/check-eof-newline.mjs` and
`node --test __tests__/build/skill-meta.test.ts` before calling a rewrite done; the first one prints
the command count it verified, which is the number to check against the block you wrote.

Neither check catches a wrong major: `check-version-refs.mjs` matches only `2.x.y` literals and exempts
this page's frontmatter in that same shape, so a `3.0.0` sits in nobody's scan and CI stays green. The
`2.x` line is a convention the checks cannot enforce — read the previous value before bumping instead
of trusting the build.

Getting the branch onto the remote, and what the local pre-push hook caches, is in
[`push-and-ci.md`](push-and-ci.md).

## One skill file, in English only

`skills/jsmind/` holds `SKILL.md` and `INSTALL.md`; there is no `SKILL.zh.md` and none
should be created. The guide page states the reason: the file is read by the agent, the
map's language follows the user's prompt, and a translated second copy would only drift
out of sync. So there is no parity check to run and no second copy to keep in step —
`docs/zh/` is the only translated surface in the repo.

## Testing whether the page works

A page that passes a one-round fixture can still fail across a session: each round inherits the state the
last one left. The harness, the rules for designing rounds, and the rules for judging the report it
produces are in `references/skill-testing.md`.
