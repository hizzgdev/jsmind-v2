# Testing the shipped skill with a work loop

The fixtures in `skills/jsmind/tests/` ask "was the map right". They cannot answer "where did the agent fail to
learn something from `SKILL.md`", which is the question that actually moves the skill forward. The loop below is
designed for that second question: the agent does real work over several rounds and files a friction report,
and the report — not the map — is the output.

## Isolation decides whether the run means anything

- A dedicated profile whose skills dir holds only `jsmind`, copied from a pinned sha.
- A working directory with the input file and the outputs and nothing else. **No repo checkout**: `docs/
  requirements/`, `git log` and the issues all contain the answers, and an agent that greps them never meets the
  friction the run exists to find.
- No `-s <skill>`, no preloaded session: discovery by description is part of what is under test.
- The CLI is the released one (`npm i -g jsmind@2`), not this repo's `dist/` — the run measures what a user
  holds.

## The rounds

Six rounds, each one sentence a person would say, no CLI vocabulary, no ids. R0–R4 cover the command surface,
R5 covers "look, don't touch".

| round | asks for | the trap it sets |
| --- | --- | --- |
| R0 BUILD | a three-branch map of the cache tiers | one long label (crushed text), all branches on one side (overloaded side) |
| R1 LOCATE | rename a node, given only its text | the id exists nowhere in the conversation |
| R2 STRUCTURE | add one branch, reparent one node, remove one | requires two ids and a parent id at once |
| R3 STYLE | warm palette for the map, one node red, one branch folded | document-level vs node-level style, fold direction |
| R4 SIDE + export | move a first-level branch to the other side, export again | only the root's children can take a side |
| R5 REPORT | "what does this map say, how deep is it" | read-only: any write is a failure |

Every round closes with `validate`, `export`, and the four picture checks. R5 closes with no write at all.

## The friction table (one row per round)

    round  request  commands(first try: ok / exit N)  stuck_action  expected  happened  skill_answer  final_state

`stuck_action` is one of read --help / guessed / retried / gave up. `skill_answer` is a line reference into
`SKILL.md` or the word `none`, and it is the column the iteration reads: `none` means a missing step, a line
reference means the step exists and was not found — different repairs, and guessing which one it is produces
prose instead of a fix.

## Judging the report

The agent's report is testimony. Replay every claim from the shell before acting on it, then split it:

1. skill missing a step;
2. skill stated something false (whole-label vs "shorter label" is the standing example);
3. CLI behaviour (exit 2 on `--ids-only` + `--highlight`, a locate that prints the whole tree).

(3) does not belong in the skill — it is an issue. Rank what is left by "would a fresh session act wrongly",
not by how annoying it was.

## Accepting an iteration

Re-pin the sha after the skill edit and run the same six rounds with the same prompts:

- the R1 locate friction is gone;
- the friction count falls and no new kind appears (swapping one problem for another is not progress);
- both existing fixtures still pass `assert.mjs`.

## Cost

One loop is six rounds of 3–8 tool calls. Cap the run (60 calls) and record hitting the cap as a friction
row — a budget blown mid-task usually means something made the agent retry, which is the finding. One loop
per iteration; prompt variants go in the next iteration, not in a matrix.

## Open decisions before building it

- **Which model.** The main one, because the question is "does this skill work for the model we ship to". A
  weaker model mixes its own clumsiness into the report; a stronger one silently works around the gaps.
- **May it read `--help`.** Yes, and log every call: "had to look it up" is one of the most useful signals,
  and forbidding it hides the signal rather than removing it.
- **Fed round by round, or self-driven from a loop skill.** Prefer feeding each round from outside with a
  fresh context: closer to a real user, rounds do not contaminate each other, cost is countable. What that
  leaves untested is long-session behaviour after compression — a separate experiment.
