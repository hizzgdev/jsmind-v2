# Writing the shipped agent skill so an agent follows it

The skill in `skills/jsmind/` is read by a fresh agent under token pressure, in the middle of a task.
A rule it cannot find is a rule that does not exist. Read this before editing `SKILL.md` or the two
`references/*-session.md` walkthroughs.

## A step, not a clause

An instruction the agent cannot act on from where it stands is not an instruction. "Label does not
match: add `--focus`" describes a state the agent has not reached — it holds a label the *user* said,
not a label the file contains. Write the action instead: the command it runs, on the line where it
needs it, plus the shape of the answer to take the id from.

This defect survives rewrites. Check what the sentence looked like in the versions before the current
one — `git log --oneline -- skills/jsmind/SKILL.md`, then `git show <sha>:skills/jsmind/SKILL.md` —
because an instruction that was a clause in every version keeps failing in every version, however
much prose gets added around it.

## The worked example outranks the rule

Agents imitate the transcript, not the checklist. If `references/change-session.md` gets its ids by
reading the tree and copying them by eye, that is the method that gets copied — no matter what
checkpoint 1 says. Before believing a rule is taught, grep the examples for the command the rule
recommends (`grep -c -- '--highlight' skills/jsmind/references/*.md`) and make them agree.

## Measure the form you recommend

Every invocation has a price, and the expensive form is usually the one that sounds rigorous. On an
18-node map, same answer:

| Form | Bytes | When it is right |
|---|---|---|
| `context --ids-only` | 209 | you want ids and nothing else |
| `context --highlight <label>` | 659 | locate one node — prints `"label" -> "root"/"<id>"` plus the tree |
| `context --json` | 2305 | you need the fields, not the picture |
| `context --json --highlight <label>` | 2348 | you need the matched node's own fields |

The text form carries the id in two lines; recommending JSON "for reliability" spends 3.5x the
tokens on the common case. Quote the measured numbers in the skill only as a rough ordering, and
keep them out of the page itself.

## One output shape per sentence

"a miss comes back as `null`" and "a miss prints `(no match)`" are the same fact about two different
modes. In one paragraph they read as a contradiction, and the agent stops trusting both. State the
text form and the `--json` form in separate sentences, or in a two-column note.

## Do not make the framing exclude the steps

"This is not a CLI manual — do not look flags up here" is right about the flag tables and wrong
about the three commands that decide whether the agent can act at all (`context`, `validate`,
`export`). Those are steps, not flags. Say where the flag tables live (`jsmind <command> --help`
prints that block alone) and that these three are written out here because they are the workflow.

## Structure by what the user asked for

A skill organised by command reads as a manual; one organised by intent gets executed. The intents
that occur in practice: locate a node, build, change, restyle, render, report on an existing map,
repair a file that does not validate. Derive the list from the fixtures in `skills/jsmind/tests/`,
the example sessions and real trial feedback — not from imagination — and keep an invariant block
(small, separate, referenced by every intent) for the rules that hold regardless: never hand-write
the JSON, never `export` a map that fails `validate`, read the exit code before deciding what is
broken. An invariant folded into one intent silently stops applying to the rest.

The fallback for anything not covered is one sentence of behaviour, not "consult the manual": run
`jsmind <command> --help`, take that command's block, do not guess a flag.

## Who edits, and who verifies

The agent that ran the task reports frictions and proposes patches (location / before / after / kind
/ assumption / risk); it does not apply them. Its own reading is contaminated by what it already
learned, so it cannot tell whether the fix teaches anyone else, and it will reach for prose where
the answer is a deletion or a reordering. Verification is a fresh profile, a new context and the same
run — the `jsmind-skill-sim` skill is that run.

## Ceiling

This library's `SKILL.md` files cap at 100,000 characters (`skill_manage` refuses a write past it),
and the jsmind-v2 one is already at the ceiling: new lessons go into `references/`, and the
`SKILL.md` cannot be patched again until a trim pass lands. Depth belongs in references anyway —
that is the shape the shipped skill already ships in.
